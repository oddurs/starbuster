"""Decision rule and table comparison for the SB1 companion-light survey."""

import unittest

import numpy as np
import pandas as pd

from scripts.sb1_light import faintest_ms_eta, label, table_eta, verdict
from starnoodle.solvers.kepler import AU_PER_DAY_TO_KM_S, thiele_innes


class Sb1LightTests(unittest.TestCase):
    def test_labels_put_bad_velocities_before_luminous_notes(self) -> None:
        self.assertEqual(label("SB2; RVs inconsistent with orbit"), "bad_velocities")
        self.assertEqual(label("RVs consistent with orbit; EB with P orb = 0.8 d"), "luminous")
        self.assertEqual(label("Ultramassive WD ( Yamaguchi et al., 2024a )"), "white_dwarf")
        self.assertEqual(label("RVs consistent with orbit"), "open")

    def test_verdict_needs_three_sigma_on_both_sides(self) -> None:
        self.assertEqual(verdict(0.69, 0.04, 0.65), "luminous")
        self.assertEqual(verdict(1.0, 0.02, 0.9), "dark")
        self.assertEqual(verdict(0.93, 0.033, 0.896), "undecided")
        self.assertEqual(verdict(1.2, 0.05, 0.9), "unphysical")
        self.assertEqual(verdict(0.5, 0.2, 0.9), "imprecise")
        self.assertEqual(verdict(1.0, float("nan"), 0.9), "imprecise")
        # A missing companion mass must never give a dark verdict.
        self.assertEqual(verdict(1.0, 0.02, float("nan")), "undecided")

    def test_a_pair_is_fainter_than_one_star_of_the_same_mass(self) -> None:
        single, pair = faintest_ms_eta(1.15, 1.37, 3.2)
        self.assertLess(single, pair)
        self.assertLess(pair, 1.0)

    def test_table_eta_recovers_the_injected_dilution(self) -> None:
        period, ecc, plx, a0, inc, eta = 49.0, 0.07, 2.1, 0.32, 120.0, 0.7
        k_phot = AU_PER_DAY_TO_KM_S * 2 * np.pi * a0 / plx * np.sin(np.radians(inc)) / (period * np.sqrt(1 - ecc**2))
        base = {"period": period, "eccentricity": ecc, "parallax": plx, "semi_amplitude_primary": k_phot / eta}
        axes = dict.fromkeys([f"{k}_thiele_innes" for k in "abfg"], np.nan)
        campbell_row = {**base, **axes, "solution_type": "AstroSpectroSB1", "semi_major_axis": a0, "inclination": inc}
        self.assertAlmostEqual(table_eta(pd.DataFrame([campbell_row])), eta, places=9)

        ti = dict(zip(axes, thiele_innes(a0, inc, 40.0, 70.0), strict=True))
        rows = [{**base, **ti, "solution_type": "Orbital"}, {**base, **axes, "solution_type": "SB1"}]
        self.assertAlmostEqual(table_eta(pd.DataFrame(rows)), eta, places=9)
        rows[1]["period"] = 2 * period
        self.assertTrue(np.isnan(table_eta(pd.DataFrame(rows))))


if __name__ == "__main__":
    unittest.main()
