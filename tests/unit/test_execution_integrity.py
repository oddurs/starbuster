"""Crash, cache and concurrent-update regressions against the real catalog store."""

import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from starnoodle import catalog, daemon, integrity, verify


class ExecutionIntegrityTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.db = catalog.DiscoveryCatalog(self.root / "catalog.db", self.root)
        for sid in (1, 2):
            (self.root / f"{sid}.epoch_astrometry.csv").write_text(f"source_id\n{sid}\n")
        self.db.ingest_directory("test", self.root)
        with self.db._connect() as conn:
            for sid in (1, 2):
                conn.execute(
                    "INSERT INTO fits(source_id,mode,passed,tier,result_json,reasons_json,data_signature,fitted_at) VALUES (?,'astro',1,'GOLD',?,'[]','old','before')",
                    (sid, json.dumps({"period": 100.0})),
                )

    def complete(self, job):
        return job["source_id"], json.dumps(
            {"status": "COMPLETE", "input_signature": integrity.posterior_signature(job)}
        )

    def posts(self):
        return {row["source_id"]: row["posterior"] for row in self.db.query_results()}

    def test_posterior_interruption_preserves_completed_target_and_reuses_only_current(self):
        def interrupt(job):
            if job["source_id"] == 2:
                raise KeyboardInterrupt
            return self.complete(job)

        with (
            patch.object(catalog, "_sample_one_posterior", side_effect=interrupt),
            self.assertRaises(KeyboardInterrupt),
        ):
            self.db.sample_posteriors(workers=1)
        self.assertEqual(self.posts()[1]["status"], "COMPLETE")
        self.assertIsNone(self.posts()[2])
        with patch.object(catalog, "_sample_one_posterior", side_effect=self.complete) as sample:
            result = self.db.sample_posteriors(workers=1)
        self.assertEqual((result["cached"], result["sampled"]), (1, 1))
        self.assertEqual(sample.call_count, 1)
        with (
            patch.object(integrity, "software_manifest", return_value={"revision": "changed"}),
            patch.object(catalog, "_sample_one_posterior", side_effect=self.complete),
        ):
            result = self.db.sample_posteriors(workers=1)
        self.assertEqual((result["cached"], result["sampled"]), (0, 2))

    def test_old_posterior_cannot_overwrite_new_fit_or_new_posterior(self):
        def changed(job):
            with self.db._connect() as conn:
                if job["source_id"] == 1:
                    conn.execute("UPDATE fits SET result_json=? WHERE source_id=1", ('{"period":200}',))
                else:
                    conn.execute(
                        "UPDATE fits SET posterior_json=? WHERE source_id=2", ('{"status":"COMPLETE","owner":"newer"}',)
                    )
            return self.complete(job)

        with patch.object(catalog, "_sample_one_posterior", side_effect=changed):
            result = self.db.sample_posteriors(workers=1)
        self.assertEqual(result["superseded"], 2)
        self.assertIsNone(self.posts()[1])
        self.assertEqual(self.posts()[2]["owner"], "newer")

    def test_error_is_visible_and_does_not_abort_other_posterior(self):
        def failed(job):
            if job["source_id"] == 1:
                return 1, json.dumps({"status": "ERROR", "error_type": "ValueError", "input_signature": None})
            return self.complete(job)

        with patch.object(catalog, "_sample_one_posterior", side_effect=failed):
            result = self.db.sample_posteriors(workers=1)
        self.assertEqual((result["sampled"], result["failed"]), (2, 1))
        with patch.object(catalog, "_sample_one_posterior", side_effect=self.complete):
            retry = self.db.sample_posteriors(workers=1)
        self.assertEqual((retry["sampled"], retry["cached"]), (1, 1))

    def test_old_screen_worker_cannot_overwrite_new_fit_or_changed_metadata(self):
        def delayed(jobs, workers):
            for job in jobs:
                with self.db._connect() as conn:
                    if job["source_id"] == 1:
                        conn.execute("UPDATE fits SET result_json=? WHERE source_id=1", ('{"period":222}',))
                    else:
                        conn.execute("UPDATE targets SET m1=2 WHERE source_id=2")
                yield {"source_id": job["source_id"], "failed": False}

        with patch.object(catalog, "_screen_jobs", side_effect=delayed):
            result = self.db.screen(workers=1)
        self.assertEqual((result["fitted"], result["superseded"]), (0, 2))
        self.assertEqual({r["source_id"]: r["period"] for r in self.db.query_results()}, {1: 222, 2: 100})

    def test_atomic_export_failure_preserves_previous_complete_file(self):
        dest = self.root / "snapshot.json"
        dest.write_text('{"old":true}')
        with patch.object(Path, "replace", side_effect=OSError("disk failure")), self.assertRaises(OSError):
            integrity.atomic_write(dest, '{"new":true}')
        self.assertEqual(json.loads(dest.read_text()), {"old": True})
        self.assertEqual(list(self.root.glob(".snapshot.json-*")), [])
        integrity.atomic_write(dest, '{"new":true}')
        self.assertEqual(json.loads(dest.read_text()), {"new": True})

    def test_daemon_exclusive_owner_and_release_after_exception(self):
        cfg = daemon.DaemonConfig(db_path=self.db.db_path, raw_dir=self.root, budget_seconds=0, max_cycles=1)

        def overlap(config):
            with self.assertRaisesRegex(RuntimeError, "already owns"):
                daemon.run_daemon(config)
            raise ValueError("cycle failed")

        with patch.object(daemon, "_run_daemon", side_effect=overlap), self.assertRaises(ValueError):
            daemon.run_daemon(cfg)
        with patch.object(daemon, "_run_daemon", return_value=[]) as run:
            self.assertEqual(daemon.run_daemon(cfg), [])
            run.assert_called_once()
        cfg.sleep_seconds = float("nan")
        with self.assertRaises(ValueError):
            daemon.run_daemon(cfg)

    def test_conditional_fold_failure_never_reuses_full_fit(self):
        import pandas as pd

        dt = pd.DataFrame({"t": range(30)})
        with patch.object(verify, "_varpro_train_and_eval", side_effect=ValueError("no convergence")):
            result = verify.check_oos_cv(dt, None)
        self.assertEqual(result.status, "ERROR")
        self.assertEqual(result.metrics["coverage_status"], "INCOMPLETE")


class ObservationContractTests(unittest.TestCase):
    def test_wrong_source_is_rejected_before_numeric_work(self):
        from starnoodle.hunt import VettingCriteria

        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "1.epoch_astrometry.csv"
            path.write_text("source_id\n2\n")
            job = {
                "source_id": 1,
                "astro_path": str(path),
                "rv_path": None,
                "use_rv": False,
                "check_triples": False,
                "run_loto": False,
                "m1": None,
                "ipd_harmonic": None,
                "criteria": VettingCriteria(),
                "fit_attempts": 1,
            }
            job["data_signature"] = catalog._data_signature(job)
            with patch.object(catalog, "fit_orbit") as fit:
                result = catalog._fit_one_job(job)
            fit.assert_not_called()
            self.assertTrue(result["failed"])

    def test_missing_nss_reply_is_unknown_and_float_ids_are_rejected(self):
        import pandas as pd

        with TemporaryDirectory() as tmp:
            db = catalog.DiscoveryCatalog(Path(tmp) / "test.db")
            db.enqueue("test", pd.DataFrame({"source_id": [1]}))
            with db._connect() as conn:
                conn.execute("UPDATE targets SET nss_verified=1")
            with patch.object(catalog.gaia, "verify_unmodeled_batch", return_value={}):
                self.assertEqual(db.verify_unmodeled([1]), {})
            with db._connect() as conn:
                self.assertIsNone(conn.execute("SELECT nss_verified FROM targets").fetchone()[0])
            with self.assertRaises(ValueError):
                db.enqueue("test", pd.DataFrame({"source_id": [1.864682733293254e18]}))

    def test_verification_and_plot_reject_changed_fit_observations(self):
        from starnoodle.plots import render_discovery_svg
        from starnoodle.solvers.astrometry import fit_orbit
        from tests.unit.test_validation import sample

        data = sample(False)
        fit = fit_orbit(data, min_period=25, max_period=120, top_k=2)
        changed = data.copy()
        changed.loc[0, "w"] += 0.1
        with self.assertRaises(ValueError):
            verify.verify_discovery(changed, fit)
        with self.assertRaises(ValueError):
            render_discovery_svg(changed, fit, source_id=1)
