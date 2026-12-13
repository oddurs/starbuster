"""RV branch checkpoints, input identity and failed-refresh provenance."""

import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pandas as pd

from starnoodle import catalog, cli


class RVModeCatalogTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.path = self.root / "1.epoch_rv.csv"
        self.write_rows()
        self.cat = catalog.DiscoveryCatalog(self.root / "catalog.db", self.root)
        self.cat.ingest_directory("fixture", self.root)
        self.cat.enqueue("fixture", pd.DataFrame([{"source_id": 2}]))

    def write_rows(self, source="1", offset=0):
        self.path.write_text(
            "source_id,transit_id,obs_time_rv,radial_velocity,radial_velocity_error,rv_validity_flag\n"
            + "".join(f"{source},{100 + i},{2400 + i * 13},{i + offset},1,true\n" for i in range(9))
        )

    def outcomes(self):
        with self.cat._connect() as conn:
            return {
                str(r["source_id"]): json.loads(r["result_json"]) for r in conn.execute("SELECT * FROM rv_mode_results")
            }

    def test_content_and_configuration_invalidate_cached_results(self):
        with patch.object(catalog, "search_rv_modes", return_value={"status": "scored", "promoted": False}) as fit:
            self.assertEqual(self.cat.score_rv_modes(), {"scored": 1, "excluded": 1, "error": 0, "cached": 0})
            self.assertEqual(self.cat.score_rv_modes()["cached"], 2)
            self.write_rows(offset=1)
            self.assertEqual(self.cat.score_rv_modes()["cached"], 1)
            self.assertEqual(self.cat.score_rv_modes(top_k=4)["cached"], 0)
            self.assertEqual(fit.call_count, 3)
            points = fit.call_args.args[0]
            self.assertEqual(len(points), 9)
            self.assertEqual(points.transit_id.tolist(), list(range(100, 109)))
        self.assertEqual(self.outcomes()["2"]["reason"], "no_epoch_rv")

    def test_implementation_change_invalidates_branch_cache_and_export(self):
        with patch.object(catalog, "search_rv_modes", return_value={"status": "scored", "promoted": False}) as fit:
            self.cat.score_rv_modes()
            stored = json.dumps(self.outcomes()["1"])
            with patch.object(catalog, "software_manifest", return_value={"revision": "changed"}):
                stale = catalog._current_secondary(stored, str(self.path))
                self.assertEqual(stale["reason"], "implementation_changed_since_search")
                self.assertEqual(self.cat.score_rv_modes()["cached"], 0)
            self.assertEqual(fit.call_count, 2)

    def test_invalid_config_cannot_replace_or_create_results(self):
        self.cat.score_rv_modes(max_nfev=1)
        before = self.outcomes()
        for opts in ({"min_period": -1}, {"prediction_days": [float("nan")]}, {"top_k": 0}):
            with self.assertRaises(ValueError):
                self.cat.score_rv_modes(**opts)
        self.assertEqual(before, self.outcomes())

    def test_wrong_source_id_and_malformed_file_do_not_stop_batch(self):
        self.write_rows(source="9007199254740993")
        with patch.object(catalog, "search_rv_modes") as fit:
            result = self.cat.score_rv_modes()
            fit.assert_not_called()
        self.assertEqual((result["error"], result["excluded"]), (1, 1))
        self.assertIn("source ID", self.outcomes()["1"]["reason"])
        self.path.write_text("invalid,columns\n1,2\n")
        result = self.cat.score_rv_modes()
        self.assertEqual((result["error"], result["excluded"]), (1, 1))
        self.assertEqual(self.outcomes()["1"]["error_type"], "ValueError")
        self.write_rows()
        lines = self.path.read_text().splitlines()
        self.path.write_text("\n".join(line.split(",", 1)[1] for line in lines) + "\n")
        with patch.object(catalog, "search_rv_modes") as fit:
            self.assertEqual(self.cat.score_rv_modes()["error"], 1)
            fit.assert_not_called()
        self.assertEqual(self.outcomes()["1"]["reason"], "epoch RV source IDs are required")

    def test_failed_refresh_keeps_history_but_is_not_a_current_success(self):
        with patch.object(
            catalog, "search_rv_modes", return_value={"status": "scored", "modes": [{"period_days": 94}]}
        ):
            self.cat.score_rv_modes()
        saved = self.outcomes()["1"]
        self.write_rows(offset=2)
        with patch.object(catalog, "search_rv_modes", side_effect=RuntimeError("finite budget exhausted")) as fit:
            for attempt in (1, 2, 3):
                self.assertEqual(self.cat.score_rv_modes()["error"], 1)
                current = self.outcomes()["1"]
                self.assertEqual(current["attempts"], attempt)
                self.assertEqual(current["previous_success"], saved)
                self.assertNotEqual(current["input_signature"], saved["input_signature"])
            self.assertEqual(self.cat.score_rv_modes()["cached"], 2)
            self.assertEqual(fit.call_count, 3)
            self.cat.score_rv_modes(force=True)
            self.assertEqual(fit.call_count, 4)

    def test_checkpoint_survives_later_interruption(self):
        other = self.root / "2.epoch_rv.csv"
        other.write_text(self.path.read_text().replace("\n1,", "\n2,"))
        self.cat.ingest_directory("fixture", self.root)
        with (
            patch.object(catalog, "search_rv_modes", side_effect=[{"status": "scored"}, KeyboardInterrupt]),
            self.assertRaises(KeyboardInterrupt),
        ):
            self.cat.score_rv_modes()
        self.assertEqual(set(self.outcomes()), {"1"})
        with patch.object(catalog, "search_rv_modes", return_value={"status": "scored"}) as fit:
            self.assertEqual(self.cat.score_rv_modes()["cached"], 1)
            self.assertEqual(fit.call_count, 1)

    def test_missing_file_is_error_and_changed_file_cannot_claim_old_hash(self):
        def change_while_loading(path):
            self.write_rows(offset=4)
            return pd.DataFrame()

        with (
            patch.object(catalog, "load_epoch_rv", side_effect=change_while_loading),
            patch.object(catalog, "search_rv_modes") as fit,
        ):
            self.assertEqual(self.cat.score_rv_modes()["error"], 1)
            fit.assert_not_called()
        self.assertIn("changed during loading", self.outcomes()["1"]["reason"])
        self.path.unlink()
        self.assertEqual(self.cat.score_rv_modes()["error"], 1)
        self.assertEqual(self.outcomes()["1"]["error_type"], "FileNotFoundError")

    def test_cli_rejects_actions_that_would_ignore_or_mutate_before_search(self):
        base = ["--db", str(self.cat.db_path), "--score-rv-modes"]
        cases = [["--score-rv-modes"], ["--refresh-rv-modes"]]
        cases += [
            base + args
            for args in (
                ["--cycle"],
                ["--daemon"],
                ["--calibrate", "out.json"],
                ["--rv-only", "1"],
                ["--screen-residuals", "1"],
            )
        ]
        config = self.root / "config.json"
        config.write_text('{"max_period": -1}')
        cases.append([*base, "--rv-mode-config", str(config), "--screen"])
        with patch.object(cli, "DiscoveryCatalog") as db, patch("sys.stderr", new_callable=io.StringIO):
            for args in cases:
                with self.subTest(args=args), self.assertRaises(SystemExit) as raised:
                    cli.main(args)
                self.assertEqual(raised.exception.code, 2)
            db.assert_not_called()

    def test_export_never_presents_changed_or_missing_inputs_as_current_evidence(self):
        with patch.object(
            catalog, "search_rv_modes", return_value={"status": "scored", "modes": [{"period_days": 94}]}
        ):
            self.cat.score_rv_modes()
        with self.cat._connect() as conn:
            for sid in (1, 2):
                conn.execute(
                    "INSERT INTO fits(source_id,mode,passed,tier,reasons_json,data_signature,fitted_at) VALUES (?, 'error', 0, 'REJECTED', '[]', 'fixture', '2026-12-12')",
                    (sid,),
                )
        self.assertEqual(self.cat.query_results()[0]["rv_modes"]["status"], "scored")
        self.write_rows(offset=8)
        stale = self.cat.query_results()[0]["rv_modes"]
        self.assertEqual(stale["status"], "error")
        self.assertTrue(stale["stale"])
        self.assertNotIn("modes", stale)
        self.assertEqual(self.outcomes()["1"]["status"], "scored")
        self.path.unlink()
        self.assertEqual(self.cat.query_results()[0]["rv_modes"]["reason"], "observations_unavailable_since_search")
        self.write_rows()
        other = self.root / "2.epoch_rv.csv"
        other.write_text(self.path.read_text().replace("\n1,", "\n2,"))
        self.cat.ingest_directory("fixture", self.root)
        row = next(r for r in self.cat.query_results() if r["source_id"] == 2)
        self.assertEqual(row["rv_modes"]["status"], "error")
        self.assertIn("changed", row["rv_modes"]["reason"])

    def test_public_prediction_peak_preserves_complete_private_grid(self):
        result = {"predictions": [{"t_days": i, "top_two_gap_kms": gap} for i, gap in enumerate([1.0, 4.0, 2.0])]}
        public = catalog._public_catalog_value({"rv_modes": result})["rv_modes"]
        self.assertEqual(public["predictions"], [result["predictions"][1]])
        self.assertEqual(public["prediction_grid_summary"]["n_epochs"], 3)
        self.assertEqual(len(result["predictions"]), 3)


if __name__ == "__main__":
    unittest.main()
