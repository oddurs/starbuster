"""Regression and invariant tests for Wave 3 solver, transport, CLI, plot, and CI hardening."""

from __future__ import annotations

import contextlib
import io
import json
import math
import os
import re
import tempfile
import unittest
import xml.etree.ElementTree as ET
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError
from urllib.request import Request

import numpy as np
import pandas as pd

from starnoodle import (
    DiscoveryCatalog,
    OrbitResult,
    RVOrbitResult,
    catalog,
    cli,
    literature,
    plots,
    prior_catalogs,
    rv_calibration,
    scholarly,
    verify,
)
from starnoodle.solvers import astrometry, eclipse, kepler, loto, posterior, radial_velocity, sb1_seeded
from starnoodle.sources import datalink, gaia_tap, http, multiwavelength, simbad, verify_catalogs

REPO_ROOT = Path(__file__).resolve().parents[2]


def _synth_astro_df(
    *,
    n_transits: int = 42,
    period: float = 140.0,
    ecc: float = 0.25,
    t_peri: float = 35.0,
    a0: float = 1.4,
    inc: float = 62.0,
    omega: float = 48.0,
    node: float = 115.0,
    parallax: float = 4.5,
    accel: tuple[float, float] | None = None,
    noise_mas: float = 0.02,
    seed: int = 11,
) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    t = np.linspace(-2.4, 2.4, n_transits)
    theta = rng.uniform(0.0, 2.0 * np.pi, size=n_transits)
    f_al = np.sin(2.0 * np.pi * t + theta * 0.3)
    err = np.full(n_transits, 0.05, dtype=float)
    base_df = pd.DataFrame(
        {
            "t": t,
            "theta": theta,
            "f_al": f_al,
            "w": np.zeros(n_transits),
            "err": err,
            "transit_id": np.arange(1, n_transits + 1, dtype=np.int64),
        }
    )
    if accel is not None:
        base = astrometry.acceleration_columns(base_df)
        lin_base = np.array([0.1, -0.2, parallax, 3.0, -2.5, accel[0], accel[1]], dtype=float)
    else:
        base = astrometry.single_star_columns(base_df)
        lin_base = np.array([0.1, -0.2, parallax, 3.0, -2.5], dtype=float)
    mat = astrometry.design(base_df, period, ecc, t_peri, base=base)
    ti = kepler.thiele_innes(a0, inc, omega, node)
    coef = np.concatenate([lin_base, np.asarray(ti, dtype=float)])
    w = mat @ coef + (rng.normal(0.0, noise_mas, size=n_transits) if noise_mas > 0.0 else 0.0)
    base_df["w"] = w
    return base_df


def _synth_rv_df(
    *,
    n_rv: int = 24,
    period: float = 140.0,
    ecc: float = 0.25,
    t_peri: float = 35.0,
    parallax: float = 4.5,
    a0: float = 1.4,
    inc: float = 62.0,
    omega: float = 48.0,
    gamma: float = -12.5,
    noise_kms: float = 0.15,
    seed: int = 19,
) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    t = np.linspace(-2.2, 2.2, n_rv)
    t_days = t * kepler.DAYS_PER_YEAR
    v_true = radial_velocity.radial_velocity_model(t_days, period, ecc, t_peri, parallax, a0, inc, omega, gamma)
    rv_err = np.full(n_rv, 0.25, dtype=float)
    rv = v_true + (rng.normal(0.0, noise_kms, size=n_rv) if noise_kms > 0.0 else 0.0)
    return pd.DataFrame({"t": t, "rv": rv, "rv_err": rv_err, "transit_id": np.arange(100, 100 + n_rv, dtype=np.int64)})


class TestSolverBugFixesAndInvariants(unittest.TestCase):
    def test_kepler_invariants_empty_input_and_campbell_jacobian(self) -> None:
        # Empty t_days must not raise on np.max(np.abs(step)).
        empty = np.array([], dtype=float)
        self.assertEqual(kepler.eccentric_anomaly(empty, 100.0, 0.4, 0.0).size, 0)
        ex, ey = kepler.kepler_xy(empty, 100.0, 0.4, 0.0)
        self.assertEqual((ex.size, ey.size), (0, 0))

        # Kepler equation residual E - e*sin(E) == M across eccentricities up to 0.995.
        t_days = np.linspace(-500.0, 700.0, 61)
        for ecc in (0.0, 0.3, 0.7, 0.98, 0.995):
            e_anom = kepler.eccentric_anomaly(t_days, 123.4, ecc, 17.5)
            mean = (2.0 * np.pi * (t_days - 17.5) / 123.4 + np.pi) % (2.0 * np.pi) - np.pi
            self.assertLess(float(np.max(np.abs(e_anom - ecc * np.sin(e_anom) - mean))), 1e-12)

        # Analytic derivatives match centered finite differences.
        p0, e0, tp0 = 185.0, 0.55, 22.0
        x, y, (dx_dp, dy_dp), (dx_de, dy_de), (dx_dt, dy_dt) = kepler.kepler_xy_derivs(t_days, p0, e0, tp0)
        x_chk, y_chk = kepler.kepler_xy(t_days, p0, e0, tp0)
        np.testing.assert_allclose(x, x_chk, atol=1e-15)
        np.testing.assert_allclose(y, y_chk, atol=1e-15)
        for deriv_x, deriv_y, h, bump in (
            (dx_dp, dy_dp, 1e-5, (1.0, 0.0, 0.0)),
            (dx_de, dy_de, 1e-6, (0.0, 1.0, 0.0)),
            (dx_dt, dy_dt, 1e-5, (0.0, 0.0, 1.0)),
        ):
            xp, yp = kepler.kepler_xy(t_days, p0 + h * bump[0], e0 + h * bump[1], tp0 + h * bump[2])
            xm, ym = kepler.kepler_xy(t_days, p0 - h * bump[0], e0 - h * bump[1], tp0 - h * bump[2])
            np.testing.assert_allclose(deriv_x, (xp - xm) / (2.0 * h), rtol=1e-6, atol=1e-7)
            np.testing.assert_allclose(deriv_y, (yp - ym) / (2.0 * h), rtol=1e-6, atol=1e-7)

        # Campbell <-> Thiele-Innes round trip and Jacobian verification.
        a0_t, inc_t, w_t, o_t = 2.35, 58.0, 132.0, 41.0
        ti = kepler.thiele_innes(a0_t, inc_t, w_t, o_t)
        a0_r, inc_r, w_r, o_r = kepler.campbell(*ti)
        self.assertAlmostEqual(a0_r, a0_t, places=10)
        self.assertAlmostEqual(inc_r, inc_t, places=10)
        self.assertAlmostEqual(w_r, w_t, places=10)
        self.assertAlmostEqual(o_r, o_t, places=10)

        vals, jac = kepler._campbell_jacobian(*ti)
        np.testing.assert_allclose(vals, [a0_r, inc_r, w_r, o_r], atol=1e-12)
        eps = 1e-6
        abfg = np.asarray(ti, dtype=float)
        for k in range(4):
            step = np.zeros(4)
            step[k] = eps
            plus = np.asarray(kepler.campbell(*(abfg + step)))
            minus = np.asarray(kepler.campbell(*(abfg - step)))
            fd = (plus - minus) / (2.0 * eps)
            np.testing.assert_allclose(jac[:, k], fd, rtol=1e-5, atol=1e-5)

    def test_ieee754_modulo_wrap_in_astrometry_and_rv_grid_search(self) -> None:
        # Force (-eps) % 1.0 == 1.0 so idx == n_bins unless wrapped safely.
        df_astro = _synth_astro_df(n_transits=30, noise_mas=0.02, seed=3)
        period_target = 100.0
        phase_target = 0.0  # Exact element in np.linspace(0, 1, 32, endpoint=False).
        df_astro = df_astro.copy()
        df_astro.loc[0, "t"] = -1e-17
        self.assertEqual(((df_astro["t"].iloc[0] * kepler.DAYS_PER_YEAR / period_target - phase_target) % 1.0), 1.0)

        with mock.patch.object(astrometry, "_period_grid", return_value=np.array([period_target])):
            starts_astro = astrometry.grid_search(df_astro, max_period=200.0, min_period=50.0, top_k=1)
        self.assertEqual(len(starts_astro), 1)
        self.assertTrue(all(np.isfinite(starts_astro[0])))

        # Same IEEE-754 edge in rv_grid_search.
        t_rv = np.linspace(-500.0, 500.0, 20)
        t_rv[0] = -1e-15
        self.assertEqual(((t_rv[0] / period_target - phase_target) % 1.0), 1.0)
        v_obs = 10.0 * np.sin(2.0 * np.pi * t_rv / period_target)
        v_err = np.full_like(v_obs, 0.5)
        with mock.patch.object(radial_velocity, "_period_grid", return_value=np.array([period_target])):
            starts_rv = radial_velocity.rv_grid_search(t_rv, v_obs, v_err, min_period=50.0, max_period=200.0, top_k=1)
        self.assertEqual(len(starts_rv), 1)
        self.assertTrue(all(np.isfinite(starts_rv[0])))

    def test_grid_search_scaled_ridge_and_linalgerror_fallback(self) -> None:
        df_astro = _synth_astro_df(n_transits=28, noise_mas=0.01, seed=4)
        df_astro["err"] = 1e-5  # Forces huge normal matrix diagonals (> 1e10).
        starts = astrometry.grid_search(df_astro, max_period=250.0, min_period=60.0, top_k=2)
        self.assertGreaterEqual(len(starts), 1)

        orig_solve = np.linalg.solve
        calls = {"n": 0}

        def flaky_solve(a, b):
            calls["n"] += 1
            if calls["n"] == 1:
                raise np.linalg.LinAlgError("simulated singular batch")
            return orig_solve(a, b)

        with (
            mock.patch.object(astrometry, "_period_grid", return_value=np.array([140.0])),
            mock.patch("numpy.linalg.solve", side_effect=flaky_solve),
        ):
            recovered = astrometry.grid_search(df_astro, max_period=250.0, min_period=60.0, top_k=1)
        self.assertEqual(len(recovered), 1)

    def test_make_varpro_analytic_jacobian_and_cache_reuse(self) -> None:
        df = _synth_astro_df(n_transits=36, noise_mas=0.03, seed=7)
        base = astrometry.single_star_columns(df)
        sin_th, cos_th = np.sin(df.theta.values), np.cos(df.theta.values)
        t_days = df.t.values * kepler.DAYS_PER_YEAR
        res_fn, jac_fn = astrometry.make_varpro(base, sin_th, cos_th, t_days, df.w.values, df.err.values, 0.02)

        p = np.array([142.0, 0.31, 31.0], dtype=float)
        # Cold Jacobian matches cached Jacobian bit-for-bit.
        res_cold, jac_cold = astrometry.make_varpro(base, sin_th, cos_th, t_days, df.w.values, df.err.values, 0.02)
        j_cold = jac_cold(p)

        with mock.patch.object(astrometry, "eccentric_anomaly", wraps=astrometry.eccentric_anomaly) as spy_ea:
            r_val = res_fn(p)
            j_cached = jac_fn(p)
            self.assertEqual(spy_ea.call_count, 1)
        np.testing.assert_array_equal(j_cached, j_cold)
        np.testing.assert_array_equal(r_val, res_cold(p))

        # Verify analytic Jacobian against centered finite differences.
        jac_fd = np.empty_like(j_cached)
        for k, h in enumerate((1e-5, 1e-6, 1e-5)):
            step = np.zeros(3)
            step[k] = h
            jac_fd[:, k] = (res_fn(p + step) - res_fn(p - step)) / (2.0 * h)
        np.testing.assert_allclose(j_cached, jac_fd, rtol=1e-5, atol=1e-6)

    def test_negative_fitted_parallax_sets_nan_mass_function_without_crashing(self) -> None:
        df_12 = _synth_astro_df(n_transits=44, parallax=-2.5, noise_mas=0.01, seed=12)
        res12 = astrometry.fit_orbit(df_12, min_period=80.0, max_period=240.0, top_k=3)
        self.assertLess(res12.parallax, 0.0)
        self.assertTrue(math.isnan(res12.mass_function))
        self.assertTrue(math.isnan(res12.mass_function_error))

        df_14 = _synth_astro_df(n_transits=48, parallax=-2.0, accel=(0.6, -0.4), noise_mas=0.01, seed=14)
        res14 = astrometry.fit_orbit_with_acceleration(df_14, orbit12=res12, min_period=80.0, max_period=240.0, top_k=3)
        self.assertLess(res14.parallax, 0.0)
        self.assertTrue(math.isnan(res14.mass_function))
        self.assertTrue(math.isnan(res14.mass_function_error))

        res_sb1 = sb1_seeded.fit_astrometry_for_sb1(df_12, 140.0, 0.25, 35.0, sb1_k1=15.0, m1=1.0)
        self.assertLess(res_sb1.parallax, 0.0)
        self.assertTrue(math.isnan(res_sb1.mass_function))
        self.assertTrue(math.isnan(res_sb1.mass_function_error))
        self.assertIsNone(res_sb1.companion_mass_msun)
        self.assertIsNone(res_sb1.companion_mass_error)

    def test_rv_validation_boundary_fd_and_joint_max_iter_jacobian(self) -> None:
        df_rv = _synth_rv_df(n_rv=20, seed=21)
        for bad_col, bad_val in (("t", float("nan")), ("rv", float("inf")), ("rv_err", 0.0), ("rv_err", -0.1)):
            bad = df_rv.copy()
            bad.loc[0, bad_col] = bad_val
            with self.assertRaises(ValueError):
                radial_velocity.fit_rv_orbit(bad, min_period=50.0, max_period=250.0)

        # Circular orbit (e=0) exercises one-sided FD without stepping to negative eccentricity.
        df_circ = _synth_rv_df(n_rv=24, period=90.0, ecc=0.0, noise_kms=0.05, seed=22)
        rv_circ = radial_velocity.fit_rv_orbit(df_circ, min_period=40.0, max_period=180.0, top_k=3)
        self.assertTrue(np.isfinite(rv_circ.eccentricity_error))
        self.assertTrue(np.isfinite(rv_circ.period_error))

        # Joint fit max-iter exit in _refine_joint must re-evaluate Jacobian at final jitter.
        df_a = _synth_astro_df(n_transits=36, period=140.0, ecc=0.2, noise_mas=0.02, seed=23)
        df_v = _synth_rv_df(n_rv=20, period=140.0, ecc=0.2, noise_kms=0.15, seed=24)
        jitter_seq = iter([0.05, 0.10, 0.20, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.90, 1.0, 1.1])
        orig_solve_jitter = astrometry.solve_jitter

        def escalating_jitter(resid_raw, err, dof):
            val = next(jitter_seq, None)
            return float(val) if val is not None else orig_solve_jitter(resid_raw, err, dof)

        with mock.patch.object(radial_velocity, "solve_jitter", side_effect=escalating_jitter):
            joint = radial_velocity.fit_joint_orbit(
                df_a,
                df_v,
                min_period=80.0,
                max_period=240.0,
                top_k=2,
                rv_top_k=1,
                transit_clip_sigma=None,
                rv_clip_sigma=None,
            )
        self.assertGreater(joint.jitter, 0.0)
        self.assertTrue(np.isfinite(joint.period_error) and joint.period_error > 0.0)

    def test_posterior_batched_is_joint_cholesky_retry_and_loto_clipping(self) -> None:
        df_a = _synth_astro_df(n_transits=36, period=140.0, ecc=0.25, noise_mas=0.02, seed=31)
        df_v = _synth_rv_df(n_rv=18, period=140.0, ecc=0.25, noise_kms=0.15, seed=32)
        res12 = astrometry.fit_orbit(df_a, min_period=80.0, max_period=240.0, top_k=2)
        post12 = posterior.sample_orbit_posterior(df_a, res12, n_samples=400, seed=42)
        self.assertEqual(post12.method, "marginalized_student_t_is")
        self.assertGreater(post12.ess, 50.0)
        self.assertAlmostEqual(post12.quantiles["period"]["p50"], res12.period, delta=2.0)

        joint = radial_velocity.fit_joint_orbit(df_a, df_v, min_period=80.0, max_period=240.0, top_k=2, rv_top_k=1)

        # Escalating Cholesky jitter retry when first Cholesky attempt fails.
        orig_chol = np.linalg.cholesky
        seen = {"n": 0}

        def fail_once_chol(a):
            seen["n"] += 1
            if seen["n"] == 1:
                raise np.linalg.LinAlgError("simulated non-PD")
            return orig_chol(a)

        near_edge = replace(joint, eccentricity=0.0)
        with mock.patch("numpy.linalg.cholesky", side_effect=fail_once_chol):
            post_j = posterior.sample_orbit_posterior(
                df_a, near_edge, df_rv=df_v, n_walkers=28, n_steps=30, burn=10, seed=5
            )
        self.assertIn(post_j.method, ("marginalized_joint_student_t_is", "marginalized_joint_demc"))
        self.assertGreaterEqual(seen["n"], 2)

        # LOTO clips out-of-bounds p0_13 coordinates cleanly instead of raising ValueError.
        oob_joint = replace(joint, inclination=180.05)
        loto_out = loto.loto_stability(df_a, oob_joint, df_rv=df_v, top_k_folds=2)
        self.assertEqual(loto_out["n_folds"], 2)
        self.assertTrue(np.isfinite(loto_out["max_sigma"]))

    def test_eclipse_fit_motion_precomputed_train_slice_matches_full(self) -> None:
        df = _synth_astro_df(n_transits=44, period=200.0, ecc=0.2, noise_mas=0.03, seed=41)
        lc = eclipse.EclipseLightCurve(
            model_type="ONEGAUSSIAN",
            frequency=0.25,
            reference_time=0.0,
            reference_magnitude=12.0,
            gaussians=((0.5, 0.08, 0.6),),
        )
        out = eclipse.compare_eclipse_motion(
            df,
            lc,
            starts=[(200.0, 0.2, 0.1)],
            period_bounds=(100.0, 400.0),
            models=("orbit", "static"),
            n_folds=2,
            max_nfev=40,
        )
        self.assertEqual(out["status"], "scored")
        self.assertTrue(np.isfinite(out["models"]["orbit"]["test_neg2loglik"]))


class TestVerifyScholarlyLiteratureAndCalibration(unittest.TestCase):
    def test_verify_neighbor_fails_closed_and_zero_residual_kurtosis_finite(self) -> None:
        self.assertFalse(hasattr(verify, "_classify_neighbor_risk"))

        chk_high, nb_high, _ = verify.check_neighbor_and_nss(
            neighbor_data={
                "neighbors": [{"sep_arcsec": 1.5, "delta_g": None}],
                "n_neighbors": 1,
                "nearest_sep_arcsec": 1.5,
            }
        )
        self.assertEqual(chk_high.value, "HIGH")
        self.assertEqual(chk_high.status, "FAIL")
        self.assertEqual(nb_high["blend_risk"], "HIGH")

        chk_mod, _, _ = verify.check_neighbor_and_nss(
            neighbor_data={
                "neighbors": [{"sep_arcsec": 3.0, "delta_g": None}],
                "n_neighbors": 1,
                "nearest_sep_arcsec": 3.0,
            }
        )
        self.assertEqual(chk_mod.value, "MODERATE")
        self.assertEqual(chk_mod.status, "WARN")

        # Identically zero residuals must produce finite kurtosis (no NaN).
        df_exact = _synth_astro_df(n_transits=30, period=140.0, ecc=0.25, t_peri=35.0, noise_mas=0.0, seed=51)
        exact_res = OrbitResult(
            period=140.0,
            period_error=0.1,
            eccentricity=0.25,
            eccentricity_error=0.01,
            t_periastron=35.0,
            t_periastron_error=0.1,
            semi_major_axis=1.4,
            semi_major_axis_error=0.01,
            inclination=62.0,
            inclination_error=0.5,
            arg_periastron=48.0,
            arg_periastron_error=0.5,
            pos_ascending_node=115.0,
            pos_ascending_node_error=0.5,
            parallax=4.5,
            parallax_error=0.02,
            pmra=3.0,
            pmra_error=0.02,
            pmdec=-2.5,
            pmdec_error=0.02,
            mass_function=0.2,
            mass_function_error=0.01,
            jitter=0.0,
            rms_mas=0.0,
            single_star_rms_mas=1.0,
            n_transits=30,
            n_ccd_kept=30,
            n_ccd_total=30,
            tuwe_single=10.0,
            tuwe_orbit=0.0,
            dbic=500.0,
            dbic_vs_single=500.0,
            dbic_vs_accel=450.0,
            dbic_vs_jerk=400.0,
            max_phase_gap=0.1,
            n_cycles=10.0,
            significance=100.0,
        )
        diag = verify.check_residual_diagnostics(df_exact, exact_res)
        self.assertEqual(diag.metrics["excess_kurtosis"], 0.0)
        self.assertEqual(diag.metrics["shapiro_p"], 1.0)
        json.dumps(diag.to_dict(), allow_nan=False)

    def test_scholarly_unresolved_dr3_counterpart_round_trip(self) -> None:
        sid_unres = "1234567890123456789"
        sid_ambig = "1234567890123456790"

        def fake_fetch(query: str) -> str:
            if "COUNT(*)" in query:
                if "dr3_neighbourhood" in query:
                    return "row_count\n2\n"
                return "row_count\n0\n"
            if "dr3_neighbourhood" in query:
                # Two probable matches for sid_ambig -> AMBIGUOUS; zero for sid_unres -> UNRESOLVED.
                return (
                    "source_id,dr3_source_id,angular_distance,magnitude_difference,proper_motion_propagation,probable_match\n"
                    f"{sid_ambig},9001,1.2,0.01,true,true\n"
                    f"{sid_ambig},9002,2.5,0.02,true,true\n"
                )
            if "nss_two_body_orbit_supp" in query:
                return "source_id,solution_type,period,period_error,eccentricity\n"
            return "source_id,solution_type,period,period_error,eccentricity\n"

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with mock.patch.object(prior_catalogs, "_fetch", side_effect=fake_fetch):
                priors_payload = prior_catalogs.collect_catalog_priors(
                    [
                        {"source_id": sid_unres, "designation": "BH-901"},
                        {"source_id": sid_ambig, "designation": "BH-902"},
                    ],
                    cache_dir=root / "cache",
                    live=True,
                )
            priors_path = root / "catalog-priors.json"
            priors_path.write_text(json.dumps(priors_payload), encoding="utf-8")

            records, meta = scholarly._load(priors_path, curated=False, now=datetime.now(UTC))
            self.assertEqual(meta["status"], "CURRENT")
            self.assertIsNone(records[sid_unres]["dr3_source_id"])
            self.assertEqual(records[sid_unres]["identity_status"], "UNRESOLVED")
            self.assertIsNone(records[sid_ambig]["dr3_source_id"])
            self.assertEqual(records[sid_ambig]["identity_status"], "AMBIGUOUS")

            # UNIQUE_PROBABLE still rejects dr3_source_id=None.
            bad_payload = json.loads(priors_path.read_text(encoding="utf-8"))
            bad_payload["sources"][0]["identity_status"] = "UNIQUE_PROBABLE"
            bad_path = root / "bad-priors.json"
            bad_path.write_text(json.dumps(bad_payload), encoding="utf-8")
            with self.assertRaises(ValueError):
                scholarly._load(bad_path, curated=False, now=datetime.now(UTC))

    def test_literature_empty_date_parts_doi_prefixes_and_transient_retries(self) -> None:
        cand = {"source_id": "2019208922116329856"}
        for raw_doi, pub_obj in (
            ("http://dx.doi.org/10.1234/Alpha", {"date-parts": [[]]}),
            ("http://doi.org/10.1234/Beta", {"date-parts": []}),
            ("https://dx.doi.org/10.1234/Gamma", {"date-parts": [[None]]}),
            ("doi:10.1234/Delta", None),
        ):
            item = {"title": ["Orbit note"], "DOI": raw_doi, "published": pub_obj}
            hit = literature._hit("crossref", item, cand)
            self.assertIsNone(hit["year"])
            self.assertTrue(hit["doi"].startswith("10.1234/"))
            self.assertTrue(hit["url"].startswith("https://doi.org/10.1234/"))

        # _fetch retries twice on transient 429/503 and succeeds on the 3rd attempt.
        attempts = {"n": 0}
        streams: list[io.BytesIO] = []

        def fake_urlopen(_req, timeout=20):
            attempts["n"] += 1
            if attempts["n"] <= 2:
                fp = io.BytesIO(b"rate limited")
                streams.append(fp)
                raise HTTPError("https://api.crossref.org/works", 429 if attempts["n"] == 1 else 503, "Busy", {}, fp)
            resp = mock.MagicMock()
            resp.__enter__.return_value.read.return_value = b'{"status":"ok"}'
            return resp

        with (
            mock.patch.object(http, "urlopen", side_effect=fake_urlopen),
            mock.patch.object(http.time, "sleep"),
            mock.patch.object(literature.time, "sleep"),
        ):
            body = literature._fetch("crossref", "https://api.crossref.org/works?rows=1", "", 5.0)
        self.assertEqual(body, b'{"status":"ok"}')
        self.assertEqual(attempts["n"], 3)
        self.assertTrue(all(s.closed for s in streams))

    def test_rv_calibration_workers_validation_and_serial_mode(self) -> None:
        for bad_workers in (0, -2, True):
            with self.assertRaises(ValueError):
                rv_calibration.run(Path("."), {"cadences": []}, bad_workers)  # type: ignore[arg-type]

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            csv_path = root / f"{rv_calibration.CONTROL}.epoch_rv.csv"
            lines = [
                "source_id,transit_id,obs_time_rv,radial_velocity,radial_velocity_error,rv_validity_flag,radial_velocity_status,outlier_status"
            ]
            for i in range(12):
                lines.append(
                    f"{rv_calibration.CONTROL},{i + 1},{2500.0 + i * 35.0:.3f},{-20.0 + 3.0 * math.sin(i):.3f},0.5,true,0,0"
                )
            csv_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
            plan = rv_calibration.freeze_plan(root)
            plan["cases"] = ["constant"]
            plan["search"] = {"min_period": 5.0, "max_period": 200.0, "top_k": 2, "max_nfev": 30}

            with mock.patch.object(
                rv_calibration, "ProcessPoolExecutor", side_effect=AssertionError("workers=1 must run serially")
            ):
                rows, real = rv_calibration.run(root, plan, workers=1)
            self.assertEqual(len(rows), 1)
            self.assertEqual(real["source_id"], rv_calibration.CONTROL)


class TestTransportAndDatalinkHardening(unittest.TestCase):
    def setUp(self) -> None:
        http.clear_gaia_session()

    def tearDown(self) -> None:
        http.clear_gaia_session()

    def test_http_error_closes_stream_and_session_reauths_once_on_401_403(self) -> None:
        # 1. HTTPError streams are always closed on retry and final failure (zero ResourceWarning).
        opened_fps: list[io.BytesIO] = []

        def always_503(_req, timeout=5):
            fp = io.BytesIO(b"error body")
            opened_fps.append(fp)
            raise HTTPError("https://example.org/test", 503, "Unavailable", {}, fp)

        with (
            mock.patch.object(http, "urlopen", side_effect=always_503),
            mock.patch.object(http.time, "sleep"),
            self.assertRaises(http.GaiaServiceError),
        ):
            http.http_fetch(Request("https://example.org/test"), timeout=5, retries=2, backoff=0.0, label="test")
        self.assertEqual(len(opened_fps), 2)
        self.assertTrue(all(fp.closed for fp in opened_fps))

        # 2. Cached Gaia session re-authenticates once on 401 and succeeds on fresh session.
        for auth_code in (401, 403):
            http.clear_gaia_session()
            closed_events: list[str] = []

            class FakeResp:
                def __init__(self, status: int, content: bytes = b"ok", events: list[str] = closed_events) -> None:
                    self.status_code = status
                    self.reason = "Unauthorized" if status == 401 else "OK"
                    self.content = content
                    self._events = events

                def __enter__(self) -> FakeResp:
                    return self

                def __exit__(self, *_exc: object) -> None:
                    self._events.append(f"resp:{self.status_code}")

            class FakeSession:
                def __init__(self, req_statuses: list[int], tag: str, events: list[str] = closed_events) -> None:
                    self._statuses = list(req_statuses)
                    self._tag = tag
                    self._events = events

                def post(self, *_a: object, **_kw: object) -> FakeResp:
                    return FakeResp(200, events=self._events)

                def request(self, *_a: object, **_kw: object) -> FakeResp:
                    return FakeResp(self._statuses.pop(0), content=f"from-{self._tag}".encode(), events=self._events)

                def close(self) -> None:
                    self._events.append(f"session:{self._tag}")

            sessions = [FakeSession([auth_code], "stale"), FakeSession([200], "fresh")]
            with (
                mock.patch.dict(os.environ, {"GAIA_USER": "u", "GAIA_PASSWORD": "p"}, clear=False),
                mock.patch("requests.Session", side_effect=sessions),
            ):
                data = http.http_fetch(
                    Request("https://gea.esac.esa.int/tap-server/tap/sync"),
                    timeout=5.0,
                    retries=1,
                    backoff=0.0,
                    label="gaia",
                )
            self.assertEqual(data, b"from-fresh")
            self.assertIn(f"resp:{auth_code}", closed_events)
            self.assertIn("session:stale", closed_events)
            self.assertIn("resp:200", closed_events)

        # 3. Persistent 401 does NOT loop past one re-auth attempt.
        http.clear_gaia_session()
        login_count = {"n": 0}

        class Always401Session:
            def post(self, *_a: object, **_kw: object) -> object:
                login_count["n"] += 1
                resp = mock.MagicMock(status_code=200)
                resp.__enter__.return_value = resp
                return resp

            def request(self, *_a: object, **_kw: object) -> object:
                resp = mock.MagicMock(status_code=401, reason="Unauthorized")
                resp.__enter__.return_value = resp
                return resp

            def close(self) -> None:
                pass

        with (
            mock.patch.dict(os.environ, {"GAIA_USER": "u", "GAIA_PASSWORD": "p"}, clear=False),
            mock.patch("requests.Session", side_effect=lambda: Always401Session()),
            self.assertRaises(http.GaiaServiceError),
        ):
            http.http_fetch(
                Request("https://gea.esac.esa.int/tap-server/tap/sync"),
                timeout=5.0,
                retries=1,
                backoff=0.0,
                label="gaia",
            )
        self.assertEqual(login_count["n"], 2)

    def test_datalink_blank_flags_and_consistent_finite_geometry(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            # Tuple format with blank flags.
            tup_csv = root / "101.epoch_astrometry.csv"
            tup_csv.write_text(
                "source_id,transit_id,obs_time_tcb,obs_time_bary_corr,scan_pos_angle,parallax_factor_al,"
                "centroid_pos_al,centroid_pos_error_al,used_by_agis_al,ipd_error_al,transit_proc_flags,ccd_proc_flags,blended,multipeak\n"
                '101,1,"(236682000000000000,236682004000000000)",0,"(90,91)",0.2,"(0.4,0.5)","(0.08,0.09)","(true,true)",,,,,\n',
                encoding="utf-8",
            )
            df_tup = datalink.load_epoch_astrometry(tup_csv, include_flags=True)
            self.assertEqual(len(df_tup), 2)
            self.assertEqual(df_tup["transit_proc_flags"].tolist(), [0, 0])
            self.assertEqual(df_tup["ccd_proc_flags"].tolist(), [0, 0])
            self.assertEqual(df_tup["blended"].tolist(), [False, False])

            # Flat format with blank flags.
            flat_csv = root / "102.epoch_astrometry.csv"
            flat_csv.write_text(
                "source_id,transit_id,obs_time_tcb,obs_time_bary_corr,scan_pos_angle,parallax_factor_al,"
                "centroid_pos_al,centroid_pos_error_al,used_by_agis_al,transit_proc_flags,ccd_proc_flags,blended,multipeak\n"
                "102,1,236682000000000000,0,90,0.2,0.4,0.08,true,,,,\n"
                "102,2,236682010000000000,0,95,0.3,0.5,0.09,true,4,8,true,false\n",
                encoding="utf-8",
            )
            df_flat = datalink.load_epoch_astrometry(flat_csv, include_flags=True)
            self.assertEqual(df_flat["transit_proc_flags"].tolist(), [0, 4])
            self.assertEqual(df_flat["ccd_proc_flags"].tolist(), [0, 8])
            self.assertEqual(df_flat["blended"].tolist(), [False, True])

            # Non-finite obs_time_tcb must raise ValueError in BOTH flat and tuple formats.
            bad_flat = root / "103.epoch_astrometry.csv"
            bad_flat.write_text(
                "source_id,transit_id,obs_time_tcb,obs_time_bary_corr,scan_pos_angle,parallax_factor_al,"
                "centroid_pos_al,centroid_pos_error_al,used_by_agis_al\n"
                "103,1,NaN,0,90,0.2,0.4,0.08,true\n",
                encoding="utf-8",
            )
            with self.assertRaises(ValueError):
                datalink.load_epoch_astrometry(bad_flat)

            bad_tup = root / "104.epoch_astrometry.csv"
            bad_tup.write_text(
                "source_id,transit_id,obs_time_tcb,obs_time_bary_corr,scan_pos_angle,parallax_factor_al,"
                "centroid_pos_al,centroid_pos_error_al,used_by_agis_al\n"
                '104,1,"(NaN,236682004000000000)",0,"(90,91)",0.2,"(0.4,0.5)","(0.08,0.09)","(true,true)"\n',
                encoding="utf-8",
            )
            with self.assertRaises(ValueError):
                datalink.load_epoch_astrometry(bad_tup)

    def test_tap_post_chunking_bh_exclusion_simbad_and_vizier_failover(self) -> None:
        # 1. tap_query uses POST with ADQL in request body (avoids HTTP 414).
        captured_reqs: list[Request] = []

        def fake_http(req: Request, **_kw: object) -> bytes:
            captured_reqs.append(req)
            return b"source_id\n42\n"

        with mock.patch.object(gaia_tap, "http_fetch", side_effect=fake_http):
            df_tap = gaia_tap.tap_query("SELECT source_id FROM gaiadr4.gaia_source WHERE source_id=42")
        self.assertEqual(df_tap["source_id"].tolist(), [42])
        self.assertEqual(captured_reqs[0].get_method(), "POST")
        self.assertEqual(captured_reqs[0].full_url, gaia_tap.TAP_URL)
        self.assertIn(b"QUERY=", bytes(captured_reqs[0].data or b""))

        # 2. query_unmodeled_candidates chunks >200 IDs and excludes bh_two_body_orbit hits.
        ids = list(range(1, 251))
        gs_df = pd.DataFrame(
            {
                "source_id": ids,
                "ra": [10.0] * 250,
                "dec": [10.0] * 250,
                "parallax": [5.0] * 250,
                "phot_g_mean_mag": [11.0] * 250,
                "ruwe": [2.0] * 250,
                "astrometric_excess_noise": [0.3] * 250,
                "bp_rp": [0.8] * 250,
                "rv_nb_transits": [15] * 250,
                "rv_renormalised_gof": np.linspace(5.0, 50.0, 250),
                "radial_velocity_error": [2.0] * 250,
            }
        )
        chunk_sizes: list[int] = []

        def fake_tap(adql: str, **_kw: object) -> pd.DataFrame:
            if "FROM gaiadr4.gaia_source" in adql:
                return gs_df.copy()
            match = re.search(r"IN \(([^)]+)\)", adql)
            if match:
                batch_ids = [int(x) for x in match.group(1).split(",")]
                chunk_sizes.append(len(batch_ids))
            if "FROM gaiadr4.bh_two_body_orbit" in adql:
                return pd.DataFrame({"source_id": [250]})
            if "FROM gaiadr4.ap_xp" in adql:
                return pd.DataFrame(columns=["source_id", "mass_flame", "mass_gspphot", "teff_gspphot"])
            return pd.DataFrame(columns=["source_id"])

        with mock.patch.object(gaia_tap, "tap_query", side_effect=fake_tap):
            out_unm = gaia_tap.query_unmodeled_candidates(source_id_ranges=[(1, 300)], limit=5)
        self.assertNotIn(250, set(out_unm["source_id"]))
        self.assertTrue(chunk_sizes and max(chunk_sizes) <= 200)

        # 3. fetch_full_nss_status chunks 250 IDs into <=200 batches per table.
        nss_chunks: list[int] = []

        def fake_nss_tap(adql: str, **_kw: object) -> pd.DataFrame:
            match = re.search(r"IN \(([^)]+)\)", adql)
            assert match is not None
            batch_ids = [int(x) for x in match.group(1).split(",")]
            nss_chunks.append(len(batch_ids))
            if "bh_two_body_orbit" in adql and 245 in batch_ids:
                return pd.DataFrame({"source_id": [245], "solution_type": ["Orbital"]})
            return pd.DataFrame(columns=["source_id", "solution_type"])

        with mock.patch.object(gaia_tap, "tap_query", side_effect=fake_nss_tap):
            nss_status = verify_catalogs.fetch_full_nss_status(ids)
        self.assertEqual(max(nss_chunks), 200)
        self.assertEqual(len(nss_chunks), 10)  # 5 tables x 2 chunks
        self.assertEqual(nss_status[245]["publication_status"], "PUBLISHED_ASTRO")
        self.assertEqual(nss_status[1]["publication_status"], "UNMODELED")

        # 4. simbad.crossmatch_simbad_batch validates exact_source_id and chunks at 200.
        with self.assertRaises(ValueError):
            simbad.crossmatch_simbad_batch([True])  # type: ignore[list-item]
        with self.assertRaises(ValueError):
            simbad.crossmatch_simbad_batch(["-5"])

        simbad_chunks: list[int] = []

        def fake_simbad(adql: str, **_kw: object) -> pd.DataFrame:
            simbad_chunks.append(adql.count("Gaia DR4 "))
            return pd.DataFrame(columns=["query_id", "main_id", "otype_txt", "sp_type"])

        with mock.patch.object(simbad, "_simbad_tap_query", side_effect=fake_simbad):
            simbad.crossmatch_simbad_batch(ids)
        self.assertEqual(simbad_chunks, [200, 50])

        # 5. multiwavelength.query_vizier_cone fails over across VIZIER_MIRRORS & decodes Latin-1.
        seen_urls: list[str] = []
        latin1_payload = b"#Name: II/246/out\n#Note: caf\xe9 catalogue\n_r\tKmag\narcsec\tmag\n---\t----\n0.42\t11.5\n"

        def fake_vizier_http(req: Request, **_kw: object) -> bytes:
            seen_urls.append(req.full_url)
            if len(seen_urls) == 1:
                raise http.GaiaServiceError("mirror 1 down", transient=True)
            return latin1_payload

        with mock.patch.object(multiwavelength, "http_fetch", side_effect=fake_vizier_http):
            rows = multiwavelength.query_vizier_cone("II/246/out", 10.0, 20.0)
        self.assertEqual(seen_urls, list(multiwavelength.VIZIER_MIRRORS))
        self.assertEqual(rows[0]["Kmag"], "11.5")


class TestCatalogCliPlotsAndCI(unittest.TestCase):
    def test_catalog_falsy_zero_and_float_or_none_bool(self) -> None:
        self.assertIsNone(catalog._float_or_none(True))
        self.assertIsNone(catalog._float_or_none(False))
        self.assertIsNone(catalog._float_or_none(np.bool_(True)))
        self.assertIsNone(catalog._float_or_none("invalid"))
        self.assertEqual(catalog._float_or_none(0.0), 0.0)
        self.assertEqual(catalog._float_or_none("0"), 0.0)

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            db = DiscoveryCatalog(root / "cat.db", data_dir=root)
            astro = root / "701.epoch_astrometry.csv"
            astro.write_text("source_id\n701\n", encoding="utf-8")
            with db._connect() as conn:
                conn.execute(
                    """
                    INSERT INTO targets(
                        source_id, niche, astro_path, astro_status, bp_rp, phot_g_mean_mag, parallax,
                        sb1_eccentricity, stellar_params_json, updated_at
                    )
                    VALUES (701, 'test', ?, 'ready', 1.2, 10.0, 5.0, 0.0, ?, '2026-12-14T00:00:00Z')
                    """,
                    (str(astro), json.dumps({"bp_rp": 0.0, "phot_g_mean_mag": 0.0, "parallax": 5.0})),
                )
                conn.execute(
                    """
                    INSERT INTO fits(
                        source_id, mode, passed, tier, sb1_metadata_json, result_json, reasons_json, data_signature, fitted_at
                    )
                    VALUES (701, 'astro', 1, 'VERIFIED', '{"eccentricity": 0.6}', '{"period": 100.0, "dbic_vs_jerk": 0.0}', '[]', 's1', '2026-12-14T00:00:00Z')
                    """
                )
                conn.execute(
                    "INSERT INTO targets(source_id, niche, astro_status, updated_at) VALUES (702, 'test', 'ready', '2026-12-14T00:00:00Z')"
                )
                conn.execute(
                    """
                    INSERT INTO fits(source_id, mode, passed, tier, result_json, reasons_json, data_signature, fitted_at)
                    VALUES (702, 'astro', 1, 'VERIFIED', '{"period": 110.0, "dbic_vs_jerk": -5.0}', '[]', 's2', '2026-12-14T00:00:00Z')
                    """
                )

            # query_results preserves dbic_vs_jerk == 0.0 above -5.0.
            ordered = db.query_results()
            self.assertEqual([r["source_id"] for r in ordered], [701, 702])

            # verify_all preserves 0.0 values for e_sb1, bp_rp, phot_g_mean_mag.
            captured_kwargs: dict[str, object] = {}

            def fake_verify(_df, _res, **kwargs):
                captured_kwargs.update(kwargs)
                return verify.VerificationReport("PASS", 1, 0, 0, [])

            with (
                mock.patch.object(catalog, "_result_from_dict"),
                mock.patch.object(catalog.gaia, "load_epoch_astrometry"),
                mock.patch.object(catalog, "verify_discovery", side_effect=fake_verify),
            ):
                db.verify_all(live=False)
            self.assertEqual(captured_kwargs["e_sb1"], 0.0)
            self.assertEqual(captured_kwargs["bp_rp"], 0.0)
            self.assertEqual(captured_kwargs["phot_g_mean_mag"], 0.0)

    def test_cli_designation_preserves_unfitted_name_flags_and_strict_json(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            db_path = root / "cli.db"
            db = DiscoveryCatalog(db_path, data_dir=root)
            with db._connect() as conn:
                conn.execute(
                    "INSERT INTO targets(source_id, niche, custom_name, updated_at) VALUES (901, 'test', 'Stjarna Alpha', '2026-12-14T00:00:00Z')"
                )

            buf = io.StringIO()
            with (
                mock.patch.object(
                    DiscoveryCatalog, "query_results", side_effect=AssertionError("must not hash full catalog")
                ),
                contextlib.redirect_stdout(buf),
            ):
                rc = cli.main(["--db", str(db_path), "--designation", "901", "BH-901"])
            self.assertEqual(rc, 0)
            out = json.loads(buf.getvalue())
            self.assertEqual(out["designated"]["designation"], "BH-901")
            self.assertEqual(out["designated"]["custom_name"], "Stjarna Alpha")

            # --verify-catalogs and --multiwavelength require --db; --workers <= 0 rejected everywhere.
            for bad_argv in (
                ["--verify-catalogs", str(root / "v.json")],
                ["--multiwavelength", str(root / "m.json")],
                ["--db", str(db_path), "--screen", "--workers", "0"],
                ["--db", str(db_path), "--cycle", "--workers", "-1"],
                ["--calibrate", str(root / "cal.json"), "--workers", "0"],
            ):
                with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                    cli.main(bad_argv)

            # --verify-all forwards --no-live-metadata -> live=False.
            with (
                mock.patch.object(DiscoveryCatalog, "verify_all", return_value={"verified": 0}) as spy_va,
                contextlib.redirect_stdout(io.StringIO()),
            ):
                cli.main(["--db", str(db_path), "--verify-all", "--no-live-metadata"])
            self.assertIs(spy_va.call_args.kwargs["live"], False)

            # --rv-only honors --min-period and emits strict RFC-8259 JSON (no NaN/Infinity).
            rv_fake = RVOrbitResult(
                period=120.0,
                period_error=0.5,
                eccentricity=0.2,
                eccentricity_error=0.01,
                t_periastron=10.0,
                t_periastron_error=0.2,
                arg_periastron=30.0,
                arg_periastron_error=1.0,
                semi_amplitude_kms=15.0,
                semi_amplitude_kms_error=0.4,
                gamma_kms=-5.0,
                gamma_kms_error=0.2,
                mass_function_spec=0.05,
                mass_function_spec_error=float("nan"),
                rv_rms_kms=0.5,
                rv_jitter_kms=0.1,
                n_rv=14,
                n_rv_total=14,
                rv_dbic_vs_const=50.0,
                alias_dbic=float("inf"),
                n_cycles=3.0,
                max_phase_gap=0.2,
            )
            rv_buf = io.StringIO()
            with (
                mock.patch.object(cli, "load_epoch_rv", return_value=_synth_rv_df()),
                mock.patch.object(cli, "fit_rv_orbit", return_value=rv_fake) as spy_rv,
                contextlib.redirect_stdout(rv_buf),
            ):
                rc_rv = cli.main(["--rv-only", "901", "--min-period", "25", "--json"])
            self.assertEqual(rc_rv, 0)
            self.assertEqual(spy_rv.call_args.kwargs["min_period"], 25.0)
            rv_text = rv_buf.getvalue()
            self.assertNotIn("NaN", rv_text)
            self.assertNotIn("Infinity", rv_text)
            rv_parsed = json.loads(rv_text)
            self.assertIsNone(rv_parsed["mass_function_spec_error"])
            self.assertIsNone(rv_parsed["alias_dbic"])

    def test_plots_guards_xml_escaping_clamping_and_clip_paths(self) -> None:
        df_a = _synth_astro_df(
            n_transits=32, period=140.0, ecc=0.75, t_peri=35.0, accel=(1.5, 1.5), noise_mas=0.02, seed=61
        )
        df_v = _synth_rv_df(n_rv=12, period=140.0, ecc=0.75, t_peri=35.0, seed=62)
        res14 = astrometry.fit_orbit_with_acceleration(df_a, min_period=80.0, max_period=240.0, top_k=2)

        # 1. Negative/zero parallax with RV + XML special characters + large error bars.
        neg_plx_res = replace(res14, parallax=0.0, accel_ra=5.0, accel_dec=5.0, accel_mag=math.hypot(5.0, 5.0))
        df_v_big = df_v.copy()
        df_v_big.loc[0, "rv_err"] = 500.0
        svg = plots.render_discovery_svg(
            df_a,
            neg_plx_res,
            source_id=123456,
            title='Candidate <A & B> "test"',
            df_rv=df_v_big,
        )
        self.assertNotIn("<A & B>", svg)
        self.assertIn("&lt;A &amp; B&gt;", svg)
        self.assertIn("RV model unavailable", svg)
        self.assertIn('id="clip-panel2"', svg)
        self.assertIn('id="clip-panel3"', svg)
        self.assertIn('clip-path="url(#clip-panel2)"', svg)
        self.assertIn('clip-path="url(#clip-panel3)"', svg)

        # Parse strictly as XML and verify zero NaN/Inf in any attribute and clamped labels.
        root = ET.fromstring(svg)
        for elem in root.iter():
            for attr, val in elem.attrib.items():
                self.assertFalse(
                    re.search(r"\b(?:nan|inf|-inf)\b", val, re.IGNORECASE),
                    f"non-finite SVG attribute {attr}={val!r}",
                )
        # Sky-plane box is x in [58.0, 368.0], y in [62.0, 336.0].
        for elem in root.iter():
            if elem.tag.endswith("text") and elem.text in {"peri", "outer acc"}:
                tx = float(elem.attrib["x"])
                ty = float(elem.attrib["y"])
                self.assertGreaterEqual(tx, 58.0)
                self.assertLessEqual(tx, 368.0)
                self.assertGreaterEqual(ty, 62.0)
                self.assertLessEqual(ty, 336.0)

        # 2. Empty astrometry DataFrame + non-finite residual subpanel never crash or emit NaN.
        empty_df = pd.DataFrame(columns=["t", "theta", "f_al", "w", "err", "transit_id"])
        unmasked_res = replace(neg_plx_res, astrometry_mask=None)
        svg_empty = plots.render_discovery_svg(empty_df, unmasked_res, source_id=999, custom_name='<script>&"')
        ET.fromstring(svg_empty)
        self.assertNotIn("<script>", svg_empty)
        sub_els = plots._residual_subpanel(
            0.0,
            0.0,
            200.0,
            60.0,
            np.array([0.1, 0.5, float("nan")]),
            np.array([1.0, float("nan"), float("inf")]),
            xlabel="phase",
            color="#2563eb",
        )
        self.assertFalse(any("nan" in el.lower() or "inf" in el.lower() for el in sub_els))

    def test_ci_and_agent_check_fast_run_validate_papers(self) -> None:
        ci_text = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        self.assertIn("./scripts/task validate:papers", ci_text)
        agent_text = (REPO_ROOT / "scripts" / "agent").read_text(encoding="utf-8")
        self.assertIn('"$task_script" validate:papers', agent_text)


if __name__ == "__main__":
    unittest.main()
