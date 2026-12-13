"""Exercise durable reviews and local draft dispatch without a survey download."""

import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from unittest.mock import patch

from starnoodle import pipeline
from starnoodle.catalog import DiscoveryCatalog
from starnoodle.writer import render_dossier
from tests.unit.test_qualification import qualification_inputs


class VerificationPipelineTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.dest = root / "drafts"
        self.catalog = DiscoveryCatalog(root / "catalog.db", root / "raw")
        self.row, self.provenance, self.validation = qualification_inputs()
        self.sid = self.row["source_id"]
        self.signature = "1" * 64
        self.insert_target(self.sid)
        self.rows = [self.row]
        self.enterContext(patch.object(self.catalog, "query_results", return_value=self.rows))
        self.enterContext(patch.object(pipeline, "assess_provenance", return_value=self.provenance))
        self.enterContext(patch.object(pipeline, "_validation_signature", side_effect=lambda row: self.signature))
        self.compute = self.enterContext(patch.object(pipeline, "_validate_job", side_effect=self.validate))

    def validate(self, row):
        return str(row["source_id"]), self.signature, self.validation

    def insert_target(self, sid):
        with self.catalog._connect() as conn:
            conn.execute(
                "INSERT INTO targets(source_id,niche,updated_at) VALUES (?, 'test', CURRENT_TIMESTAMP)", (sid,)
            )

    def jobs(self):
        return pipeline.pipeline_report(self.catalog)["writer_jobs"]

    def evaluate(self):
        return pipeline.evaluate_candidates(self.catalog, workers=1)

    def dispatch(self, **kwargs):
        return pipeline.dispatch_writer(self.catalog, self.dest, **kwargs)

    def test_auto_dispatch_and_replay_reuse_one_credited_bundle(self):
        with patch.object(self.catalog, "verify_all", return_value={"PASS": 1}) as verify:
            first = pipeline.run_verification_pipeline(self.catalog, self.dest, workers=1)
            second = pipeline.run_verification_pipeline(self.catalog, self.dest, workers=1)
        self.assertEqual(verify.call_count, 2)
        self.assertEqual(self.compute.call_count, 1)
        self.assertEqual(first["evaluation"]["READY"], 1)
        self.assertEqual(first["writer"]["written"], 1)
        self.assertEqual(second["evaluation"]["validation_cached"], 1)
        self.assertEqual(second["writer"]["reused"], 1)
        scholarly = json.loads(Path(second["scholarly"]["report"]).read_text())
        self.assertEqual(scholarly["summary"]["candidates"], 1)
        self.assertEqual(scholarly["summary"]["ready_for_author_review"], 0)
        self.assertFalse(scholarly["rows"][0]["release"]["ready_for_author_review"])
        report = json.loads(Path(second["report"]).read_text())
        (job,) = report["writer_jobs"]
        self.assertEqual(job["status"], "written")
        self.assertEqual(job["source_id"], self.sid)
        self.assertEqual(job["dossier_sha256"], report["rows"][0]["dossier_sha256"])
        bundle = self.dest / self.sid / job["dossier_sha256"]
        self.assertEqual(list((self.dest / self.sid).iterdir()), [bundle])
        manifest = json.loads((bundle / "manifest.json").read_text())
        self.assertEqual(manifest["status"], "DRAFT_UNSUBMITTED")
        self.assertEqual(manifest["author"], {"name": "Oddur Sigurdsson", "affiliation": "Serre AI"})
        tex = (bundle / "manuscript.tex").read_text()
        self.assertIn(r"\author{Oddur Sigurdsson}", tex)
        self.assertIn(r"\affiliation{Serre AI}", tex)

    def test_blocked_rows_do_not_enqueue_and_revocation_cancels_pending(self):
        self.row["passed"] = False
        self.assertEqual(self.evaluate()["BLOCKED"], 1)
        self.compute.assert_not_called()
        self.assertEqual(self.jobs(), [])
        self.row["passed"] = True
        self.assertEqual(self.evaluate()["READY"], 1)
        self.row["verification"]["checks"][0]["status"] = "WARN"
        self.assertEqual(self.evaluate()["BLOCKED"], 1)
        self.assertEqual(self.jobs()[0]["status"], "superseded")
        with patch.object(pipeline, "render_dossier") as writer:
            self.dispatch()
            writer.assert_not_called()
        self.assertFalse(self.dest.exists())

    def test_changed_source_revokes_before_rendering(self):
        self.evaluate()
        self.row["period"] += 1
        self.assertEqual(self.dispatch()["superseded"], 1)
        self.assertFalse(self.dest.exists())

    def test_replaced_prediction_revokes_even_with_same_input_signature(self):
        self.evaluate()
        with self.catalog._connect() as conn:
            conn.execute(
                "UPDATE prediction_checks SET result_json=?", (json.dumps(dict(self.validation, status="FAIL")),)
            )
        self.assertEqual(self.dispatch()["superseded"], 1)
        self.assertFalse(self.dest.exists())
        self.assertEqual(self.evaluate()["BLOCKED"], 1)

    def test_edited_draft_is_preserved_on_error_and_retries_are_bounded(self):
        self.evaluate()
        self.assertEqual(self.dispatch()["written"], 1)
        manuscript = self.dest / self.sid / self.jobs()[0]["dossier_sha256"] / "manuscript.md"
        manuscript.write_text("Local edits")
        self.assertEqual(self.dispatch(max_attempts=2)["error"], 1)
        self.assertEqual(self.dispatch(max_attempts=2)["error"], 1)
        self.assertEqual(self.dispatch(max_attempts=2)["exhausted"], 1)
        (job,) = self.jobs()
        self.assertEqual((job["status"], job["last_error"]), ("error", "FileExistsError"))
        self.assertEqual(manuscript.read_text(), "Local edits")

    def test_crash_after_publish_reuses_files_once_lease_expires(self):
        self.evaluate()

        def interrupted(*args, **kwargs):
            render_dossier(*args, **kwargs)
            raise KeyboardInterrupt

        with patch.object(pipeline, "render_dossier", side_effect=interrupted), self.assertRaises(KeyboardInterrupt):
            self.dispatch()
        self.assertEqual(self.jobs()[0]["status"], "writing")
        self.assertEqual(self.dispatch()["busy"], 1)
        with self.catalog._connect() as conn:
            conn.execute("UPDATE writer_jobs SET lease_until=0")
        self.assertEqual(self.dispatch()["reused"], 1)
        self.assertEqual(self.jobs()[0]["status"], "written")

    def test_concurrent_worker_respects_live_lease(self):
        self.evaluate()
        entered, release = Event(), Event()

        def paused(*args, **kwargs):
            entered.set()
            self.assertTrue(release.wait(10))
            return render_dossier(*args, **kwargs)

        with patch.object(pipeline, "render_dossier", side_effect=paused) as writer, ThreadPoolExecutor(1) as pool:
            first = pool.submit(self.dispatch)
            try:
                self.assertTrue(entered.wait(10))
                self.assertEqual(self.dispatch()["busy"], 1)
            finally:
                release.set()
            self.assertEqual(first.result(timeout=10)["written"], 1)
            writer.assert_called_once()
        self.assertEqual(self.jobs()[0]["attempts"], 1)

    def test_source_changes_during_render_keep_historical_output(self):
        self.evaluate()

        def changed(*args, **kwargs):
            output = render_dossier(*args, **kwargs)
            self.row["period"] += 1
            return output

        with patch.object(pipeline, "render_dossier", side_effect=changed):
            self.assertEqual(self.dispatch()["superseded"], 1)
        (old,) = self.jobs()
        self.assertFalse(pipeline.pipeline_report(self.catalog)["rows"][0]["current"])
        old_bundle = self.dest / self.sid / old["dossier_sha256"]
        self.assertEqual(old["status"], "superseded")
        self.assertTrue((old_bundle / "manifest.json").is_file())
        self.evaluate()
        self.assertEqual(self.dispatch()["written"], 1)
        report = pipeline.pipeline_report(self.catalog)
        (current,) = [j for j in report["writer_jobs"] if j["status"] == "written"]
        self.assertNotEqual(old["dossier_sha256"], current["dossier_sha256"])
        self.assertEqual(current["dossier_sha256"], report["rows"][0]["dossier_sha256"])
        self.assertTrue((old_bundle / "manifest.json").is_file())

    def test_interrupted_batch_retains_completed_prediction_and_retries_error_only(self):
        sid2 = str(int(self.sid) + 1)
        self.insert_target(sid2)
        self.rows.append(dict(self.row, source_id=sid2))
        self.compute.side_effect = [self.validate(self.row), KeyboardInterrupt]
        with self.assertRaises(KeyboardInterrupt):
            self.evaluate()
        self.compute.side_effect = [(sid2, self.signature, {"status": "ERROR"})]
        result = self.evaluate()
        self.assertEqual((result["validation_cached"], result["READY"], result["BLOCKED"]), (1, 1, 1))
        self.compute.side_effect = self.validate
        result = self.evaluate()
        self.assertEqual((result["validation_cached"], result["validation_computed"], result["READY"]), (1, 1, 2))
        self.assertEqual(self.dispatch()["written"], 2)

    def test_late_failure_cannot_erase_replacement_workers_draft(self):
        self.evaluate()
        entered, release = Event(), Event()

        def expired(*args, **kwargs):
            entered.set()
            self.assertTrue(release.wait(10))
            raise OSError("late worker failed")

        with ThreadPoolExecutor(1) as pool:
            try:
                with patch.object(pipeline, "render_dossier", side_effect=expired):
                    late = pool.submit(self.dispatch)
                    self.assertTrue(entered.wait(10))
                with self.catalog._connect() as conn:
                    conn.execute("UPDATE writer_jobs SET lease_until=0")
                self.assertEqual(self.dispatch()["written"], 1)
            finally:
                release.set()
            self.assertEqual(late.result(timeout=10)["error"], 0)
        (job,) = self.jobs()
        self.assertEqual(job["status"], "written")
        self.assertIsNone(job["last_error"])
        self.assertEqual(job["attempts"], 2)

    def test_solver_revision_with_identical_scores_still_dispatches_current_draft(self):
        self.evaluate()
        self.signature = "3" * 64
        self.assertEqual(self.evaluate()["validation_computed"], 1)
        self.assertEqual(self.dispatch()["written"], 1)
        self.assertEqual(self.evaluate()["validation_cached"], 1)
        self.assertEqual(self.dispatch()["reused"], 1)
        active = [j for j in self.jobs() if j["status"] != "superseded"]
        self.assertEqual(len(active), 1)

    def test_expired_last_attempt_does_not_remain_writing(self):
        self.evaluate()
        with (
            patch.object(pipeline, "render_dossier", side_effect=KeyboardInterrupt),
            self.assertRaises(KeyboardInterrupt),
        ):
            self.dispatch(max_attempts=1)
        with self.catalog._connect() as conn:
            conn.execute("UPDATE writer_jobs SET lease_until=0")
        self.assertEqual(self.dispatch(max_attempts=1)["exhausted"], 1)
        (job,) = self.jobs()
        self.assertEqual(job["status"], "error")
        self.assertEqual(job["attempts"], 1)
        self.assertFalse(self.dest.exists())

    def test_malformed_job_cannot_abort_the_next_writer(self):
        sid2 = str(int(self.sid) + 1)
        self.insert_target(sid2)
        self.rows.append(dict(self.row, source_id=sid2))
        self.assertEqual(self.evaluate()["READY"], 2)
        with self.catalog._connect() as conn:
            conn.execute("UPDATE writer_jobs SET dossier_json=? WHERE source_id=?", ("{broken", self.sid))
        result = self.dispatch()
        self.assertEqual(result["written"], 1)
        jobs = {job["source_id"]: job for job in self.jobs()}
        self.assertEqual(jobs[self.sid]["status"], "error")
        self.assertFalse((self.dest / self.sid).exists())
        self.assertEqual(jobs[sid2]["status"], "written")
