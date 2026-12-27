"""Weaker signals must be found, must be independent, and must keep the delay of their own star."""

from __future__ import annotations

import unittest

import numpy as np

from scripts import common_ratio as common
from scripts import multi_clock as multi
from scripts import pair_clock as clock
from tests.unit.test_pair_clock import _ORBIT, _STARTS


def _curves(signals: list[tuple[float, float, float]], shape: bool = False) -> multi.Curves:
    """Light curves with (frequency, amplitude, ratio) signals. With ``shape``, the first one is a sharp eclipse."""
    rng = np.random.default_rng(5)
    curves = []
    for start in _STARTS:
        t = start + np.arange(0, 26, 1 / 48)
        flux = 1 + rng.normal(0, 0.001, len(t))
        for n, (freq, amplitude, ratio) in enumerate(signals):
            phase = freq * (t + ratio * clock.host_delay(t, _ORBIT))
            if shape and n == 0:
                flux -= amplitude * np.exp(-0.5 * (((phase + 0.5) % 1 - 0.5) / 0.04) ** 2)
            else:
                flux += amplitude * np.cos(2 * np.pi * phase)
        curves.append(clock.clean(t, flux))
    return curves


class TestSignals(unittest.TestCase):
    def test_signals_come_in_order_of_strength(self):
        found = multi.find_signals(_curves([(9.13, 0.004, 0.9), (11.72, 0.002, 0.9)]))
        self.assertEqual(len(found), 2)
        self.assertAlmostEqual(found[0][0], 9.13, delta=0.004)
        self.assertAlmostEqual(found[1][0], 11.72, delta=0.004)

    def test_an_eclipse_is_one_signal(self):
        # The seventh harmonic and the mirror images of higher ones are not new signals.
        self.assertEqual(len(multi.find_signals(_curves([(3.305, 0.05, 0.9)], shape=True))), 1)

    def test_a_weak_companion_signal_is_found_behind_a_background_star(self):
        found = multi.find_signals(_curves([(5.21, 0.01, 0.0), (11.72, 0.004, 0.9)]))
        rows = [clock.time_signal(curves, freq / 2, _ORBIT, fakes=10) for freq, curves in found[:2]]
        self.assertLess(rows[0]["pair_over_static"], -25)
        self.assertGreater(rows[1]["pair_over_static"], 25)
        self.assertAlmostEqual(rows[1]["r"], 0.9, delta=3 * rows[1]["r_error"])


_GOOD = {
    "joint_static": 40.0,
    "joint_host": 90.0,
    "joint_mirror": -50.0,
    "supporting": 2,
    "opposing": 0,
    "joint_fake_rate": 0.01,
    "joint_mirror_fake_rate": 1.0,
}


class TestJointGrade(unittest.TestCase):
    def test_the_joint_grade_needs_every_condition(self):
        self.assertEqual(multi.joint_grade(_GOOD), "confirmed")
        for change in (
            {"joint_static": 20.0},
            {"joint_host": 20.0},
            {"joint_mirror": 41.0},
            {"supporting": 1},
            {"joint_fake_rate": 0.2},
            {"joint_fake_rate": np.nan},
        ):
            self.assertEqual(multi.joint_grade({**_GOOD, **change}), "", change)

    def test_the_reversed_orbit_must_pass_the_same_limits(self):
        back = {**_GOOD, "joint_static": -50.0, "joint_host": -40.0, "joint_mirror": 40.0}
        back |= {"supporting": 0, "opposing": 2, "joint_mirror_fake_rate": 0.01}
        self.assertEqual(multi.joint_grade(back), "reversed")
        for change in ({"joint_host": -70.0}, {"opposing": 1}, {"joint_mirror_fake_rate": 0.2}, {"joint_mirror": 24.0}):
            self.assertEqual(multi.joint_grade({**back, **change}), "", change)

    def test_a_signal_needs_a_plausible_mass_ratio(self):
        row = {"grade": "confirmed pair", "r": 0.9, "r_error": 0.1, "r_expected": 0.8}
        row |= {"pair_over_static": 40.0, "pair_over_host": 60.0, "mirror_over_static": -30.0}
        self.assertTrue(multi.passes(row))
        self.assertFalse(multi.passes({**row, "r": 7.0}))
        self.assertFalse(multi.passes(row, -1))
        back = {**row, "grade": "", "r": -0.9, "pair_over_static": -30.0, "mirror_over_static": 40.0}
        back |= {"pair_over_host": -20.0, "mirror_fake_rate": 0.01}
        self.assertTrue(multi.passes(back, -1))
        self.assertFalse(multi.passes({**back, "r": -9.0}, -1))
        self.assertFalse(multi.passes({**back, "mirror_fake_rate": 0.2}, -1))
        # The visible star explains this signal as well as the reversed orbit does.
        self.assertFalse(multi.passes({**back, "pair_over_host": -65.0}, -1))


class TestCommonRatio(unittest.TestCase):
    def test_the_shared_orbit_error_does_not_average_out(self):
        rng = np.random.default_rng(1)
        shift = rng.normal(0, 0.1, (4000, 1))
        result = common.common_ratio(np.array([1.1, 0.9]), np.array([0.1, 0.1]), 1 + shift * np.ones((1, 2)))
        self.assertAlmostEqual(result["r_common"], 1.0)
        self.assertAlmostEqual(result["chi2"], 2.0)
        self.assertAlmostEqual(result["r_common_error"], np.hypot(0.1 / 2**0.5, 0.1), delta=0.004)


if __name__ == "__main__":
    unittest.main()
