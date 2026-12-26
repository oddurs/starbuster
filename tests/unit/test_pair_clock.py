"""Injected signals must come back from the right star, with the right mass ratio."""

from __future__ import annotations

import unittest

import numpy as np
import pandas as pd

from scripts import pair_clock as clock
from scripts.tess_fetch import bin_curve, light_curve_urls

_ORBIT = {
    "source_id": "1",
    "solution_type": "AstroSpectroSB1",
    "period": 700.0,
    "period_error": 1.0,
    "eccentricity": 0.3,
    "t_periastron": 40.0,
    "arg_periastron": 60.0,
    "omega": 60.0,
    "v_arg_periastron": 60.0,
    "v_semi_amplitude_primary": 45.0,
    "v_semi_amplitude_primary_error": 0.1,
    "inclination": 80.0,
    "m1": 1.2,
    "m2": 1.5,
}
_STARTS = (2458500, 2458527, 2459230, 2459960, 2460320, 2460700)


def _curves(ratio: float, amplitude: float = 0.01) -> list[tuple[np.ndarray, np.ndarray]]:
    rng = np.random.default_rng(3)
    curves = []
    for start in _STARTS:
        t = start + np.arange(0, 26, 1 / 48)
        emitted = t + ratio * clock.host_delay(t, _ORBIT)
        phase = 2 * np.pi * emitted / 0.4
        signal = amplitude * np.cos(2 * phase) + 0.3 * amplitude * np.cos(phase + 0.4)
        curves.append(clock.clean(t, 1 + signal + rng.normal(0, 0.002, len(t))))
    return curves


class TestDelay(unittest.TestCase):
    def test_the_slope_of_the_delay_is_the_radial_velocity(self):
        t = np.linspace(2458000, 2458700, 20001)
        speed = np.gradient(clock.host_delay(t, _ORBIT), t) * 299792.458
        self.assertAlmostEqual(np.ptp(speed) / 2, 45.0, delta=0.02)
        # Periastron: velocity is K (1 + e) cos(omega) above the systemic value.
        peri = 2457936.875 + 40.0
        slope = np.interp(peri + 700.0, t, speed)
        self.assertAlmostEqual(slope, 45.0 * 1.3 * np.cos(np.radians(60)), delta=0.1)

    def test_the_velocity_orbit_settles_the_node(self):
        orbit = {**_ORBIT, "solution_type": "Orbital", "arg_periastron": 60.0}
        self.assertEqual(clock.velocity_node({**orbit, "v_arg_periastron": 235.0}), 240.0)
        self.assertEqual(clock.velocity_node({**orbit, "v_arg_periastron": 70.0}), 60.0)
        self.assertIsNone(clock.velocity_node({**orbit, "v_arg_periastron": 150.0}))


class TestTiming(unittest.TestCase):
    def test_a_signal_from_the_pair_gives_the_mass_ratio(self):
        row = clock.time_signal(_curves(0.9), 2.5003, _ORBIT, fakes=10)
        self.assertAlmostEqual(row["r"], 0.9, delta=3 * row["r_error"])
        self.assertLess(row["r_error"], 0.2)
        self.assertAlmostEqual(row["r_coherent"], 0.9, delta=0.1)
        self.assertGreater(row["pair_over_static"], 25)
        self.assertGreater(row["pair_over_host"], 100)
        self.assertGreater(row["odd_power"], 25)

    def test_a_signal_from_the_visible_star_has_the_other_sign(self):
        row = clock.time_signal(_curves(-1.0), 2.5003, _ORBIT, fakes=10)
        self.assertAlmostEqual(row["r"], -1.0, delta=3 * row["r_error"])
        self.assertLess(row["pair_over_host"], -100)
        self.assertNotIn("m1_clock", row)
        self.assertEqual(clock.grade(row), "visible star signal")

    def test_a_background_star_does_not_follow_the_orbit(self):
        row = clock.time_signal(_curves(0.0), 2.5003, _ORBIT, fakes=10)
        self.assertLess(row["pair_over_static"], -25)
        self.assertNotIn("r", row)
        self.assertEqual(clock.grade(row), "")

    def test_the_reversed_orbit_counts_false_detections_only(self):
        base = {"pair_over_static": -40.0, "mirror_over_static": 60.0, "r": -0.4, "r_error": 0.05, "grade": ""}
        rows = [
            base,
            {**base, "grade": "visible star signal"},
            {**base, "mirror_over_static": 10.0},
            {**base, "r": 0.4},
        ]
        self.assertEqual(clock.reversed_passes(pd.DataFrame(rows)), 1)

    def test_the_grade_needs_every_condition(self):
        good = {
            "pair_over_static": 40.0,
            "pair_over_host": 60.0,
            "mirror_over_static": -10.0,
            "fake_rate": 0.01,
            "r": 0.9,
            "r_error": 0.1,
            "odd_power": 80.0,
        }
        self.assertEqual(clock.grade(good), "confirmed pair")
        self.assertEqual(clock.grade({**good, "odd_power": 5.0}), "confirmed companion signal")
        self.assertEqual(clock.grade({**good, "r_error": 0.4}), "candidate")
        self.assertEqual(clock.grade({k: v for k, v in good.items() if k != "r"}), "candidate")
        self.assertEqual(clock.grade({**good, "fake_rate": 0.2}), "candidate")
        self.assertEqual(clock.grade({**good, "pair_over_host": 3.0}), "")
        self.assertEqual(clock.grade({**good, "mirror_over_static": 45.0}), "")

    def test_masses_follow_from_the_two_arms(self):
        # A star of 1.0 and a pair of 2.0 solar masses on a 1 au circular edge-on orbit.
        period = 365.25 / 3**0.5
        speed = 2 * np.pi * (2 / 3) * 149597870.7 / (period * 86400)
        orbit = {**_ORBIT, "period": period, "eccentricity": 0.0, "inclination": 90.0}
        m1, m2 = clock.dynamic_masses(0.5, {**orbit, "v_semi_amplitude_primary": speed})
        self.assertAlmostEqual(m1, 1.0, delta=0.002)
        self.assertAlmostEqual(m2, 2.0, delta=0.004)


class TestCurves(unittest.TestCase):
    def test_bins_keep_the_mean_time_and_flux(self):
        t = np.arange(0, 1, 200 / 86400)
        time, flux = bin_curve(t, 2 * t)
        self.assertLess(len(time), len(t) / 8)
        np.testing.assert_allclose(flux, 2 * time)

    def test_slow_cadence_is_unchanged(self):
        t = np.arange(0, 1, 1 / 48)
        self.assertIs(bin_curve(t, t)[0], t)

    def test_product_address(self):
        url = light_curve_urls(394452884, 11)[0]
        self.assertIn("/s0011/0000/0003/9445/2884/hlsp_qlp_tess_ffi_s0011-0000000394452884_", url)


if __name__ == "__main__":
    unittest.main()
