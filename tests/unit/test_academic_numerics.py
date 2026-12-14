"""Regression checks for fitted samples, identifiability and reported evidence."""

import tempfile
import unittest
from functools import partial
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd
from scipy.optimize import least_squares

from starnoodle import benchmark
from starnoodle.solvers.astrometry import (
    _profile_neg2ll,
    _restore_observations,
    design,
    fit_orbit,
    fit_orbit_with_acceleration,
    linear_fit,
    transit_normal_points,
)
from starnoodle.solvers.loto import loto_stability
from starnoodle.solvers.posterior import _goodman_weare_mcmc, _sokal_ess
from starnoodle.solvers.radial_velocity import fit_joint_orbit, fit_rv_orbit, radial_velocity_model
from starnoodle.solvers.sb1_seeded import fit_astrometry_for_sb1
from tests.unit.test_validation import sample


class NumericalEvidence(unittest.TestCase):
    def test_single_scan_direction_cannot_measure_both_sky_components(self) -> None:
        df = sample(False).assign(theta=0.0)
        with self.assertRaisesRegex(ValueError, "rank deficient"):
            fit_orbit(df, min_period=50, max_period=60, top_k=2)
        with self.assertRaisesRegex(ValueError, "rank deficient"):
            fit_astrometry_for_sb1(df, 57.0, 0.25, 8.0)

    def test_profile_includes_constant_residual_power(self) -> None:
        # This design has no intercept. A constant residual has zero scatter.
        matrix = np.tile([1.0, -1.0], 5)[:, None]
        nll = _profile_neg2ll(matrix, np.full(10, 4.0), np.ones(10))
        self.assertAlmostEqual(nll, 10 * (np.log(16) + 1), places=6)

    def test_disconnected_walkers_do_not_gain_ess_from_fixed_lag_limit(self) -> None:
        rng = np.random.default_rng(102)
        chain = rng.normal(size=(400, 32, 2))
        self.assertGreater(_sokal_ess(chain), 1000)
        chain[:, :16, 1] += 100
        self.assertEqual(_sokal_ess(chain), 0)

    def test_deletion_replays_transit_mask_and_rms_uses_uncentered_residual(self) -> None:
        df = sample(False)
        df.loc[9, "w"] += 1.9
        res = fit_orbit(df, min_period=50, max_period=60, top_k=2)
        self.assertLess(res.n_transits, len(df))
        assert res.astrometry_mask is not None
        dt = transit_normal_points(_restore_observations(df, res.astrometry_mask, rv=False), None)
        matrix = design(dt, res.period, res.eccentricity, res.t_periastron)
        coef, _ = linear_fit(matrix, dt.w.values, dt.err.values, res.jitter)
        residual = dt.w.values - matrix @ coef
        self.assertAlmostEqual(res.rms_mas, np.sqrt(np.mean(residual**2)), places=10)
        self.assertNotAlmostEqual(res.rms_mas, np.std(residual), places=10)
        check = loto_stability(df.iloc[::-1], res, transit_clip_sigma=None, top_k_folds=1)
        self.assertEqual(check["n_transits"], res.n_transits)
        with self.assertRaisesRegex(ValueError, "differ"):
            loto_stability(df.assign(w=df.w + 1), res)
        with self.assertRaises(ValueError):
            loto_stability(df, res, top_k_folds=0)

    def test_joint_deletion_cannot_reintroduce_a_rejected_velocity(self) -> None:
        df = sample(False)
        ref = fit_orbit(df, min_period=50, max_period=60, top_k=2)
        days = np.linspace(-135, 148, 24)
        velocity = radial_velocity_model(
            days,
            ref.period,
            ref.eccentricity,
            ref.t_periastron,
            ref.parallax,
            ref.semi_major_axis,
            ref.inclination,
            ref.arg_periastron,
            5.0,
        )
        velocity[8] += 15
        rv = pd.DataFrame({"t": days / 365.25, "rv": velocity, "rv_err": 0.5})
        res = fit_joint_orbit(df, rv, min_period=50, max_period=60, top_k=2)
        self.assertLess(res.n_rv, len(rv))
        check = loto_stability(df, res, df_rv=rv.iloc[::-1], top_k_folds=1)
        self.assertEqual(check["n_rv"], res.n_rv)
        with self.assertRaisesRegex(ValueError, "velocities"):
            loto_stability(df, res)
        with self.assertRaisesRegex(ValueError, "differ"):
            loto_stability(df, res, df_rv=rv.assign(rv=velocity + 1))

    def test_benchmark_uses_observed_alias_and_no_invented_catalog_evidence(self) -> None:
        df = sample(False)
        result = fit_orbit(df, min_period=50, max_period=60, top_k=2)
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(benchmark, "load_epoch_astrometry", return_value=df),
            patch.object(benchmark, "fit_orbit", return_value=result),
            patch.object(benchmark, "verify_discovery", wraps=benchmark.verify_discovery) as verify,
            patch.object(benchmark, "fetch_published_orbit", side_effect=OSError("secret")),
        ):
            sid = benchmark.BENCHMARKS["gaia4"].source_id
            Path(tmp, f"{sid}.epoch_astrometry.csv").touch()
            (row,) = benchmark.run_benchmark_validation(raw_dir=tmp)
        verify.assert_called_once()
        v_args, v_kwargs = verify.call_args
        self.assertEqual(v_args, (df, result))
        self.assertEqual(v_kwargs["alias_dbic"], result.alias_dbic)
        self.assertIs(v_kwargs["include_extended_pillars"], True)
        self.assertIsNotNone(v_kwargs["loto_max_sigma"])
        self.assertIsNotNone(v_kwargs["ess"])
        self.assertIsInstance(v_kwargs["posterior"], dict)
        self.assertNotIn("neighbor_data", v_kwargs)
        self.assertNotIn("nss_data", v_kwargs)
        self.assertGreater(row["verification_n_unavailable"], 0)
        self.assertEqual(row["comparison_status"], "ERROR")
        self.assertIsNone(row["max_pull_sigma"])
        self.assertNotIn("secret", str(row))

    def test_calibration_preserves_fractional_periods_and_missing_evidence(self) -> None:
        df = pd.concat([sample(False)] * 3, ignore_index=True)
        df.loc[:71, "w"] += 8
        checks = [
            {"verification_status": "WARN", "verification_coverage": "INCOMPLETE", "verification_n_fail": 0},
            {"verification_status": "PASS", "verification_coverage": "COMPLETE", "verification_n_fail": 0},
            {"verification_status": "FAIL", "verification_coverage": "COMPLETE", "verification_n_fail": 1},
        ]
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(benchmark, "load_epoch_astrometry", return_value=df),
            patch.object(benchmark, "run_benchmark_validation", return_value=checks),
            patch.object(benchmark, "run_adversarial_stress_test", return_value={}),
            patch.object(
                benchmark, "_run_injection_trial", side_effect=lambda job: {**job, "recovered": job["period"] > 8.1}
            ),
        ):
            Path(tmp, "1457486023639239296.epoch_astrometry.csv").touch()
            out = benchmark.run_calibration(
                raw_dir=tmp,
                n_null_per_class=0,
                n_inj_seeds=1,
                workers=1,
                periods=(8.044, 8.5),
                eccs=(0.2,),
                snrs=(3.0,),
            )
        self.assertEqual(out["sigma_al_mas"], round(0.03 / np.sqrt(3), 4))
        self.assertEqual(out["completeness"]["by_period_d"], {"8.044": 0.0, "8.5": 1.0})
        self.assertEqual(out["adversarial"]["n_real_benchmarks_without_failures"], 2)
        self.assertEqual(out["adversarial"]["n_real_benchmarks_passed"], 1)
        with self.assertRaises(ValueError):
            benchmark.run_calibration(periods=(8.5, 8.5))

    def test_exhausted_starts_cannot_produce_an_orbit(self) -> None:
        exhausted = partial(least_squares, max_nfev=1)
        with patch("starnoodle.solvers.astrometry.least_squares", side_effect=exhausted):
            for fit, accel in [(fit_orbit, False), (fit_orbit_with_acceleration, True)]:
                with self.subTest(fit=fit.__name__), self.assertRaisesRegex(RuntimeError, "start converged"):
                    fit(sample(accel), min_period=50, max_period=60, top_k=2)
        days = np.linspace(-135, 148, 24)
        velocity = radial_velocity_model(days, 57.0, 0.25, 8.0, 6.0, 1.9, 55.0, 31.0, 5.0)
        rv = pd.DataFrame({"t": days / 365.25, "rv": velocity, "rv_err": 0.5})
        with patch("starnoodle.solvers.radial_velocity.least_squares", side_effect=exhausted):
            with self.assertRaisesRegex(RuntimeError, "radial velocity orbit start converged"):
                fit_rv_orbit(rv, min_period=50, max_period=60, top_k=2)
            with self.assertRaisesRegex(RuntimeError, "joint orbit start converged"):
                fit_joint_orbit(sample(False), rv, min_period=50, max_period=60, top_k=2)

    def test_converged_alternative_preserves_partial_search_status(self) -> None:
        calls = 0

        def first_failed(*args, **kwargs):
            nonlocal calls
            calls += 1
            result = least_squares(*args, **kwargs)
            if calls == 1:
                # Even a better apparent minimum must be excluded if it failed.
                result.success = False
                result.cost = 0.0
            return result

        with patch("starnoodle.solvers.astrometry.least_squares", side_effect=first_failed):
            result = fit_orbit(sample(False), min_period=50, max_period=60, top_k=2)
        self.assertEqual(result.n_starts, 2)
        self.assertEqual(result.n_failed_starts, 1)
        self.assertIs(result.alias_search_complete, False)
        self.assertTrue(np.isinf(result.alias_dbic))

    def test_failed_clipped_refit_cannot_inherit_initial_convergence(self) -> None:
        df = sample(False)
        df.loc[9, "w"] += 1.9

        def refit(*args, **kwargs):
            result = least_squares(*args, **kwargs)
            if len(result.fun) < len(df):
                result.success = False
            return result

        with (
            patch("starnoodle.solvers.astrometry.least_squares", side_effect=refit),
            self.assertRaisesRegex(RuntimeError, "clipped astrometric refit did not converge"),
        ):
            fit_orbit(df, min_period=50, max_period=60, top_k=2)

    def test_sampler_rejects_affine_subspace_and_invalid_start(self) -> None:
        init = np.arange(24, dtype=float).reshape(8, 3)
        rng = np.random.default_rng(10)
        with self.assertRaisesRegex(ValueError, "span parameter space"):
            _goodman_weare_mcmc(lambda x: -x @ x, init, n_steps=12, burn=2, rng=rng)
        with self.assertRaisesRegex(ValueError, "outside posterior support"):
            _goodman_weare_mcmc(lambda x: -np.inf, rng.normal(size=(8, 3)), n_steps=12, burn=2, rng=rng)
