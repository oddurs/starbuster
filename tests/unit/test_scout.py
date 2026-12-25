"""Archive-free tests for target selection before downloading epochs."""

import csv
import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import MagicMock, patch

import pandas as pd

from scripts import scout, scout_epochs


class SearchTests(unittest.TestCase):
    def test_waves_partition_the_source_id_range(self) -> None:
        ranges = sorted(bounds for wave in range(6) for bounds in scout.search_ranges(wave))
        start = 0
        for lo, hi in ranges:
            self.assertEqual(lo, start)
            self.assertLessEqual(lo, hi)
            start = hi + 1
        self.assertEqual(start, 12 << 59)
        with self.assertRaises(ValueError):
            scout.search_ranges(6)

    def setUp(self) -> None:
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.output = Path(tmp.name) / "run"
        self.db = Path(tmp.name) / "catalog.db"
        self.sid = 2022873697473798016
        with closing(sqlite3.connect(self.db)) as conn:
            conn.execute("CREATE TABLE targets(source_id INTEGER)")
            conn.execute("INSERT INTO targets VALUES (?)", (self.sid,))
            conn.commit()
        self.pool = pd.DataFrame(
            {
                "source_id": [self.sid + i for i in range(1, 6)],
                "ruwe": [2.0] * 5,
                "astrometric_excess_noise": [0.6, 0.5, 0.4, 0.3, 0.2],
                "rv_renormalised_gof": [100.0, 50.0, 45.0, 40.0, 60.0],
            }
        )

    def test_only_absent_orbits_with_complete_coverage_enter_manifest(self) -> None:
        rows = [
            {"source_id": str(sid), "prior_status": "NO_MATCH_IN_SCOPE", "search_coverage": "COMPLETE"}
            for sid in self.pool.source_id
        ]
        rows[2]["prior_status"] = "KNOWN_ORBIT"
        rows[3].update(prior_status="UNRESOLVED", search_coverage="INCOMPLETE")
        priors = {"searches": [{"status": "COMPLETE"}], "sources": rows, "counts": {"n_known_orbit": 1}}
        with (
            patch.object(scout, "query_unmodeled_rv_astro_candidates", return_value=self.pool) as query,
            patch.object(scout, "collect_catalog_priors", return_value=priors),
        ):
            summary = scout.scout([self.db], 2, self.output)
            limited = self.output / "limited"
            smaller = scout.scout([self.db], 2, limited, limit=1)
            self.assertEqual(smaller["eligible"], 3)
            self.assertEqual(smaller["selected"], 1)
            with (limited / "manifest.csv").open() as stream:
                self.assertEqual([row["source_id"] for row in csv.DictReader(stream)], [str(self.sid + 5)])
        self.assertIn(self.sid, query.call_args.kwargs["exclude_source_ids"])
        self.assertIn(scout.BENCHMARKS["bh3"].source_id, query.call_args.kwargs["exclude_source_ids"])
        self.assertEqual(summary["preferred"], 2)
        self.assertEqual(summary["unresolved"], 1)
        with (self.output / "manifest.csv").open() as f:
            self.assertEqual([row["source_id"] for row in csv.DictReader(f)], [str(self.sid + i) for i in (5, 2, 1)])

    def test_failed_query_keeps_audit_and_stops_before_download(self) -> None:
        with (
            patch.object(scout, "query_unmodeled_rv_astro_candidates", return_value=self.pool),
            patch.object(scout, "collect_catalog_priors", return_value={"searches": [{"status": "ERROR"}]}),
            self.assertRaisesRegex(RuntimeError, "Incomplete Gaia queries"),
        ):
            scout.scout([self.db], 1, self.output)
        self.assertTrue((self.output / "priors.json").is_file())
        self.assertFalse((self.output / "manifest.csv").exists())

    def test_empty_search_preserves_headers_and_existing_outputs(self) -> None:
        with patch.object(scout, "query_unmodeled_rv_astro_candidates", return_value=self.pool.iloc[:0]):
            result = scout.scout([self.db], 1, self.output)
            self.assertEqual(result["selected"], 0)
            self.assertEqual(len((self.output / "manifest.csv").read_text().splitlines()), 1)
            with self.assertRaises(FileExistsError):
                scout.scout([self.db], 1, self.output)


class EpochTests(unittest.TestCase):
    def test_region_selection_including_leading_zero_and_last_face(self) -> None:
        files: scout_epochs.Index = {"0103": [], "B312": [], "320021": []}
        self.assertEqual(scout_epochs._region(177905860457347072, files), "0103")
        self.assertEqual(scout_epochs._region(6828879944874556160, files), "B312")
        self.assertEqual(scout_epochs._region(2022873697473798016, files), "320021")
        with self.assertRaisesRegex(ValueError, "Expected one archive region"):
            scout_epochs._region(2022873697473798016, files | {"320": []})

    def test_truncated_and_ignored_ranges_fail(self) -> None:
        session = MagicMock()
        response = session.get.return_value.__enter__.return_value
        response.status_code = 200
        with self.assertRaisesRegex(ValueError, "Unexpected byte range"):
            scout_epochs._chunk(session, "archive", 20, 7, 9)
        response.status_code = 206
        response.headers = {"Content-Range": "bytes 7-8/20"}
        response.content = b"x"
        with self.assertRaisesRegex(ValueError, "Truncated"):
            scout_epochs._chunk(session, "archive", 20, 7, 9)
        response.content = b"xy"
        self.assertEqual(scout_epochs._chunk(session, "archive", 20, 7, 9), b"xy")

    def test_tuple_serialization_matches_reference_epochs(self) -> None:
        self.assertEqual(scout_epochs._cell([float("nan"), None, 0.1, False]), "(NaN, NaN, 0.1, false)")

    def test_transits_across_files_and_resume_integrity(self) -> None:
        sid = 2022873697473798016

        def rv(transit: int) -> dict[str, object]:
            row: dict[str, object] = dict.fromkeys(scout_epochs._COLUMNS["epoch_rv"])
            row.update(
                source_id=sid,
                transit_id=transit,
                rv_validity_flag=True,
                obs_time_rv=2100.0,
                radial_velocity=8.1,
                radial_velocity_error=0.2,
            )
            return row

        files = {"320021": [("first", 100), ("second", 130)]}
        with TemporaryDirectory() as tmp, patch.object(scout_epochs, "_rows", side_effect=[[rv(1)], [rv(2)]]) as read:
            dest = Path(tmp)
            scout_epochs._download(dest, sid, "epoch_rv", files)
            target = dest / f"{sid}.epoch_rv.csv"
            self.assertEqual(len(target.read_text().splitlines()), 3)
            scout_epochs._download(dest, sid, "epoch_rv", files)
            self.assertEqual(read.call_count, 2)
            target.write_bytes(target.read_bytes().replace(b"8.1,", b"8.2,"))
            with self.assertRaisesRegex(ValueError, "Changed epoch"):
                scout_epochs._download(dest, sid, "epoch_rv", files)

        with TemporaryDirectory() as tmp, patch.object(scout_epochs, "_rows", return_value=[rv(1)]):
            with self.assertRaisesRegex(ValueError, "duplicate transits"):
                scout_epochs._download(Path(tmp), sid, "epoch_rv", files)
            self.assertEqual(list(Path(tmp).iterdir()), [])
