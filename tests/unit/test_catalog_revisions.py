"""Offline regression tests for screening revisions and secondary searches."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import pandas as pd

from starnoodle import catalog, daemon
from starnoodle.hunt import VettingCriteria


class CatalogRevisionTests(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.db = catalog.DiscoveryCatalog(self.root / "test.db", self.root)
        self.path = self.root / "1.epoch_astrometry.csv"
        self.path.write_text("source_id\n1\n")
        self.db.ingest_directory("test", self.root)
        self.loader = self.enterContext(patch.object(catalog, "load_epoch_astrometry"))
        self.scan_context = self.enterContext(
            patch.object(
                catalog, "check_original_scan_context", return_value={"status": "FAIL", "automatic_veto": False}
            )
        )
        self.orbit = Mock(eccentricity=0.1, period=100, n_transits=25, mass_function=-1)
        self.orbit.to_dict.return_value = {"period": 100}
        self.fit = self.enterContext(patch.object(catalog, "fit_orbit", return_value=self.orbit))
        self.enterContext(patch.object(catalog, "vet_orbit", return_value=(False, ("high jitter",))))
        self.residual = self.enterContext(
            patch.object(catalog, "screen_residual_orbit", return_value=(Mock(period=50.2, alias_dbic=12.0), 24.0))
        )

    def screen(self, criteria: VettingCriteria | None = None) -> dict[str, int]:
        return self.db.screen(workers=1, check_triples=False, run_loto=False, criteria=criteria)

    def seed_evidence(self) -> None:
        self.screen()
        with self.db._connect() as conn:
            conn.execute(
                """UPDATE fits SET passed=1, tier='GOLD', posterior_json='{"p":1}', verification_json='{"v":2}'"""
            )

    def test_mass_sb1_and_criteria_change_revision(self) -> None:
        self.screen()
        self.assertEqual(self.screen()["skipped"], 1)
        self.db.attach_stellar_params({1: {"m1": 1.2}})
        self.assertEqual(self.screen()["fitted"], 1)
        self.db.enqueue("test", pd.DataFrame([{"source_id": 1, "sb1_period": 40.0}]))
        self.assertEqual(self.screen()["fitted"], 1)
        strict = VettingCriteria(min_significance=10)
        self.assertEqual(self.screen(strict)["fitted"], 1)
        self.assertEqual(self.screen(strict)["skipped"], 1)

    def test_signature_uses_contents(self) -> None:
        self.screen()
        self.path.touch()
        self.assertEqual(self.screen()["skipped"], 1)
        self.path.write_text("xyz")
        self.assertEqual(self.screen()["fitted"], 1)

    def test_replacement_clears_derived_evidence(self) -> None:
        self.seed_evidence()
        self.path.write_text("source_id\n1\n1\n")
        self.screen()
        row = self.db.query_results()[0]
        self.assertIsNone(row["posterior"])
        self.assertIsNone(row["verification"])

    def test_residual_keeps_original_scan_failure_without_promoting_or_erasing_score(self) -> None:
        original = pd.DataFrame({"w": [1.0, 2.0, 3.0]})
        self.loader.return_value = original
        self.screen()
        self.scan_context.assert_called_once_with(original, self.orbit)
        row = self.db.query_results()[0]
        self.assertFalse(row["passed"])
        self.assertEqual(row["residual_2nd_dbic"], 24.0)
        self.assertEqual(row["residual_scan_context"]["status"], "FAIL")
        self.assertEqual(original.w.tolist(), [1.0, 2.0, 3.0])

    def test_failed_refresh_retains_prior_separately_and_retries_with_limit(self) -> None:
        self.seed_evidence()
        self.path.write_text("source_id\n1\n1\n")
        self.fit.side_effect = ValueError("bad fit")
        for _ in range(3):
            self.assertEqual(self.screen()["failed"], 1)
        self.assertEqual(self.screen()["skipped"], 1)
        self.assertFalse(self.db.query_results(passed_only=True))
        row = self.db.query_results()[0]
        self.assertEqual(row["residual_status"], "excluded")
        self.assertIsNone(row["verification"])
        with self.db._connect() as conn:
            previous = json.loads(conn.execute("SELECT previous_fit_json FROM fits").fetchone()[0])
        self.assertEqual(json.loads(previous["posterior_json"]), {"p": 1})
        self.assertEqual(json.loads(previous["verification_json"]), {"v": 2})
        self.fit.side_effect = None
        self.path.write_text("source_id\n1\n#fixed\n")
        self.assertEqual(self.screen()["failed"], 0)
        self.assertEqual(self.db.query_results()[0]["mode"], "astro")

    def test_interruption_keeps_completed_fit(self) -> None:
        (self.root / "2.epoch_astrometry.csv").write_text("source_id\n2\n")
        self.db.ingest_directory("test", self.root)
        self.fit.side_effect = (self.orbit, KeyboardInterrupt)
        with self.assertRaises(KeyboardInterrupt):
            self.screen()
        self.fit.side_effect = None
        self.assertEqual(self.screen()["skipped"], 1)
        self.assertEqual(len(self.db.query_results()), 2)

    def test_rejected_primary_keeps_verdict_and_residual_score(self) -> None:
        self.screen()
        row = self.db.query_results()[0]
        self.assertEqual(row["tier"], "REJECTED")
        self.assertEqual(row["reasons"], ["high jitter"])
        self.assertEqual(row["residual_2nd_dbic"], 24.0)
        self.assertEqual(row["residual_status"], "scored")
        self.assertEqual(row["residual_period"], 50.2)

    def test_residual_failure_does_not_replace_primary(self) -> None:
        self.residual.side_effect = ValueError("short baseline")
        self.assertEqual(self.screen()["failed"], 0)
        row = self.db.query_results()[0]
        self.assertEqual(row["mode"], "astro")
        self.assertIsNone(row["residual_2nd_dbic"])
        self.assertEqual(row["residual_status"], "error")
        self.assertIn("short baseline", row["residual_error"])

    def test_live_failures_are_independent_and_sanitized(self) -> None:
        self.seed_evidence()
        self.db.enqueue("test", pd.DataFrame([{"source_id": 1, "ra": 0.0, "dec": 0.0}]))
        report = Mock(overall_status="WARN", companion_class=None, n_pass=0, n_warn=0, n_fail=0)
        report.to_dict.return_value = {
            "overall_status": "WARN",
            "n_error": 2,
            "n_tested": 0,
            "coverage_status": "INCOMPLETE",
        }
        cache = self.root / "cached.json"
        cache.write_text(json.dumps({"neighbors": {"1": {"blend_risk": "LOW"}}}))
        with (
            patch.object(catalog, "_result_from_dict"),
            patch.object(catalog.gaia, "load_epoch_astrometry"),
            patch.object(catalog, "verify_discovery", return_value=report) as verify,
            patch(
                "starnoodle.sources.verify_catalogs.fetch_nearby_neighbors", side_effect=OSError("secret")
            ) as neighbors,
            patch(
                "starnoodle.sources.verify_catalogs.fetch_full_nss_status", side_effect=RuntimeError("private")
            ) as nss,
            patch(
                "starnoodle.sources.multiwavelength.fetch_multiwavelength_batch", side_effect=ValueError("sensitive")
            ),
        ):
            result = self.db.verify_all(live=True)
            nss.assert_called_once_with([1])
            args = verify.call_args.kwargs
            self.assertEqual(args["neighbor_data"], {"error_type": "OSError"})
            self.assertEqual(args["multiwavelength_data"], {"error_type": "ValueError"})
            self.assertEqual(
                args["nss_data"],
                {"coverage_status": "INCOMPLETE", "publication_status": "UNKNOWN", "error_type": "RuntimeError"},
            )
            self.assertEqual(result["sources"]["1"]["n_error"], 2)
            self.assertEqual(result["sources"]["1"]["coverage_status"], "INCOMPLETE")
            self.db.verify_all(live=True, catalogs_path=cache)
            neighbors.assert_called_once()
            self.assertEqual(verify.call_args.kwargs["neighbor_data"], {"blend_risk": "LOW"})

    def test_daemon_rescreens_once_after_enrichment(self) -> None:
        db = Mock(spec=catalog.DiscoveryCatalog)
        db.query_results.return_value = [{"source_id": 1, "simbad_id": "id", "nss_verified": True}]
        db.attach_stellar_params.return_value = 1
        db.verify_all.return_value = {"verified": 0, "counts": {}}
        db.assign_designations.return_value = {}
        db.export_report.return_value = {"summary": {}}
        cfg = daemon.DaemonConfig(raw_dir=self.root, results_dir=self.root, budget_seconds=0, writer_enabled=False)
        with (
            patch.object(daemon.gaia, "fetch_stellar_parameters", return_value={1: {"m1": 1.5}}),
            patch.object(daemon, "export_paper_bundle"),
        ):
            daemon.run_daemon_cycle(db, cfg)
        calls = [c[0] for c in db.method_calls if c[0] in ("screen", "attach_stellar_params", "sample_posteriors")]
        self.assertEqual(calls, ["screen", "attach_stellar_params", "screen", "sample_posteriors"])

    def test_unreadable_file_does_not_abort_other_targets(self) -> None:
        (self.root / "2.epoch_astrometry.csv").mkdir()
        self.db.ingest_directory("test", self.root)
        result = self.screen()
        self.assertEqual(result["failed"], 1)
        self.assertEqual({r["source_id"]: r["mode"] for r in self.db.query_results()}, {1: "astro", 2: "error"})


class PublicCatalogTests(unittest.TestCase):
    def test_export_preserves_ids_and_omits_private_paths_and_nonfinite_values(self):
        row = {
            "source_id": 1741667001544338176,
            "astro_path": "/private/raw/1741667001544338176.epoch_astrometry.csv",
            "alias_dbic": float("inf"),
            "posterior": {"missing": float("nan")},
        }
        public = catalog._public_catalog_value(row)
        decoded = json.loads(json.dumps(public, allow_nan=False))
        self.assertEqual(decoded["source_id"], "1741667001544338176")
        self.assertEqual(decoded["astro_path"], "1741667001544338176.epoch_astrometry.csv")
        self.assertIsNone(decoded["alias_dbic"])
        self.assertIsNone(decoded["posterior"]["missing"])
        self.assertEqual(row["astro_path"], "/private/raw/1741667001544338176.epoch_astrometry.csv")
