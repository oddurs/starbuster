"""The predicted date must be right, a real eclipse must pass, and other dips must not."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from typing import Any

import numpy as np

from scripts import predicted_eclipses as ecl
from scripts.pair_clock import _GAIA_EPOCH

_ORBIT: dict[str, Any] = {
    "source_id": "42",
    "solution_type": "AstroSpectroSB1",
    "period": 80.0,
    "period_error": 0.01,
    "eccentricity": 0.3,
    "eccentricity_error": 0.005,
    "t_periastron": 20.0,
    "t_periastron_error": 0.05,
    "arg_periastron": 60.0,
    "arg_periastron_error": 0.3,
    "inclination": 90.0,
    "inclination_error": 0.2,
    "m1": 1.5,
    "m2": 1.0,
    "radius_gspphot": 2.0,
}


def _sky_position(when: float) -> tuple[float, float]:
    """Companion minus star along the line of sight and across it, in units of the semi-major axis."""
    ecc, omega = _ORBIT["eccentricity"], np.radians(_ORBIT["arg_periastron"])
    mean = 2 * np.pi * (when - _GAIA_EPOCH - _ORBIT["t_periastron"]) / _ORBIT["period"]
    anomaly = mean
    for _ in range(60):
        anomaly = mean + ecc * np.sin(anomaly)
    true = 2 * np.arctan2(np.sqrt(1 + ecc) * np.sin(anomaly / 2), np.sqrt(1 - ecc) * np.cos(anomaly / 2))
    distance = 1 - ecc * np.cos(anomaly)
    # The star recedes at maximum speed at the ascending node, so its own depth is r sin(true + omega).
    return -distance * np.sin(true + omega), distance * np.cos(true + omega)


def _survey(dips: list[float], depth: float = 0.03, start_offset: float = 12.0) -> list[dict[str, Any]]:
    rng = np.random.default_rng(3)
    event = ecl.crossing({**_ORBIT, "omega": 60.0}, "front", 2.0)
    t = event["epoch"] - start_offset + np.arange(0, 26, 1 / 48)
    flux = 1 + rng.normal(0, 0.0005, len(t))
    for when in dips:
        flux[np.abs(t - event["epoch"] - when) < 0.2] -= depth
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "42.npz"
        np.savez(path, t1=t, f1=flux)
        return ecl.survey_star((_ORBIT, path))


class PredictedEclipseTest(unittest.TestCase):
    def test_the_companion_is_in_front_of_and_behind_the_star_on_the_predicted_dates(self) -> None:
        for side, sign in (("front", -1), ("behind", 1)):
            event = ecl.crossing({**_ORBIT, "omega": 60.0}, side, 2.0)
            along, across = _sky_position(event["epoch"])
            self.assertAlmostEqual(across, 0.0, places=6)
            self.assertEqual(np.sign(along), sign)

    def test_an_edge_on_orbit_eclipses_and_a_tilted_one_does_not(self) -> None:
        edge = ecl.crossing({**_ORBIT, "omega": 60.0}, "front", 2.0)
        tilted = ecl.crossing({**_ORBIT, "omega": 60.0, "inclination": 80.0}, "front", 2.0)
        self.assertGreater(edge["chance"], 0.95)
        self.assertEqual(tilted["chance"], 0.0)

    def test_errors_of_periastron_angle_and_time_that_move_together_do_not_blur_the_date(self) -> None:
        loose = {**_ORBIT, "omega": 60.0, "arg_periastron_error": 9.0, "t_periastron_error": 2.0}
        apart = ecl.crossing(loose, "front", 2.0)
        together = ecl.crossing({**loose, "periastron_correlation": 0.999}, "front", 2.0)
        self.assertEqual(apart["epoch"], together["epoch"])
        self.assertLess(together["epoch_error"], 0.5 * apart["epoch_error"])

    def test_a_dip_on_the_predicted_date_passes_only_on_that_date(self) -> None:
        rows = _survey([0.0])
        passed = [(r["side"], r["shift"]) for r in rows if r["passes"]]
        self.assertEqual(passed, [("front", 0.0)])
        self.assertAlmostEqual(next(r for r in rows if r["passes"])["dip_depth"], 0.03, delta=0.003)

    def test_a_quiet_star_does_not_pass(self) -> None:
        self.assertFalse(any(r["passes"] for r in _survey([])))

    def test_an_inner_binary_that_dips_on_many_dates_does_not_pass(self) -> None:
        self.assertFalse(any(r["passes"] for r in _survey([-9.0, -6.0, -3.0, 0.0, 3.0, 6.0, 9.0])))


if __name__ == "__main__":
    unittest.main()
