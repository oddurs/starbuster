"""The engine runs without a person who looks at it. Its queue and its records must stay correct after any failure."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest import mock

import numpy as np
import pandas as pd
import requests

from scripts import drip

_TODAY = 2461402.0

_VIZIER_REPLY = """#Name: B/vsx
#Name: B/vsx/vsx
#Title: Variable Star indeX
OID\tName
 \t
----\t----
 42\tV1 Example

#RESOURCE=yCat_22580016
#Name: J/ApJS/258/16/tess-ebs
#Title: The Eclipsing Binary stars (TESS-EBs) catalog
"""


def _orbit(source_id: str, **changes: Any) -> dict[str, Any]:
    orbit = {"source_id": source_id, "solution_type": "Orbital", "ra": 10.0, "dec": 5.0, "m1": 1.0, "m2": 0.8}
    orbit |= {"period": 50.0, "period_error": 0.01, "eccentricity": 0.3, "eccentricity_error": 0.01}
    orbit |= {"t_periastron": 3.0, "t_periastron_error": 0.2, "inclination": 90.0, "inclination_error": 0.3}
    orbit |= {"arg_periastron": 40.0, "arg_periastron_error": 2.0, "v_arg_periastron": 40.0}
    return orbit | {"parallax": 5.0, "parallax_error": 0.01, "phot_g_mean_mag": 11.0, "radius_gspphot": 1.0} | changes


def _row(shift: float, passes: bool) -> dict[str, Any]:
    row = {"shift": shift, "passes": passes, "dip_significance": 50.0, "dip_time": 2459000.0, "dip_depth": 0.05}
    return row | {"dip_width": 0.3, "predicted": 2459000.1, "epoch_error": 0.2, "dips": 1}


class DripTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.db = drip.connect(self.folder / "drip.db")
        self.addCleanup(self.db.close)

    def _add(self, source_id: str, state: str, rank: float, checked: float | None = None) -> None:
        drip.add_stars(self.db, pd.DataFrame([_orbit(source_id) | {"rank": rank}]), "test", state, checked)

    def _state(self, source_id: str) -> str:
        return str(self.db.execute("SELECT state FROM stars WHERE source_id = ?", (source_id,)).fetchone()[0])

    def _run(self, fetch: Any, rows: list[dict[str, Any]]) -> None:
        with (
            mock.patch.object(drip.tess_fetch, "fetch_star", fetch),
            mock.patch.object(drip, "survey_star", lambda job: rows),
            mock.patch.object(drip, "examine"),
        ):
            drip.run(self.db, self.folder, count=10, vet_count=0, workers=1, today=_TODAY)

    @staticmethod
    def _fetch(star: dict[str, Any], out: Path, *_: Any) -> dict[str, Any]:
        (out / f"{star['source_id']}.npz").write_bytes(b"x")
        return {"sectors": 3}

    def test_a_star_is_searched_once_and_only_finds_keep_their_light_curve(self) -> None:
        self._add("1", "ready", 0.5)
        self._run(self._fetch, [_row(0.0, False), _row(0.17, False)])
        self.assertEqual(self._state("1"), "done")
        self.assertFalse((self.folder / "curves" / "1.npz").exists())
        self.assertEqual(drip.next_stars(self.db, 10, _TODAY + 1000), [])
        self._add("2", "ready", 0.5)
        self._run(self._fetch, [_row(0.0, True), _row(0.17, False)])
        self.assertEqual(self._state("2"), "find")
        self.assertTrue((self.folder / "curves" / "2.npz").exists())
        self.assertEqual(len(drip.finds(self.db)), 1)

    def test_a_star_without_data_on_a_date_returns_after_new_sectors(self) -> None:
        self._add("1", "ready", 0.5)
        self._run(self._fetch, [])
        self.assertEqual(self._state("1"), "waiting")
        self.assertEqual(drip.next_stars(self.db, 10, _TODAY + 10), [])
        self.assertEqual(len(drip.next_stars(self.db, 10, _TODAY + 60)), 1)

    def test_new_stars_keep_most_of_the_places(self) -> None:
        for n in range(20):
            self._add(f"new{n}", "ready", 0.1)
            self._add(f"old{n}", "waiting", 0.9, checked=0.0)
        names = [s["source_id"] for s in drip.next_stars(self.db, 10, _TODAY)]
        self.assertEqual(sum(n.startswith("new") for n in names), 8)

    def test_a_dead_archive_stops_the_run_and_the_stars_stay_in_the_queue(self) -> None:
        def broken(*_: Any) -> dict[str, Any]:
            raise requests.ConnectionError("down")

        self._add("1", "ready", 0.5)
        with self.assertRaises(SystemExit):
            self._run(broken, [])
        self.assertEqual(self._state("1"), "ready")
        self.assertEqual(self.db.execute("SELECT note FROM runs").fetchone()[0], "1 stars not fetched")

    def test_a_table_without_a_row_is_no_entry(self) -> None:
        self.assertEqual(drip.entries(_VIZIER_REPLY), ["B/vsx/vsx"])

    def test_a_catalogue_that_does_not_answer_is_an_error(self) -> None:
        reply = mock.Mock(text=_VIZIER_REPLY)
        with mock.patch.object(drip.requests, "get", return_value=reply), self.assertRaises(requests.RequestException):
            drip.catalogues(_orbit("1"))

    def test_only_a_date_that_is_known_well_enough_is_worth_a_search(self) -> None:
        self.assertGreater(drip.prospect(_orbit("1"), _TODAY), 0.5)
        self.assertEqual(drip.prospect(_orbit("1", period_error=2.0), _TODAY), 0.0)
        self.assertEqual(drip.prospect(_orbit("1", inclination=60.0), _TODAY), 0.0)

    def test_the_queue_takes_orbits_without_a_velocity(self) -> None:
        base = {**_orbit("0"), "significance": 30.0, "semi_major_axis": 0.4}
        orbits = pd.DataFrame([{**base, "source_id": s} for s in ("1", "2")])
        velocity = pd.DataFrame([{**base, "source_id": "2", "solution_type": "SB1"}])
        orbits = pd.concat([orbits, velocity]).drop(columns=["m1", "m2"])
        masses = pd.DataFrame({"source_id": ["1", "2"], "combination_method": "ORBITAL_M1", "m1": 1.0})
        table = drip.new_orbits(orbits, masses, _TODAY)
        self.assertEqual(table["source_id"].tolist(), ["1"])
        self.assertTrue(np.isfinite(json.loads(json.dumps(float(table["rank"].iloc[0])))))


if __name__ == "__main__":
    unittest.main()
