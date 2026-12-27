"""ZTF must confirm a real period and must not confirm random faint points."""

from __future__ import annotations

import unittest
from typing import Any

import numpy as np

from scripts import ztf_check


class ZtfCheckTest(unittest.TestCase):
    def setUp(self) -> None:
        rng = np.random.default_rng(5)
        self.times = np.sort(2458300 + np.floor(rng.uniform(0, 2600, 900)) + rng.normal(0.8, 0.08, 900))
        self.noise = rng.normal(0, 0.012, 900)
        self.rng = rng

    def _check(self, fainter: np.ndarray, period: float = 40.05) -> dict[str, Any]:
        return ztf_check.repeats(self.times, fainter, 2459000.0, period, 0.05, 0.2, 0.5)

    def test_eclipses_with_one_period_are_seen_and_measure_it(self) -> None:
        phase = (self.times - 2459000.0 + 20) % 40.0 - 20
        result = self._check(self.noise + np.where(np.abs(phase) < 0.2, 0.24, 0.0))
        self.assertEqual(result["verdict"], "seen again")
        self.assertLess(abs(result["period"] - 40.0), 0.01)

    def test_random_faint_points_are_not_an_eclipse(self) -> None:
        seen = 0
        for _ in range(20):
            fainter = self.noise.copy()
            fainter[self.rng.choice(900, 4, replace=False)] += 0.24
            seen += self._check(fainter)["verdict"] == "seen again"
        self.assertLessEqual(seen, 3)

    def test_a_dip_below_the_noise_cannot_be_tested(self) -> None:
        result = ztf_check.repeats(self.times, self.noise, 2459000.0, 40.0, 0.05, 0.01, 0.5)
        self.assertEqual(result["verdict"], "not possible")


if __name__ == "__main__":
    unittest.main()
