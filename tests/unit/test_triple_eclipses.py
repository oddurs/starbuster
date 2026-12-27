"""The eclipses of the close pair must go away, and the dip of the third star must stay."""

from __future__ import annotations

import unittest

import numpy as np

from scripts import triple_eclipses


class TripleTest(unittest.TestCase):
    def test_only_the_dip_that_does_not_repeat_stays(self) -> None:
        times = 2459000.0 + np.arange(0, 26, 1 / 48)
        rng = np.random.default_rng(1)
        pair = np.where(np.abs((times / 1.7) % 1 - 0.5) < 0.05, 0.1, 0.0)
        third = np.where(np.abs(times - 2459013.0) < 0.2, 0.04, 0.0)
        slow = 0.01 * np.sin(times / 4)
        flux = 1 - pair - third + slow + rng.normal(0, 0.0005, len(times))
        ((times, clean),) = triple_eclipses.without_pair([(times, flux)], 1.7, cut=False)
        slow = 0.01 * np.sin(times / 4)
        dip = np.abs(times - 2459013.0) < 0.15
        rest = np.abs(times - 2459013.0) > 0.3
        self.assertGreater(1 - np.median(clean[dip]), 0.025)
        self.assertLess(np.percentile(np.abs(clean - 1 - slow)[rest], 95), 0.02)

    def test_a_wrong_pair_period_is_found_out(self) -> None:
        times = 2459000.0 + np.arange(0, 26, 1 / 48)
        noise = np.random.default_rng(2).normal(0, 0.0005, len(times))
        close = 1 - np.where(np.abs((times / 1.7) % 1 - 0.5) < 0.05, 0.1, 0.0) + noise
        wide = 1 - np.where(np.abs((times / 11.9) % 1 - 0.5) < 0.02, 0.1, 0.0) + noise
        self.assertGreater(triple_eclipses.pair_signal([(times, close)], 1.7)[1], 10)
        self.assertLess(triple_eclipses.pair_signal([(times, wide)], 0.213)[1], 3)

    def test_dips_of_the_long_orbit_are_not_a_pair(self) -> None:
        eclipses = [2459000.0 + n * 22.07 + part for n in range(9) for part in (0.0, 10.8)]
        self.assertEqual(triple_eclipses.strays(eclipses, 22.07), [])
        pair = [2459000.0 + n * 1.7 for n in range(9)]
        self.assertGreaterEqual(len(triple_eclipses.strays(pair, 22.07)), 3)

    def test_the_search_finds_the_pair_and_the_dips_that_show_it(self) -> None:
        times = 2459000.0 + np.arange(0, 26, 1 / 48)
        noise = np.random.default_rng(3).normal(0, 0.0005, len(times))
        third = np.where(np.abs(times - 2459013.0) < 0.2, 0.1, 0.0)
        flux = 1 - np.where(np.abs((times / 3.1) % 1 - 0.5) < 0.03, 0.02, 0.0) - third + noise
        found = triple_eclipses.find_pair([(times, flux)])
        assert found is not None
        self.assertAlmostEqual(found[0], 3.1, delta=0.03)
        present, dips = triple_eclipses.pair_dips([(times, flux)], found[0])
        self.assertGreater(present, 0.8)
        self.assertTrue(all(abs((t / 3.1) % 1 - 0.5) < 0.05 for t in dips))

    def test_the_depth_is_that_of_the_dip_itself(self) -> None:
        times = 2459000.0 + np.arange(0, 26, 1 / 48)
        flux = np.where(np.abs(times - 2459010.0) < 0.08, 0.97, 1.0)
        self.assertAlmostEqual(triple_eclipses.depth_at([(times, flux)], 2459010.0), 0.03, places=6)
        with self.assertRaises(ValueError):
            triple_eclipses.depth_at([(times, flux)], 2459100.0)

    def test_a_pair_next_to_the_star_is_not_a_triple(self) -> None:
        for pair, expected in (
            ("target, target, target", True),
            ("too few images, target, target", True),
            ("too faint, too faint, target", False),
            ("neighbour, target, target", False),
            ("", False),
        ):
            self.assertEqual(triple_eclipses.on_star({"outer": "target", "pair": pair}), expected, pair)

    def test_a_sector_with_too_few_cycles_is_left_out(self) -> None:
        times = 2459000.0 + np.arange(0, 26, 1 / 48)
        self.assertEqual(triple_eclipses.without_pair([(times, np.ones_like(times))], 12.0, cut=True), [])


if __name__ == "__main__":
    unittest.main()
