"""Exercise the automatic writer handoff and reject conflicting command modes."""

import io
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

from starnoodle import cli, daemon
from starnoodle.catalog import DiscoveryCatalog


class WriterEntrypointsTests(unittest.TestCase):
    def test_daemon_checks_and_designates_before_qualification_and_writes_before_export(self) -> None:
        root = Path(self.enterContext(TemporaryDirectory()))
        cfg = daemon.DaemonConfig(
            raw_dir=root,
            results_dir=root,
            budget_seconds=0,
            workers=2,
            fetch_live_metadata=False,
        )
        events = Mock()
        catalog = Mock(spec=DiscoveryCatalog)
        catalog.verify_all.return_value = {"verified": 0, "counts": {}}
        catalog.assign_designations.return_value = []
        catalog.export_report.return_value = {"summary": {}}
        events.attach_mock(catalog, "catalog")
        for method in ("evaluate_candidates", "dispatch_writer", "write_pipeline_report", "export_paper_bundle"):
            events.attach_mock(self.enterContext(patch.object(daemon, method, return_value={})), method)

        events.attach_mock(
            self.enterContext(patch.object(daemon, "run_scholarly_review", return_value={"summary": {}})),
            "run_scholarly_review",
        )
        daemon.run_daemon_cycle(catalog, cfg)
        self.assertEqual(
            [name for name, _, _ in events.mock_calls],
            [
                "catalog.screen",
                "catalog.query_results",
                "catalog.sample_posteriors",
                "catalog.verify_all",
                "catalog.assign_designations",
                "evaluate_candidates",
                "dispatch_writer",
                "write_pipeline_report",
                "catalog.export_report",
                "export_paper_bundle",
                "run_scholarly_review",
            ],
        )
        events.evaluate_candidates.assert_called_once_with(catalog, workers=2)
        events.dispatch_writer.assert_called_once_with(catalog, root / "writer")
        events.write_pipeline_report.assert_called_once_with(catalog, root / "verification-pipeline.json")

        events.reset_mock()
        cfg.writer_enabled = False
        daemon.run_daemon_cycle(catalog, cfg)
        catalog.verify_all.assert_called_once()
        catalog.export_report.assert_called_once()
        events.evaluate_candidates.assert_not_called()
        events.dispatch_writer.assert_not_called()
        events.write_pipeline_report.assert_not_called()
        events.run_scholarly_review.assert_not_called()

    def test_cli_rejects_invalid_writer_requests_before_touching_db(self) -> None:
        root = Path(self.enterContext(TemporaryDirectory()))
        base = ["--db", str(root / "research.db"), "--verify-and-write", str(root / "drafts")]
        self.enterContext(patch.object(cli, "DiscoveryCatalog", side_effect=AssertionError("opened database")))
        for args, message in [
            (["--verify-and-write"], "requires --db"),
            (["--no-writer"], "requires --daemon"),
            ([*base, "--workers", "0"], "workers must be positive"),
            ([*base, "--daemon"], "separately"),
            ([*base, "--cycle"], "separately"),
            ([*base, "--all"], "separately"),
            ([*base, "--hunt", str(root)], "separately"),
            ([*base, "--fetch-hunt", "unmodeled"], "separately"),
            ([*base, "1234567890123456789"], "separately"),
            ([*base, "--rv-only", "1"], "separately"),
            ([*base, "--screen-residuals", "1"], "separately"),
            ([*base, "--calibrate", str(root / "calibration.json")], "separately"),
        ]:
            with self.subTest(args=args), redirect_stderr(io.StringIO()) as errors:
                with self.assertRaises(SystemExit) as caught:
                    cli.main(args)
                self.assertEqual(caught.exception.code, 2)
                self.assertIn(message, errors.getvalue())
                self.assertEqual(list(root.iterdir()), [])
