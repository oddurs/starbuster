"""Branch accounting, refresh and malformed-input regressions."""

import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import numpy as np
import pandas as pd

from starnoodle import catalog, cli
from tests.unit.test_eclipse_motion import catalog_model


class EclipseCatalogTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.path = self.root / "1.epoch_astrometry.csv"
        self.path.write_text("invalid,columns\n1,2\n")
        self.cat = catalog.DiscoveryCatalog(self.root / "test.db", self.root)
        self.cat.ingest_directory("fixture", self.root)
        self.cat.enqueue("fixture", pd.DataFrame([{"source_id": 2}]))

    def outcomes(self):
        with self.cat._connect() as conn:
            return {
                str(r["source_id"]): json.loads(r["result_json"]) for r in conn.execute("SELECT * FROM eclipse_results")
            }

    def test_missing_model_and_missing_epochs_are_distinct_exclusions(self):
        result = self.cat.score_eclipses({"2": catalog_model()})
        self.assertEqual(result, {"scored": 0, "excluded": 2, "error": 0, "cached": 0})
        outcomes = self.outcomes()
        self.assertEqual(outcomes["1"]["reason"], "no_cached_eclipse_model")
        self.assertEqual(outcomes["2"]["reason"], "no_epoch_astrometry")
        self.assertFalse(any(r["promoted"] for r in outcomes.values()))

    def test_nonfinite_model_and_malformed_epoch_do_not_abort_other_targets(self):
        row = catalog_model()
        row["frequency"] = float("nan")
        result = self.cat.score_eclipses({"1": row})
        self.assertEqual(result["error"], 1)
        self.assertEqual(result["excluded"], 1)
        self.assertEqual(self.outcomes()["1"]["error_type"], "ValueError")
        result = self.cat.score_eclipses({"1": catalog_model()})
        self.assertEqual(result["error"], 1)
        self.assertEqual(self.outcomes()["1"]["error_type"], "ValueError")

    def test_changed_flux_model_or_epochs_recompute_only_that_target(self):
        self.path.write_text("source_id\n1\n")
        points = pd.DataFrame({"t": np.linspace(-2, 2, 40)})
        with (
            patch.object(catalog, "load_epoch_astrometry"),
            patch.object(catalog, "transit_normal_points", return_value=points),
            patch.object(
                catalog, "compare_eclipse_motion", return_value={"status": "scored", "promoted": False}
            ) as fit,
        ):
            models = {"1": catalog_model()}
            self.assertEqual(self.cat.score_eclipses(models)["scored"], 1)
            self.assertEqual(self.cat.score_eclipses(models)["cached"], 2)
            self.assertEqual(fit.call_count, 1)
            models["1"]["frequency"] = 0.6
            self.assertEqual(self.cat.score_eclipses(models)["cached"], 1)
            self.path.write_text("source_id\n1\n#changed\n")
            self.assertEqual(self.cat.score_eclipses(models)["cached"], 1)
            self.assertEqual(fit.call_count, 3)

    def test_cli_requires_catalog(self):
        with self.assertRaises(SystemExit) as raised:
            cli.main(["--score-eclipses", "cache.json"])
        self.assertEqual(raised.exception.code, 2)

    def test_wrong_source_id_cannot_supply_photometry(self):
        row = catalog_model()
        row["source_id"] = "2"
        with patch.object(catalog, "compare_eclipse_motion") as fit:
            result = self.cat.score_eclipses({"1": row})
        fit.assert_not_called()
        self.assertEqual(result["error"], 1)

    def test_malformed_packed_epoch_keeps_batch_outcomes(self):
        self.path.write_text(
            "source_id,transit_id,obs_time_tcb,obs_time_bary_corr,scan_pos_angle,parallax_factor_al,centroid_pos_al,centroid_pos_error_al,used_by_agis_al\n1,1,(236682000000000000),bad,(90),0.1,(2),(0.2),(true)\n"
        )
        result = self.cat.score_eclipses({"1": catalog_model()})
        self.assertEqual(result["error"], 1)
        self.assertEqual(result["excluded"], 1)
        self.assertEqual(self.outcomes()["1"]["error_type"], "TypeError")

    def test_cli_attaches_consumed_metadata_before_screening(self):
        db = Mock(spec=catalog.DiscoveryCatalog)
        db.attach_stellar_params.return_value = 1
        db.screen.return_value = {"fitted": 1}
        with patch.object(cli, "DiscoveryCatalog", return_value=db), patch("sys.stdout", new_callable=io.StringIO):
            self.assertEqual(
                cli.main(["--db", str(self.cat.db_path), "--attach-stellar", "metadata.json", "--screen"]), 0
            )
        names = [c[0] for c in db.method_calls]
        self.assertLess(names.index("attach_stellar_params"), names.index("screen"))

    def test_malformed_cache_cannot_erase_saved_results(self):
        self.cat.score_eclipses({})
        before = self.outcomes()
        for invalid in ({"sources": {"1": catalog_model()}}, {"01": catalog_model()}, {"١": catalog_model()}):
            with self.assertRaises(ValueError):
                self.cat.score_eclipses(invalid)
        self.assertEqual(self.outcomes(), before)

    def test_cli_rejects_ignored_eclipse_action(self):
        for mode in ("--cycle", "--daemon"):
            with self.assertRaises(SystemExit) as raised:
                cli.main(["--db", str(self.cat.db_path), "--score-eclipses", "cache.json", mode])
            self.assertEqual(raised.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
