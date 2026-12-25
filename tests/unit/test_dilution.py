"""Injection and recovery tests for the photocentre dilution fit."""

from __future__ import annotations

import unittest

import numpy as np
import pandas as pd

from starnoodle.solvers.astrometry import design, single_star_columns
from starnoodle.solvers.dilution import (
    _photocentre_k,
    _rv_basis,
    eta_from_flux,
    fit_dilution,
    flux_ratio_from_eta,
    ms_absolute_g,
)
from starnoodle.solvers.kepler import DAYS_PER_YEAR, thiele_innes
from starnoodle.solvers.radial_velocity import fit_joint_orbit, radial_velocity_model

TRUTH = {"per": 210.0, "ecc": 0.3, "tp": 40.0, "plx": 5.0, "a0": 0.9, "inc": 70.0, "om": 60.0, "node": 110.0}


def simulate(eta: float, seed: int, *, om_shift: float = 0.0, **changes: float) -> tuple[pd.DataFrame, pd.DataFrame]:
    p = {**TRUTH, **changes}
    rng = np.random.default_rng(seed)
    n = 70
    df = pd.DataFrame(
        {
            "t": np.sort(rng.uniform(-2.6, 2.6, n)),
            "theta": rng.uniform(0.0, 2.0 * np.pi, n),
            "f_al": rng.uniform(-0.7, 0.7, n),
            "transit_id": np.arange(n),
        }
    )
    ti = thiele_innes(p["a0"], p["inc"], p["om"], p["node"])
    mat = design(df, p["per"], p["ecc"], p["tp"], base=single_star_columns(df))
    df["w"] = mat @ np.array([0.1, -0.2, p["plx"], 3.0, -7.0, *ti]) + rng.normal(0.0, 0.03, n)
    df["err"] = 0.03
    tv = np.sort(rng.uniform(-2.6, 2.6, 30))
    c, s = _rv_basis(tv * DAYS_PER_YEAR, p["per"], p["ecc"], p["tp"])
    k = _photocentre_k(p["per"], p["ecc"], p["plx"], p["a0"], np.radians(p["inc"])) / eta
    om = np.radians(p["om"] + om_shift)
    rv = 12.0 + k * (np.cos(om) * c + np.sin(om) * s) + rng.normal(0.0, 0.3, 30)
    return df, pd.DataFrame({"t": tv, "rv": rv, "rv_err": 0.3, "transit_id": np.arange(30)})


START = [(TRUTH["per"] * 1.002, 0.25, TRUTH["tp"] + 3.0)]


class DilutionTests(unittest.TestCase):
    def test_velocity_convention_matches_the_existing_model(self) -> None:
        t = np.linspace(-900.0, 900.0, 50)
        args = (TRUTH["per"], TRUTH["ecc"], TRUTH["tp"])
        c, s = _rv_basis(t, *args)
        k = _photocentre_k(TRUTH["per"], TRUTH["ecc"], 5.0, 0.9, np.radians(70.0))
        om = np.radians(60.0)
        old = radial_velocity_model(t, *args, 5.0, 0.9, 70.0, 60.0, 0.0)
        np.testing.assert_allclose(k * (np.cos(om) * c + np.sin(om) * s), old, atol=1e-10)

    def test_pulls_are_calibrated_for_dark_and_luminous_companions(self) -> None:
        for eta in (1.0, 0.75):
            pulls = []
            for seed in range(30):
                r = fit_dilution(*simulate(eta, seed), START)
                pulls.append((r.eta - eta) / r.eta_error)
            self.assertLess(abs(np.mean(pulls)), 0.55)
            self.assertGreater(np.std(pulls), 0.7)
            self.assertLess(np.std(pulls), 1.35)

    def test_model_comparison_prefers_the_true_link(self) -> None:
        dark = [fit_dilution(*simulate(1.0, s), START).dbic_free_vs_tied for s in range(10)]
        self.assertLess(np.median(dark), 0.0)
        self.assertGreater(fit_dilution(*simulate(0.75, 1), START).dbic_free_vs_tied, 10.0)

    def test_split_link_flags_velocities_from_another_orbit(self) -> None:
        same = fit_dilution(*simulate(0.8, 2), START)
        self.assertLess(abs(same.delta_omega), 4.0 * same.delta_omega_error)
        other = fit_dilution(*simulate(0.8, 2, om_shift=40.0), START)
        self.assertGreater(abs(other.delta_omega), 8.0 * other.delta_omega_error)
        self.assertGreater(other.dbic_split_vs_free, 10.0)

    def test_tied_fit_corrupts_one_channel_of_a_luminous_binary(self) -> None:
        # Jitter hides the misfit in the velocities (seed 4) or in the astrometry (seed 3).
        # The second case fails the tuwe_orbit > 3 screen although the orbit is real.
        for seed, velocity_misfit in ((4, True), (3, False)):
            astro, rv = simulate(0.7, seed)
            tied, free = fit_joint_orbit(astro, rv), fit_dilution(astro, rv, START)
            self.assertLess(abs(free.semi_major_axis - 0.9), 4.0 * free.semi_major_axis_error)
            if velocity_misfit:
                self.assertGreater(tied.rv_rms_kms, 3.0 * free.rv_rms_kms)
            else:
                self.assertGreater(tied.semi_major_axis, 1.2 * 0.9)
                self.assertGreater(tied.tuwe_orbit, 3.0)

    def test_flux_relations(self) -> None:
        for q, s in ((0.5, 0.02), (0.9, 0.5), (1.4, 0.0)):
            self.assertAlmostEqual(flux_ratio_from_eta(q, eta_from_flux(q, s)), s)
        self.assertLess(flux_ratio_from_eta(0.5, 1.1), 0.0)
        self.assertAlmostEqual(ms_absolute_g(1.0), 4.635)
        self.assertTrue(np.isnan(ms_absolute_g(0.05)))
        grid = [ms_absolute_g(m) for m in np.linspace(0.17, 2.7, 200)]
        self.assertTrue(np.all(np.diff(grid) < 0.0))

    def test_rejects_too_few_velocities(self) -> None:
        astro, rv = simulate(1.0, 0)
        with self.assertRaises(ValueError):
            fit_dilution(astro, rv.head(7), START)


if __name__ == "__main__":
    unittest.main()
