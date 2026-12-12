"""Regression tests for equivalent orbital coordinates and RV-distinct node choices."""

import unittest
from dataclasses import asdict, replace
from unittest.mock import patch

import numpy as np
import pandas as pd

from starnoodle.solvers.astrometry import OrbitResult, fit_orbit
from starnoodle.solvers.kepler import DAYS_PER_YEAR, kepler_xy, thiele_innes
from starnoodle.solvers.posterior import (
    _joint_log_prior,
    _log_orbit_prior,
    _sokal_ess,
    _summarize_draws,
    sample_orbit_posterior,
)
from starnoodle.solvers.radial_velocity import JointOrbitResult, radial_velocity_model
from tests.integration.helpers import make_synthetic_dataset


class TestPosteriorSupport(unittest.TestCase):
    def test_node_ambiguity_depends_on_velocity_data(self) -> None:
        def summary(method: str) -> dict:
            return _summarize_draws(
                method=method,
                ess=10,
                acceptance_rate=1,
                param_draws={
                    "arg_periastron": np.array([40.0] * 20 + [220.0] * 80),
                    "pos_ascending_node": np.array([25.0] * 20 + [205.0] * 80),
                },
                weights=np.full(100, 0.01),
                ref_node=25,
                ref_omega=40,
            ).quantiles

        astro = summary("marginalized_goodman_weare_mcmc")
        joint = summary("goodman_weare_mcmc")
        self.assertEqual(astro["pos_ascending_node"]["p50"], 25.0)
        self.assertEqual(astro["arg_periastron"]["p50"], 40.0)
        self.assertEqual(joint["pos_ascending_node"]["p50"], 205.0)
        self.assertEqual(joint["arg_periastron"]["p50"], 220.0)
        self.assertGreater(joint["pos_ascending_node"]["p84"] - joint["pos_ascending_node"]["p16"], 90.0)

    def test_uniform_phase_density_and_support(self) -> None:
        # One interval of length P must have the same prior mass at every period.
        for period in (3.0, 94.0, 19999.0):
            center = 9.0
            lower = center - period / 2
            upper = center + period / 2
            self.assertAlmostEqual(period * np.exp(_log_orbit_prior(period, 0.35, lower, center, 20000)), 1.0)
            for tp in (lower - 0.1, upper, center + 3 * period):
                self.assertEqual(_log_orbit_prior(period, 0.35, tp, center, 20000), -np.inf)
        for period in (2.0, 20000.0, np.inf, np.nan):
            self.assertEqual(_log_orbit_prior(period, 0.35, 9.0, 9.0, 20000.0), -np.inf)

    def test_joint_angles_span_one_turn_with_isotropic_inclination(self) -> None:
        center = np.array([94.0, 0.35, 9.0, 0.0, 0.0, 2.0, 0.0, 0.0, 2.0, np.pi / 2, 0.0, 0.0, 0.0])
        reference = _joint_log_prior(center, center, 20000)
        self.assertTrue(np.isfinite(reference))
        p = center.copy()
        p[9] = np.pi / 6
        self.assertAlmostEqual(np.exp(_joint_log_prior(p, center, 20000) - reference), 0.5)
        for k in (10, 11):
            p = center.copy()
            p[k] = -np.pi
            self.assertEqual(_joint_log_prior(p, center, 20000), reference)
            for angle in (np.pi, 2 * np.pi, -2 * np.pi):
                p[k] = angle
                self.assertEqual(_joint_log_prior(p, center, 20000), -np.inf)

    def test_half_turn_preserves_positions_and_reverses_rv(self) -> None:
        t = np.arange(0.0, 397.0, 11.0)
        x, y = kepler_xy(t, 94.0, 0.35, 9.0)

        def model(omega: float, node: float) -> tuple[np.ndarray, np.ndarray]:
            a, b, f, g = thiele_innes(2.0, 65.0, omega, node)
            sky = np.column_stack((a * x + f * y, b * x + g * y))
            return sky, radial_velocity_model(t, 94.0, 0.35, 9.0, 2.0, 2.0, 65.0, omega, 0.0)

        sky, v = model(40.0, 25.0)
        other, v_other = model(220.0, 205.0)
        np.testing.assert_allclose(sky, other, atol=1e-13, rtol=0)
        np.testing.assert_allclose(v, -v_other, atol=1e-11, rtol=0)
        self.assertGreater(np.max(abs(v)), 1.0)

    def test_ess_requires_motion_in_every_sampled_coordinate(self) -> None:
        chain = np.random.default_rng(14).normal(size=(200, 32, 3))
        self.assertGreater(_sokal_ess(chain), 0.0)
        self.assertEqual(_sokal_ess(chain[:3]), 0.0)
        self.assertEqual(_sokal_ess(np.zeros_like(chain)), 0.0)
        # Walkers can stay at different initial values without taking a step.
        chain[:, :, 1] = chain[0, :, 1]
        self.assertEqual(_sokal_ess(chain), 0.0)
        chain[:, :, 1] = 5.0
        self.assertEqual(_sokal_ess(chain), 0.0)

    def test_rejected_fallback_keeps_importance_diagnostics(self) -> None:
        astro, fit = self._fixture()
        # Fewer than 200 proposals guarantee a fallback attempt. All fallback
        # periods here are outside support, so its diagnostics must be discarded.
        with patch(
            "starnoodle.solvers.posterior._goodman_weare_mcmc", return_value=(np.zeros((64, 3)), 500.0, 0.37)
        ) as sampler:
            summary = sample_orbit_posterior(astro, fit, n_samples=96)
        sampler.assert_called_once()
        self.assertEqual(summary.method, "marginalized_student_t_is")
        self.assertGreater(summary.ess, 0.0)
        self.assertLessEqual(summary.ess, summary.n_draws)
        self.assertEqual(summary.acceptance_rate, 1.0)

    def _fixture(self) -> tuple[pd.DataFrame, OrbitResult]:
        truth = {
            "period": 94.0,
            "eccentricity": 0.35,
            "t_periastron": 9.0,
            "semi_major_axis": 2.0,
            "inclination": 65.0,
            "arg_periastron": 40.0,
            "pos_ascending_node": 25.0,
            "parallax": 2.0,
            "pmra": 2.0,
            "pmdec": -3.0,
        }
        astro = make_synthetic_dataset(seed=14, true=truth, n_transits=50)
        fit = replace(fit_orbit(astro, min_period=85.0, max_period=105.0), **truth)
        return astro, fit

    def test_same_seed_for_equivalent_initial_coordinates(self) -> None:
        astro, fit = self._fixture()
        time = np.arange(0.0, 397.0, 11.0)
        rv = pd.DataFrame(
            {
                "t": time / DAYS_PER_YEAR,
                "rv": radial_velocity_model(time, 94.0, 0.35, 9.0, 2.0, 2.0, 65.0, 40.0, 0.0),
                "rv_err": 0.5,
            }
        )
        joint = JointOrbitResult(**asdict(fit), n_rv=len(rv))
        for result, data in ((fit, None), (joint, rv)):
            with self.subTest(joint=data is not None):
                opts = {"df_rv": data, "n_samples": 500, "n_steps": 15, "burn": 5, "max_period": 100.0}
                a = sample_orbit_posterior(astro, result, **opts)
                shifted = replace(result, t_periastron=291.0, arg_periastron=400.0, pos_ascending_node=385.0)
                b = sample_orbit_posterior(astro, shifted, **opts)
                self.assertEqual(a, b)
                self.assertLess(a.quantiles["period"]["p84"], 100.0)
                self.assertIn("local", a.assumptions["scope"])
                self.assertIn("fixed", a.assumptions["noise"])
                self.assertIn("unverified", a.assumptions["mask"])
        for limit in (94.0, np.inf, np.nan):
            with self.assertRaisesRegex(ValueError, "finite max_period"):
                sample_orbit_posterior(astro, fit, max_period=limit)
