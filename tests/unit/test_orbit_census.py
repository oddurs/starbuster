"""Tests for the census of companion light in Gaia DR4 orbits."""

import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd

from scripts import census_fetch
from scripts.orbit_census import (
    G_SUN,
    PARALLAX_OFFSET,
    blend_fits,
    classify,
    classify_heavy,
    companion_eta,
    companion_masses,
    inner_eclipses,
    measure,
    projected_axis,
)
from starnoodle.solvers.dilution import ms_absolute_g
from starnoodle.solvers.kepler import AU_PER_DAY_TO_KM_S, thiele_innes

NO_SPLIT = np.zeros(1)
SPLITS = np.linspace(0.0, 0.5, 11)


def orbit(m1=1.0, m2=1.4, period=200.0, e=0.3, inclination=70.0, parallax=5.0, eta=1.0, k_factor=1.0):
    """One catalogue row for a binary whose photocentre axis is eta times the host axis."""
    axis = ((m1 + m2) * (period / 365.25) ** 2) ** (1 / 3) * m2 / (m1 + m2)
    k = AU_PER_DAY_TO_KM_S * 2 * np.pi * axis * np.sin(np.radians(inclination)) / (period * np.sqrt(1 - e**2))
    row = {
        "source_id": "1",
        "parallax": parallax - PARALLAX_OFFSET,
        "parallax_error": 0.01,
        "semi_major_axis": eta * axis * parallax,
        "semi_major_axis_error": 0.01,
        "inclination": inclination,
        "inclination_error": 0.5,
        "v_period": period,
        "v_eccentricity": e,
        "v_eccentricity_error": 0.01,
        "v_semi_amplitude_primary": k * k_factor,
        "v_semi_amplitude_primary_error": 0.1,
        "m1": m1,
    }
    return pd.DataFrame([row | {f"{x}_thiele_innes{s}": np.nan for x in "abfg" for s in ("", "_error")}])


class MeasureTest(unittest.TestCase):
    def test_recovers_injected_light_and_mass(self) -> None:
        for eta in (1.0, 0.6):
            result = measure(orbit(eta=eta)).iloc[0]
            self.assertAlmostEqual(result["eta"], eta, places=3)
            self.assertAlmostEqual(result["m2_dynamic"], 1.4, places=2)

    def test_thiele_innes_columns_give_the_same_axis(self) -> None:
        table = orbit()
        elements = thiele_innes(float(table["semi_major_axis"].iloc[0]), 70.0, 40.0, 110.0)
        other = table.copy()
        for key, value in zip("abfg", elements, strict=True):
            other[f"{key}_thiele_innes"], other[f"{key}_thiele_innes_error"] = value, 0.01
        other[["semi_major_axis", "inclination"]] = np.nan
        np.testing.assert_allclose(projected_axis(other)[0], projected_axis(table)[0], rtol=1e-6)

    def test_companion_mass_solves_the_mass_function(self) -> None:
        m1, m2 = np.array([0.5, 1.0, 3.0, 1.0]), np.array([0.1, 1.4, 20.0, 1e-3])
        np.testing.assert_allclose(companion_masses(m2**3 / (m1 + m2) ** 2, m1), m2, rtol=1e-6)

    def test_mass_function_constant(self) -> None:
        # Kepler's third law for 1 Msun, 1 AU and 365.25 days.
        k = 2 * np.pi * AU_PER_DAY_TO_KM_S / 365.25
        self.assertAlmostEqual(G_SUN * 365.25 * k**3, 1.0, places=3)


class ClassTest(unittest.TestCase):
    def test_classes(self) -> None:
        eta = pd.Series([1.0, 0.7, 1.0, 1.2])
        result = classify(eta, pd.Series([0.03] * 4), pd.Series([0.5, 0.5, 0.95, 0.5]))
        self.assertEqual(result.tolist(), ["dark", "luminous", "undecided", "unphysical"])

    def test_unknown_light_is_never_dark(self) -> None:
        self.assertEqual(classify(pd.Series([1.0]), pd.Series([0.01]), pd.Series([np.nan]))[0], "undecided")

    def test_equal_pair_is_fainter_than_one_star(self) -> None:
        m1, m2, g = np.array([1.0]), np.array([1.4]), np.array([ms_absolute_g(1.0)])
        self.assertGreater(companion_eta(m1, m2, g, SPLITS)[0], companion_eta(m1, m2, g, NO_SPLIT)[0] + 0.5)


class BlendTest(unittest.TestCase):
    m1, g = np.array([1.0]), np.array([ms_absolute_g(1.0)])

    def test_dark_companion_heavier_than_host_cannot_be_a_blend(self) -> None:
        self.assertFalse(blend_fits(measure(orbit(m1=1.0, m2=1.4)), self.m1, self.g, SPLITS)[0])

    def test_blended_pair_looks_dark_but_is_flagged(self) -> None:
        m2 = np.array([1.5])
        eta = companion_eta(self.m1, m2, self.g, np.array([0.5]))[0]
        self.assertTrue(0.0 < eta < 0.95)
        table = measure(orbit(m2=1.5, eta=eta, k_factor=eta))
        self.assertAlmostEqual(table["eta"].iloc[0], 1.0, places=2)
        self.assertTrue(blend_fits(table, self.m1, self.g, SPLITS)[0])
        self.assertFalse(blend_fits(table, self.m1, self.g, NO_SPLIT)[0])


class HeavyClassTest(unittest.TestCase):
    def heavy(self, m2: float, **kwargs: float) -> pd.Series:
        distance_modulus = -5 * np.log10(5.0 / 100)
        stars = measure(orbit(m2=m2, **kwargs)).assign(
            phot_g_mean_mag=ms_absolute_g(1.0) + distance_modulus, ag_gspphot=0.0, mass_flame=1.05
        )
        return classify_heavy(stars).iloc[0]

    def test_hidden_pair_and_secure_dark(self) -> None:
        self.assertTrue(self.heavy(1.4, eta=0.7)["hidden_pair"])
        self.assertFalse(self.heavy(1.4, eta=0.7)["dark_secure"])
        self.assertTrue(self.heavy(1.4)["dark_secure"])

    def test_companion_above_the_mass_table_is_not_a_hidden_pair(self) -> None:
        result = self.heavy(4.0, eta=0.7)
        self.assertEqual(result["class"], "luminous")
        self.assertFalse(result["hidden_pair"])

    def test_eclipse_at_the_orbital_period_is_not_an_inner_pair(self) -> None:
        table = pd.DataFrame({"source_id": ["1", "2", "3"], "v_period": [100.0, 100.0, 100.0]})
        eclipses = pd.DataFrame({"source_id": ["1", "2"], "frequency": [2.0, 0.01]})
        self.assertEqual(inner_eclipses(table, eclipses).fillna(-1).tolist(), [0.5, -1.0, -1.0])


class FetchTest(unittest.TestCase):
    def rows(self, *rows: tuple[int, str, float, float]) -> pd.DataFrame:
        table = pd.DataFrame(rows, columns=["source_id", "solution_type", "period", "significance"])
        return table.reindex(columns=list(dict.fromkeys([*table.columns, *census_fetch._COLUMNS])))

    def test_pairs_by_period_and_prefers_the_combined_solution(self) -> None:
        pairs = census_fetch.pair_orbits(
            self.rows(
                (1, "Orbital", 100.0, 50.0),
                (1, "SB1", 101.0, 9.0),
                (2, "Orbital", 100.0, 50.0),
                (2, "SB1", 50.0, 9.0),
                (3, "Orbital", 100.0, 50.0),
                (3, "AstroSpectroSB1", 100.0, 20.0),
                (4, "SB1", 10.0, 9.0),
            )
        )
        self.assertEqual(pairs["source_id"].tolist(), [1, 3])
        self.assertEqual(pairs["solution_type"].tolist(), ["Orbital", "AstroSpectroSB1"])
        self.assertEqual(pairs["v_period"].tolist(), [101.0, 100.0])

    def test_photometry_fails_when_a_star_is_missing(self) -> None:
        with patch.object(census_fetch, "tap_query", return_value=pd.DataFrame({"source_id": [1]})):
            self.assertEqual(len(census_fetch.photometry(["1"])), 1)
            with self.assertRaisesRegex(ValueError, "1 stars"):
                census_fetch.photometry(["1", "2"])


if __name__ == "__main__":
    unittest.main()
