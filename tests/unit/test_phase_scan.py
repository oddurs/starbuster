"""The phase scan must accept a companion signal and refuse the signal of the visible star."""

from __future__ import annotations

import unittest

from scripts import phase_scan
from tests.unit.test_multi_clock import _curves
from tests.unit.test_pair_clock import _ORBIT


class PhaseScanTest(unittest.TestCase):
    def test_a_companion_signal_fits_best_at_the_measured_phase(self) -> None:
        ratio = _ORBIT["m1"] / _ORBIT["m2"]
        verdict = phase_scan.judge(phase_scan.phase_gain(_curves([(9.3, 0.004, ratio)]), 9.3, _ORBIT, steps=8))
        self.assertTrue(verdict["phase_ok"], verdict)

    def test_a_signal_of_the_visible_star_fits_best_at_another_phase(self) -> None:
        verdict = phase_scan.judge(phase_scan.phase_gain(_curves([(9.3, 0.004, -1.0)]), 9.3, _ORBIT, steps=8))
        self.assertFalse(verdict["phase_ok"], verdict)
        self.assertGreater(abs(verdict["best_phase"]), 0.25)


if __name__ == "__main__":
    unittest.main()
