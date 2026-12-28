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
        self.triple: list[dict[str, Any]] = []

    def _add(self, source_id: str, state: str, rank: float, checked: float | None = None) -> None:
        drip.add_stars(self.db, pd.DataFrame([_orbit(source_id) | {"rank": rank}]), "test", state, checked)

    def _state(self, source_id: str) -> str:
        return str(self.db.execute("SELECT state FROM stars WHERE source_id = ?", (source_id,)).fetchone()[0])

    def _run(self, fetch: Any, rows: list[dict[str, Any]]) -> None:
        with (
            mock.patch.object(drip.tess_fetch, "fetch_star", fetch),
            mock.patch.object(drip, "survey_star", lambda job: rows),
            mock.patch.object(drip, "examine"),
            mock.patch.object(drip, "examine_triples"),
            mock.patch.object(drip.triple_eclipses, "scan_star", lambda job: self.triple),
            mock.patch.object(drip, "confirm"),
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

    def test_a_triple_star_is_kept_although_the_eclipse_rule_rejects_it(self) -> None:
        self._add("1", "ready", 0.5)
        self.triple = [{"source_id": "1"}, _row(0.0, True) | {"inner_period": 2.0}]
        self._run(self._fetch, [_row(0.0, False)])
        self.assertEqual(self._state("1"), "done")
        self.assertTrue((self.folder / "curves" / "1.npz").exists())
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM triples").fetchone()[0], 1)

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

    def test_only_a_star_that_fails_alone_leaves_the_queue(self) -> None:
        def broken_for(names: str) -> Any:
            def fetch(star: dict[str, Any], out: Path, *rest: Any) -> dict[str, Any]:
                if star["source_id"] in names:
                    raise requests.ConnectionError("down")
                return self._fetch(star, out, *rest)

            return fetch

        def tries() -> int:
            return int(self.db.execute("SELECT tries FROM stars WHERE source_id = '1'").fetchone()[0])

        for name in "123":
            self._add(name, "ready", 0.5)
        self._run(broken_for("12"), [_row(0.0, False)])
        self.assertEqual(tries(), 0)
        self._add("4", "ready", 0.5)
        self._add("5", "ready", 0.5)
        self._run(broken_for("1"), [_row(0.0, False)])
        self.assertEqual(tries(), 1)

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

    def test_a_lane_with_more_new_finds_gets_more_places(self) -> None:
        for lane, listed in (("poor", ["B/vsx/vsx"]), ("rich", [])):
            table = pd.DataFrame([_orbit(f"{lane}{n}") | {"rank": 0.5} for n in range(40)])
            drip.add_stars(self.db, table, lane, "ready")
            for n in range(20):
                name = f"{lane}{n}"
                self.db.execute("UPDATE stars SET state = 'find', checked = 1 WHERE source_id = ?", (name,))
                self.db.execute("INSERT INTO finds VALUES (?, 1, ?)", (name, json.dumps({"listed": listed})))
        share = drip.places(self.db, 100)
        self.assertGreater(share["rich"], 5 * share["poor"])
        self.assertGreaterEqual(share["poor"], 1)

    def test_a_star_without_a_row_in_the_main_table_does_not_hold_up_its_lane(self) -> None:
        for name in ("1", "2", "3"):
            self._add(name, "guess", 0.5)
        self.db.execute("INSERT INTO known VALUES ('3')")
        light = pd.DataFrame({"source_id": ["1", "3"], "phot_g_mean_mag": 11.0, "radius_gspphot": 1.0})
        with mock.patch.object(drip.census_fetch, "photometry", return_value=light):
            drip.vet(self.db, 10, _TODAY)
        self.assertEqual([self._state(s) for s in ("1", "2", "3")], ["ready", "failed", "listed"])

    def test_a_find_that_ztf_cannot_deliver_does_not_hold_up_the_next(self) -> None:
        for name in ("1", "2"):
            self._add(name, "find", 0.5)
            detail = {"listed": [], "pixels": "target", "ra": 1.0, "dec": 2.0, "phot_g_mean_mag": 13.0}
            self.db.execute("INSERT INTO finds VALUES (?, 1, ?)", (name, json.dumps(detail)))
        with mock.patch.object(drip.ztf_check, "fetch", side_effect=requests.Timeout) as fetch:
            drip.confirm(self.db)
            drip.confirm(self.db)
        self.assertEqual(fetch.call_count, 2)
        self.assertEqual(drip.finds(self.db)["ztf_tries"].tolist(), [1, 1])

    def _velocity(self, **changes: Any) -> pd.DataFrame:
        orbit = _orbit("1", solution_type="SB1", semi_amplitude_primary=30.0, significance=20.0, period=10.0)
        orbit |= {"ra": np.nan, "dec": np.nan, "correlations": np.array([0.1, 0.99]), "period_error": 1e-4}
        return pd.DataFrame([{k: v for k, v in orbit.items() if k not in ("m1", "m2")} | changes])

    def test_a_velocity_orbit_gets_the_chance_of_a_random_view(self) -> None:
        table = drip.velocity_orbits(self._velocity(), _TODAY)
        self.assertEqual(table["periastron_correlation"].tolist(), [0.99])
        self.assertTrue(0.03 < table["rank"].iloc[0] < 0.2)
        orbit = table.iloc[0].to_dict() | {"radius_gspphot": 1.2}
        self.assertTrue(0.03 < drip.prospect(orbit, _TODAY) < 0.2)
        # The dip of a small star in front of a giant is too shallow.
        self.assertLess(drip.prospect(orbit | {"radius_gspphot": 12.0}, _TODAY), 0.5 * 13 / 25)
        both = pd.concat([self._velocity(), self._velocity(solution_type="Orbital")])
        self.assertTrue(drip.velocity_orbits(both, _TODAY).empty)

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
