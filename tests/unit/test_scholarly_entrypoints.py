"""The scholarly stage must be explicit about network work and run after writing."""

import io
import json
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

from starnoodle import cli
from starnoodle.catalog import DiscoveryCatalog


class ScholarlyEntrypoints(unittest.TestCase):
    def test_invalid_combinations_do_not_open_a_catalog(self):
        cases = (
            ["--scholarly-review", "review.json"],
            ["--daemon", "--search-literature"],
            ["--db", "catalog.db", "--search-literature"],
            ["--db", "catalog.db", "--literature-cache", "cache"],
            ["--db", "catalog.db", "--daemon", "--no-writer", "--search-literature"],
            ["--db", "catalog.db", "--scholarly-review", "review.json", "--verify-and-write"],
            ["--db", "catalog.db", "--scholarly-review", "review.json", "--cycle"],
            ["--db", "catalog.db", "--scholarly-review", "review.json", "--rv-only", "1"],
        )
        with patch.object(cli, "DiscoveryCatalog") as catalog, redirect_stderr(io.StringIO()):
            for args in cases:
                with self.subTest(args=args), self.assertRaises(SystemExit) as error:
                    cli.main(args)
                self.assertEqual(error.exception.code, 2)
            catalog.assert_not_called()

    def test_standalone_search_forwards_explicit_cache_and_evidence(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            catalog = Mock(spec=DiscoveryCatalog)
            output = io.StringIO()
            with (
                patch.object(cli, "DiscoveryCatalog", return_value=catalog),
                patch.object(cli, "run_scholarly_review", return_value={"summary": {"candidates": 3}}) as review,
                redirect_stdout(output),
            ):
                code = cli.main(
                    [
                        "--db",
                        str(root / "catalog.db"),
                        "--scholarly-review",
                        str(root / "review.json"),
                        "--search-literature",
                        "--literature-cache",
                        str(root / "cache"),
                        "--scholarly-assessments",
                        str(root / "assessment.json"),
                        "--catalog-priors",
                        str(root / "prior.json"),
                    ]
                )
            self.assertEqual(code, 0)
            review.assert_called_once_with(
                catalog,
                root / "review.json",
                cache_dir=root / "cache",
                live=True,
                assessments_path=root / "assessment.json",
                catalog_priors_path=root / "prior.json",
            )
            catalog.screen.assert_not_called()
            self.assertEqual(json.loads(output.getvalue())["scholarly"]["summary"]["candidates"], 3)

    def test_verification_handoff_propagates_the_literature_policy(self):
        catalog = Mock(spec=DiscoveryCatalog)
        with (
            patch.object(cli, "DiscoveryCatalog", return_value=catalog),
            patch.object(cli, "run_verification_pipeline", return_value={}) as run,
            redirect_stdout(io.StringIO()),
        ):
            cli.main(
                [
                    "--db",
                    "catalog.db",
                    "--verify-and-write",
                    "drafts",
                    "--search-literature",
                    "--literature-cache",
                    "cache",
                    "--no-live-metadata",
                ]
            )
        self.assertTrue(run.call_args.kwargs["search_literature"])
        self.assertEqual(run.call_args.kwargs["literature_cache"], Path("cache"))
        self.assertFalse(run.call_args.kwargs["live"])
