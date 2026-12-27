"""Eclipse times must be right, and a doubtful time or orbit count must not become a precise period."""

from __future__ import annotations

import unittest

import numpy as np
import pandas as pd

from scripts import eclipse_times as ecl

_EXPOSURE = 1 / 48


def _curve(middle: float, stop: float = 2.0) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(4)
    t = np.arange(-2.0, stop, _EXPOSURE)
    lost = ecl.trapezoid(t, middle, 0.3, 0.1, 0.05, _EXPOSURE)
    return 2459000.0 + t, (1 + 0.003 * t) * (1 - lost) + rng.normal(0, 0.0005, len(t))


class EclipseTimesTest(unittest.TestCase):
    def test_the_middle_is_measured_much_better_than_one_exposure(self) -> None:
        fit = ecl.fit_eclipse(*_curve(0.0372), 2459000.0, 0.3)
        assert fit is not None
        self.assertAlmostEqual(fit["bjd"], 2459000.0372, delta=0.002)
        self.assertAlmostEqual(fit["depth"], 0.05, delta=0.002)

    def test_half_an_eclipse_gives_no_time(self) -> None:
        self.assertIsNone(ecl.fit_eclipse(*_curve(0.0, stop=0.02), 2459000.0, 0.3))

    def test_repeated_eclipses_improve_the_period(self) -> None:
        cycles = np.array([0, 1, 38, 113])
        found = ecl.period_fit(2458494.1 + 19.6344 * cycles, np.full(4, 0.001), 19.638, 0.00225)
        self.assertEqual(found["period_from"], "eclipses")
        self.assertAlmostEqual(found["period"], 19.6344, places=5)
        self.assertLess(found["period_error"], 1e-4)

    def test_an_uncertain_orbit_count_keeps_the_gaia_period(self) -> None:
        found = ecl.period_fit(np.array([2458500.0, 2460500.3]), np.full(2, 0.001), 20.0, 0.1)
        self.assertEqual(found["period"], 20.0)
        self.assertNotEqual(found["period_from"], "eclipses")

    def test_a_forecast_carries_the_growing_error(self) -> None:
        element = {"source_id": "1", "side": "front", "epoch": 100.0, "epoch_error": 0.0}
        element |= {"period": 10.0, "period_error": 0.1, "depth": 0.1}
        dates = ecl.forecast(element, 195.0, 215.0)
        self.assertEqual([round(d["bjd"]) for d in dates], [200, 210])
        self.assertAlmostEqual(dates[1]["error_d"], 1.1)

    def test_a_star_beside_the_sun_is_marked(self) -> None:
        # On 21 March the Sun is at right ascension 0 and declination 0.
        future = pd.DataFrame({"source_id": ["sun", "night"], "bjd": [2461485.5, 2461485.5]})
        stars = pd.DataFrame({"source_id": ["sun", "night"], "ra": [0.0, 180.0], "dec": 0.0, "phot_g_mean_mag": 9.0})
        out = ecl.with_sky(future, stars).set_index("source_id")
        self.assertLess(out.loc["sun", "sun_deg"], 2)
        self.assertGreater(out.loc["night", "sun_deg"], 178)
        self.assertEqual(out.loc["sun", "date"], "2027-03-21 00:00")


if __name__ == "__main__":
    unittest.main()
