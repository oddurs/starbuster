"""Unit and regression tests for publishability solver upgrades.

Covers:
1. Exact algebraic equivalence and convergence of the 7D marginalized joint astro+RV sampler.
2. Calibration null fit convergence (x_scale="jac" + column-equilibrated SVD) and offline NSS cache.
3. Symmetric Laplace predictive variance in chronological blocked_cv.
4. Analytic Golub-Pereyra varpro and joint odd/even oos_cv.
5. Qualification and writer support for marginalized joint samplers without weakening gates.
"""

from __future__ import annotations

import json
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd
from scipy.integrate import quad

from starnoodle import benchmark
from starnoodle.hunt import VettingCriteria, vet_orbit
from starnoodle.qualification import POLICY_SHA256, qualify_candidate
from starnoodle.solvers import validation
from starnoodle.solvers.astrometry import (
    _equilibrated_cov,
    _require_rank,
    acceleration_columns,
    design,
    fit_orbit,
    fit_orbit_with_acceleration,
    jerk_columns,
    single_star_columns,
    transit_normal_points,
)
from starnoodle.solvers.kepler import DAYS_PER_YEAR, kepler_xy, thiele_innes
from starnoodle.solvers.posterior import (
    _build_joint_marginalized_model,
    _joint_log_prior,
    _summarize_draws,
    sample_orbit_posterior,
)
from starnoodle.solvers.radial_velocity import fit_joint_orbit, radial_velocity_model
from starnoodle.solvers.validation import validate_orbit_prediction
from starnoodle.sources.datalink import load_epoch_astrometry, load_epoch_rv
from starnoodle.verify import check_oos_cv, verify_discovery
from starnoodle.writer import dossier_sha256, render_dossier
from tests.integration.helpers import make_synthetic_dataset
from tests.unit.test_qualification import qualification_inputs

_RAW_DIR = Path("data/raw")
_HAS_CADENCE_RAW = (_RAW_DIR / "1457486023639239296.epoch_astrometry.csv").is_file() and (
    _RAW_DIR / "4318465066420528000.epoch_astrometry.csv"
).is_file()
_BH001_ASTRO = _RAW_DIR / "hunt_sb1_compact/2282249624284239232.epoch_astrometry.csv"
_BH002_ASTRO = _RAW_DIR / "hunt_v2/5409048316153889792.epoch_astrometry.csv"
_BH002_RV = _RAW_DIR / "hunt_v2/5409048316153889792.epoch_rv.csv"
_BH048_ASTRO = _RAW_DIR / "hunt_unmodeled_rv_astro/2572477297664367360.epoch_astrometry.csv"
_BH048_RV = _RAW_DIR / "hunt_unmodeled_rv_astro/2572477297664367360.epoch_rv.csv"


def _make_joint_synthetic(
    *,
    period: float,
    ecc: float,
    t_peri: float = 18.0,
    a0: float = 1.6,
    inc: float = 62.0,
    omega: float = 48.0,
    node: float = 135.0,
    parallax: float = 2.5,
    gamma: float = -12.0,
    n_transits: int = 56,
    n_rv: int = 28,
    rv_noise: float = 0.4,
    seed: int = 101,
) -> tuple[pd.DataFrame, pd.DataFrame, dict[str, float]]:
    truth = {
        "period": period,
        "eccentricity": ecc,
        "t_periastron": t_peri,
        "semi_major_axis": a0,
        "inclination": inc,
        "arg_periastron": omega,
        "pos_ascending_node": node,
        "parallax": parallax,
        "pmra": 4.0,
        "pmdec": -6.0,
    }
    df_astro = make_synthetic_dataset(seed=seed, true=truth, n_transits=n_transits)
    rng = np.random.default_rng(seed + 1000)
    t_rv_days = np.sort(rng.uniform(-700.0, 700.0, size=n_rv))
    v_true = radial_velocity_model(t_rv_days, period, ecc, t_peri, parallax, a0, inc, omega, gamma)
    df_rv = pd.DataFrame(
        {
            "t": t_rv_days / DAYS_PER_YEAR,
            "rv": v_true + rng.normal(0.0, rv_noise, size=n_rv),
            "rv_err": np.full(n_rv, rv_noise, dtype=float),
        }
    )
    return df_astro, df_rv, truth


class TestMarginalizedJointPosterior(unittest.TestCase):
    def test_exact_7d_marginal_log_prob_matches_13d_integration(self) -> None:
        df_astro, df_rv, _ = _make_joint_synthetic(period=160.0, ecc=0.35, seed=7)
        joint = fit_joint_orbit(df_astro, df_rv, min_period=120.0, max_period=210.0, top_k=2, rv_top_k=1)
        dt = transit_normal_points(df_astro, clip_sigma=None)
        max_period = 20000.0
        model, base, w, _err, sig_a, sin_th, cos_th = _build_joint_marginalized_model(dt, df_rv, joint, max_period)

        t_days = model.t_days
        t_rv_days = model.t_rv_days
        v_obs = df_rv["rv"].values.astype(float)
        sig_v = model.sig_v
        p_center = np.array(
            [
                joint.period,
                joint.eccentricity,
                model.tp_ref,
                0.0,
                0.0,
                joint.parallax,
                joint.pmra,
                joint.pmdec,
                joint.semi_major_axis,
                np.radians(joint.inclination),
                model.wr_ref,
                model.or_ref,
                joint.gamma_kms,
            ],
            dtype=float,
        )

        def log_p13(p: np.ndarray) -> float:
            prior = _joint_log_prior(p, p_center, max_period)
            if not np.isfinite(prior):
                return -np.inf
            per, ecc, tp, da, dd, plx, pma, pmd, a0, inc_r, wr, or_, gam = p
            aa, bb, ff, gg = thiele_innes(a0, np.degrees(inc_r), np.degrees(wr), np.degrees(or_))
            xx, yy = kepler_xy(t_days, per, ecc, tp)
            w_mod = (
                base @ np.array([da, dd, plx, pma, pmd]) + (bb * xx + gg * yy) * sin_th + (aa * xx + ff * yy) * cos_th
            )
            v_mod = radial_velocity_model(t_rv_days, per, ecc, tp, plx, a0, np.degrees(inc_r), np.degrees(wr), gam)
            r_a = (w - w_mod) / sig_a
            r_v = (v_obs - v_mod) / sig_v
            return float(prior - 0.5 * (float(r_a @ r_a) + float(r_v @ r_v)))

        # Test at the MAP, an offset point, and a reversed-node point near the a0 > 1e-6 truncation wall.
        test_pts = np.array(
            [
                [
                    joint.period,
                    joint.eccentricity,
                    model.tp_ref,
                    joint.parallax,
                    np.radians(joint.inclination),
                    model.wr_ref,
                    model.or_ref,
                ],
                [
                    joint.period + 0.4,
                    min(joint.eccentricity + 0.03, 0.9),
                    model.tp_ref + 0.7,
                    joint.parallax * 1.01,
                    np.radians(joint.inclination) - 0.04,
                    model.wr_ref + 0.05,
                    model.or_ref - 0.03,
                ],
                [
                    joint.period + 1.5,
                    joint.eccentricity,
                    model.tp_ref,
                    joint.parallax,
                    np.radians(joint.inclination),
                    model.wr_ref + 0.25,
                    model.or_ref - 0.25,
                ],
            ],
            dtype=float,
        )
        lp_marg = model.eval_phi7_batch(test_pts) + model.log_norm_const

        # Exact 5D Gaussian integral over (c4, gamma) at fixed (phi7, a0) + 1D numerical quadrature over a0 > 1e-6.
        b4 = base[:, [0, 1, 3, 4]]
        f_al = base[:, 2]
        g4 = (b4 / sig_a[:, None]).T @ (b4 / sig_a[:, None]) + 1e-12 * np.eye(4)
        g_gam = float(np.sum(1.0 / sig_v**2)) + 1e-12
        log_5d_const = 2.5 * np.log(2.0 * np.pi) - 0.5 * float(np.linalg.slogdet(g4)[1]) - 0.5 * np.log(g_gam)

        def log_p_given_a0(
            a0_val: float,
            per: float,
            ecc: float,
            tp: float,
            plx: float,
            inc_r: float,
            wr: float,
            or_: float,
            u_a: np.ndarray,
            u_v_raw: np.ndarray,
        ) -> float:
            r_a_target = (w - plx * f_al - a0_val * u_a) / sig_a
            c4_hat = np.linalg.solve(g4, (b4 / sig_a[:, None]).T @ r_a_target)
            gam_hat = float(np.sum((v_obs - a0_val * u_v_raw) / sig_v**2)) / g_gam
            p13 = np.array(
                [
                    per,
                    ecc,
                    tp,
                    c4_hat[0],
                    c4_hat[1],
                    plx,
                    c4_hat[2],
                    c4_hat[3],
                    a0_val,
                    inc_r,
                    wr,
                    or_,
                    gam_hat,
                ],
                dtype=float,
            )
            return log_p13(p13) + log_5d_const

        for idx, phi in enumerate(test_pts):
            per, ecc, tp, plx, inc_r, wr, or_ = [float(v) for v in phi]
            aa1, bb1, ff1, gg1 = thiele_innes(1.0, np.degrees(inc_r), np.degrees(wr), np.degrees(or_))
            xx, yy = kepler_xy(t_days, per, ecc, tp)
            u_a = (bb1 * xx + gg1 * yy) * sin_th + (aa1 * xx + ff1 * yy) * cos_th
            u_v_raw = radial_velocity_model(t_rv_days, per, ecc, tp, plx, 1.0, np.degrees(inc_r), np.degrees(wr), 0.0)

            # Locate peak and integrate over [1e-6, peak + 15*sigma] to machine accuracy.
            _, cond = model._eval_chunk(phi[None, :], need_conditional=True)
            assert cond is not None
            mu_a0 = float(cond[2][0])
            sig_a0 = float(cond[3][0])
            lo_int = max(1e-6, mu_a0 - 14.0 * sig_a0)
            hi_int = max(lo_int + 14.0 * sig_a0, mu_a0 + 14.0 * sig_a0)
            peak_ref = log_p_given_a0(max(mu_a0, 1e-6 + 1e-9), per, ecc, tp, plx, inc_r, wr, or_, u_a, u_v_raw)

            def _integrand(
                a: float,
                _per: float = per,
                _ecc: float = ecc,
                _tp: float = tp,
                _plx: float = plx,
                _inc: float = inc_r,
                _wr: float = wr,
                _or: float = or_,
                _ua: np.ndarray = u_a,
                _uv: np.ndarray = u_v_raw,
                _peak: float = peak_ref,
            ) -> float:
                return float(np.exp(log_p_given_a0(a, _per, _ecc, _tp, _plx, _inc, _wr, _or, _ua, _uv) - _peak))

            integral, _ = quad(_integrand, lo_int, hi_int, epsabs=1e-13, epsrel=1e-12)
            lp_num = peak_ref + float(np.log(integral))
            self.assertAlmostEqual(float(lp_marg[idx]), lp_num, places=9)

        # Verify conditional draws recover exact conditional mean and variance for a0 and gamma.
        rng = np.random.default_rng(123)
        phi_rep = np.repeat(test_pts[:1], 12000, axis=0)
        a0_draws, gam_draws, _, _ = model.draw_conditional(phi_rep, rng)
        _, cond0 = model._eval_chunk(test_pts[:1], need_conditional=True)
        assert cond0 is not None
        self.assertAlmostEqual(
            float(np.mean(a0_draws)), float(cond0[2][0]), delta=4.0 * float(cond0[3][0]) / np.sqrt(12000)
        )
        self.assertAlmostEqual(float(np.std(a0_draws)), float(cond0[3][0]), delta=0.05 * float(cond0[3][0]))
        self.assertTrue(np.all(a0_draws > 1e-6))
        self.assertTrue(np.isfinite(gam_draws).all())

    def test_summarize_draws_node_span_uses_explicit_joint_flag(self) -> None:
        draws = {
            "arg_periastron": np.array([40.0] * 20 + [220.0] * 80),
            "pos_ascending_node": np.array([25.0] * 20 + [205.0] * 80),
        }
        w = np.full(100, 0.01)
        for method_name in ("marginalized_joint_student_t_is", "marginalized_joint_demc", "custom_joint_sampler"):
            q = _summarize_draws(
                method=method_name,
                ess=500.0,
                acceptance_rate=1.0,
                param_draws=draws,
                weights=w,
                ref_node=25.0,
                ref_omega=40.0,
                joint=True,
            ).quantiles
            self.assertEqual(q["pos_ascending_node"]["p50"], 205.0)
            self.assertEqual(q["arg_periastron"]["p50"], 220.0)

        q_astro = _summarize_draws(
            method="goodman_weare_mcmc",
            ess=500.0,
            acceptance_rate=0.3,
            param_draws=draws,
            weights=w,
            ref_node=25.0,
            ref_omega=40.0,
            joint=False,
        ).quantiles
        self.assertEqual(q_astro["pos_ascending_node"]["p50"], 25.0)
        self.assertEqual(q_astro["arg_periastron"]["p50"], 40.0)

    def test_7d_joint_sampler_converges_across_eccentricity_regimes_and_demc_fallback(self) -> None:
        for label, ecc, seed in (
            ("moderate_e", 0.35, 11),
            ("near_circular_poincare", 0.02, 12),
            ("high_e", 0.85, 13),
        ):
            with self.subTest(case=label):
                df_a, df_v, truth = _make_joint_synthetic(period=180.0, ecc=ecc, n_transits=60, n_rv=30, seed=seed)
                joint = fit_joint_orbit(df_a, df_v, min_period=130.0, max_period=240.0, top_k=2, rv_top_k=1)
                post = sample_orbit_posterior(df_a, joint, df_rv=df_v, seed=0)
                self.assertIn(post.method, ("marginalized_joint_student_t_is", "marginalized_joint_demc"))
                self.assertGreaterEqual(post.ess, 500.0)
                self.assertAlmostEqual(post.quantiles["period"]["p50"], truth["period"], delta=3.0)
                self.assertAlmostEqual(post.quantiles["eccentricity"]["p50"], truth["eccentricity"], delta=0.05)

        # Force DE-MC fallback with tiny IS budget (n_samples=60 -> IS ESS <= 60 < 500) and verify mixing.
        df_a, df_v, truth = _make_joint_synthetic(period=180.0, ecc=0.04, n_transits=56, n_rv=28, seed=14)
        joint = fit_joint_orbit(df_a, df_v, min_period=130.0, max_period=240.0, top_k=2, rv_top_k=1)
        post_demc = sample_orbit_posterior(
            df_a, joint, df_rv=df_v, n_samples=60, n_walkers=36, n_steps=1000, burn=250, seed=0
        )
        self.assertEqual(post_demc.method, "marginalized_joint_demc")
        self.assertGreaterEqual(post_demc.ess, 500.0)
        self.assertGreater(post_demc.acceptance_rate, 0.05)
        self.assertLess(post_demc.acceptance_rate, 0.95)
        self.assertIn("Local ensemble lag-pair estimate", str(post_demc.assumptions["ess"]))

    @unittest.skipUnless(_BH002_ASTRO.is_file() and _BH002_RV.is_file(), "requires local Gaia DR4 data/raw cache")
    def test_real_bh002_joint_posterior_achieves_ess_500(self) -> None:
        df_a = load_epoch_astrometry(_BH002_ASTRO)
        df_v = load_epoch_rv(_BH002_RV)
        joint = fit_joint_orbit(df_a, df_v, min_period=150.0, max_period=300.0, top_k=3, rv_top_k=2)
        post = sample_orbit_posterior(df_a, joint, df_rv=df_v, seed=0)
        self.assertIn(post.method, ("marginalized_joint_student_t_is", "marginalized_joint_demc"))
        self.assertGreaterEqual(post.ess, 500.0)

    @unittest.skipUnless(_BH048_ASTRO.is_file() and _BH048_RV.is_file(), "requires local Gaia DR4 data/raw cache")
    def test_real_bh048_joint_posterior_and_joint_oos_cv(self) -> None:
        df_a = load_epoch_astrometry(_BH048_ASTRO)
        df_v = load_epoch_rv(_BH048_RV)
        joint = fit_joint_orbit(df_a, df_v, min_period=80.0, max_period=160.0, top_k=3, rv_top_k=2)
        post = sample_orbit_posterior(df_a, joint, df_rv=df_v, seed=0)
        self.assertIn(post.method, ("marginalized_joint_student_t_is", "marginalized_joint_demc"))
        self.assertGreaterEqual(post.ess, 500.0)

        rep = verify_discovery(df_a, joint, df_rv=df_v)
        oos = next(c for c in rep.checks if c.name == "oos_cv")
        self.assertEqual(oos.status, "PASS")
        self.assertTrue(oos.metrics.get("joint_oos_cv"))
        self.assertGreater(oos.metrics["oos_dchi2"], 20.0)
        self.assertLess(oos.metrics["oos_rms_ratio"], 0.85)


class TestCalibrationNullsAndBenchmarkCache(unittest.TestCase):
    def test_equilibrated_cov_handles_unit_scaling_and_rejects_true_rank_deficiency(self) -> None:
        rng = np.random.default_rng(77)
        q, _ = np.linalg.qr(rng.standard_normal((40, 6)))
        # Huge column-unit dynamic range (1e-6 to 1e+6) -> unscaled sv ratio = 1e-12 < 1e-10, yet orthogonal!
        scales = np.array([1e-6, 1e-3, 1.0, 1e2, 1e4, 1e6])
        jac = q * scales[None, :]
        sv_raw = np.linalg.svd(jac, compute_uv=False)
        with self.assertRaisesRegex(ValueError, "rank deficient"):
            _require_rank(sv_raw, 6)
        cov = _equilibrated_cov(jac)
        rescaled = cov * np.outer(scales, scales)
        np.testing.assert_allclose(rescaled, np.eye(6), rtol=1e-12, atol=1e-12)

        # True collinearity must still be rejected.
        jac_bad = jac.copy()
        jac_bad[:, 5] = 3.5 * jac_bad[:, 2]
        with self.assertRaisesRegex(ValueError, "rank deficient"):
            _equilibrated_cov(jac_bad)

    def test_synthetic_null_classes_fit_without_errors_or_false_positives(self) -> None:
        base_truth = {
            "period": 150.0,
            "eccentricity": 0.2,
            "t_periastron": 10.0,
            "semi_major_axis": 0.5,
            "inclination": 60.0,
            "arg_periastron": 30.0,
            "pos_ascending_node": 90.0,
            "parallax": 3.0,
            "pmra": 2.0,
            "pmdec": -3.0,
        }
        cadence = make_synthetic_dataset(seed=9, true=base_truth, n_transits=64)
        criteria = VettingCriteria()
        for cls_idx, null_class in enumerate(("single_low_jitter", "single_high_jitter", "pure_accel", "pure_jerk")):
            df_null = benchmark.simulate_null(cadence, null_class, seed=2000 + cls_idx)
            res = fit_orbit(df_null, top_k=3)
            passed, _ = vet_orbit(res, criteria)
            self.assertFalse(passed, f"false positive on {null_class}")
            res14 = fit_orbit_with_acceleration(df_null, orbit12=res, top_k=3)
            passed14, _ = vet_orbit(res14, criteria)
            self.assertFalse(passed14, f"14p false positive on {null_class}")

    @unittest.skipUnless(_HAS_CADENCE_RAW, "requires local Gaia DR4 data/raw cache")
    def test_previously_failing_calibration_null_seeds_zero_errors_zero_fp(self) -> None:
        cadences = [
            load_epoch_astrometry(_RAW_DIR / "1457486023639239296.epoch_astrometry.csv"),
            load_epoch_astrometry(_RAW_DIR / "4318465066420528000.epoch_astrometry.csv"),
        ]
        null_classes = ("single_low_jitter", "single_high_jitter", "pure_accel", "pure_jerk")
        criteria = VettingCriteria()
        # Seeds 1061, 1082, 1088 previously raised RuntimeError; 1093, 1117 raised rank-deficiency ValueError.
        for seed in (1061, 1082, 1088, 1093, 1117):
            with self.subTest(seed=seed):
                idx = seed - 1042
                cls = null_classes[idx // 25]
                df_null = benchmark.simulate_null(cadences[(idx % 25) % 2], cls, seed)
                res = fit_orbit(df_null)
                passed, _ = vet_orbit(res, criteria)
                self.assertFalse(passed)
                res14 = fit_orbit_with_acceleration(df_null, orbit12=res)
                passed14, _ = vet_orbit(res14, criteria)
                self.assertFalse(passed14)

    def test_benchmark_validation_nss_cache_offline_and_tap_fallback(self) -> None:
        truth = {
            "period": 140.0,
            "eccentricity": 0.25,
            "t_periastron": 12.0,
            "semi_major_axis": 1.2,
            "inclination": 58.0,
            "arg_periastron": 40.0,
            "pos_ascending_node": 110.0,
            "parallax": 3.0,
            "pmra": 2.0,
            "pmdec": -3.0,
        }
        df = make_synthetic_dataset(seed=21, true=truth, n_transits=52)
        res = fit_orbit(df, min_period=50.0, max_period=250.0, top_k=2)
        sid = str(benchmark.BENCHMARKS["gaia4"].source_id)
        pub_row = {
            "source_id": sid,
            "solution_type": "Orbital",
            "period": res.period,
            "period_error": max(res.period_error, 0.1),
            "eccentricity": res.eccentricity,
            "eccentricity_error": max(res.eccentricity_error, 0.01),
            "t_periastron": res.t_periastron,
            "t_periastron_error": max(res.t_periastron_error, 0.1),
            "semi_major_axis": res.semi_major_axis,
            "semi_major_axis_error": max(res.semi_major_axis_error, 0.01),
            "inclination": res.inclination,
            "inclination_error": max(res.inclination_error, 0.5),
            "arg_periastron": res.arg_periastron,
            "arg_periastron_error": max(res.arg_periastron_error, 0.5),
            "pos_ascending_node": res.pos_ascending_node,
            "pos_ascending_node_error": max(res.pos_ascending_node_error, 0.5),
            "parallax": res.parallax,
            "parallax_error": max(res.parallax_error, 0.01),
            "pmra": res.pmra,
            "pmra_error": max(res.pmra_error, 0.01),
            "pmdec": res.pmdec,
            "pmdec_error": max(res.pmdec_error, 0.01),
        }
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            (tmp_path / f"{sid}.epoch_astrometry.csv").touch()
            cache_json = tmp_path / "nss_cache.json"
            cache_json.write_text(json.dumps({sid: pub_row}), encoding="utf-8")
            cache_csv = tmp_path / "nss_cache.csv"
            pd.DataFrame([pub_row]).to_csv(cache_csv, index=False)

            with (
                patch.object(benchmark, "load_epoch_astrometry", return_value=df),
                patch.object(benchmark, "fit_orbit", return_value=res),
                patch.object(benchmark, "fetch_published_orbit", side_effect=OSError("TAP maintenance")),
            ):
                # Offline mode (run_nss_tap=False) uses JSON cache
                (row_off,) = benchmark.run_benchmark_validation(
                    raw_dir=tmp_path, run_nss_tap=False, nss_cache_path=cache_json
                )
                # TAP failure falls back to CSV cache
                (row_fb,) = benchmark.run_benchmark_validation(
                    raw_dir=tmp_path, run_nss_tap=True, nss_cache_path=cache_csv
                )
            for row in (row_off, row_fb):
                self.assertEqual(row["comparison_status"], "COMPLETE")
                self.assertEqual(row["comparison_source"], "nss_cache")
                self.assertAlmostEqual(row["max_pull_sigma"], 0.0, places=3)
                self.assertIsNotNone(row["loto_max_sigma"])
                self.assertGreater(row["posterior_ess"], 50.0)


class TestBlockedCVLaplaceAndJointOOSCV(unittest.TestCase):
    def test_blocked_cv_laplace_variance_symmetric_helps_clean_triple_and_rejects_strong_jerk(self) -> None:
        # 1. Clean orbit + strong quadratic outer acceleration on an asymmetric Gaia baseline.
        rng = np.random.default_rng(42)
        n = 75
        days = np.sort(rng.uniform(-950.0, 950.0, n))
        df_triple = pd.DataFrame(
            {
                "t": days / DAYS_PER_YEAR,
                "theta": rng.uniform(-np.pi, np.pi, n),
                "f_al": rng.uniform(-1.0, 1.0, n),
                "transit_id": 2**58 + np.arange(n),
                "err": np.full(n, 0.025),
            }
        )
        base7 = acceleration_columns(df_triple)
        ti = thiele_innes(0.95, 55.0, 35.0, 110.0)
        coef_triple = np.array([0.5, -0.4, 3.0, -5.0, 7.0, 0.8, -0.6, *ti], dtype=float)
        df_triple["w"] = design(df_triple, 380.0, 0.25, 45.0, base=base7) @ coef_triple + rng.normal(0.0, 0.025, n)

        val_triple = validate_orbit_prediction(
            df_triple, acceleration=True, min_period=100.0, max_period=800.0, top_k=3
        )
        self.assertEqual(val_triple["status"], "PASS")
        self.assertGreater(val_triple["pooled"]["worst_block_delta_log_score"], 0.0)
        self.assertLess(val_triple["pooled"]["orbit_rms_mas"], val_triple["pooled"]["null_rms_mas"])

        # Verify symmetry: _scores adds positive Laplace variance to BOTH orbit and null, and falls back when train=None.
        pts = transit_normal_points(df_triple, clip_sigma=None).sort_values(["t", "transit_id"]).reset_index(drop=True)
        fold0 = val_triple["folds"][0]
        is_te = pts.transit_id.astype(str).isin(fold0["test_transit_ids"])
        te, tr = pts.loc[is_te], pts.loc[~is_te]
        sc_plug = validation._scores(te, fold0["orbit"], fold0["null"], True, train=None)
        sc_lap = validation._scores(te, fold0["orbit"], fold0["null"], True, train=tr)
        self.assertNotEqual(sc_lap["null_neg2loglik"], sc_plug["null_neg2loglik"])
        self.assertNotEqual(sc_lap["orbit_neg2loglik"], sc_plug["orbit_neg2loglik"])
        self.assertAlmostEqual(
            sc_lap["delta_log_score"], (sc_lap["null_neg2loglik"] - sc_lap["orbit_neg2loglik"]) / 2.0
        )

        # 2. Pure strong-jerk non-orbital dataset MUST NOT pass blocked_cv!
        df_jerk = df_triple.copy()
        j_mat = jerk_columns(df_jerk)
        coef_jerk = np.array([0.2, -0.3, 4.0, -8.0, 5.0, 1.2, -0.9, 2.5, -2.0], dtype=float)
        df_jerk["w"] = j_mat @ coef_jerk + rng.normal(0.0, 0.03, n)
        val_jerk = validate_orbit_prediction(df_jerk, acceleration=True, min_period=50.0, max_period=1500.0, top_k=3)
        self.assertNotEqual(val_jerk["status"], "PASS")

    @unittest.skipUnless(_BH001_ASTRO.is_file(), "requires local Gaia DR4 data/raw cache")
    def test_real_bh001_triple_passes_blocked_cv_with_laplace_variance(self) -> None:
        df_bh1 = load_epoch_astrometry(_BH001_ASTRO)
        val = validate_orbit_prediction(df_bh1, acceleration=True)
        self.assertEqual(val["status"], "PASS")
        self.assertGreater(val["pooled"]["worst_block_delta_log_score"], 0.0)
        self.assertLess(val["pooled"]["orbit_rms_mas"], val["pooled"]["null_rms_mas"])

    def test_joint_oos_cv_passes_high_eccentricity_sparse_periastron_and_rejects_noise(self) -> None:
        df_a, df_v, _ = _make_joint_synthetic(
            period=115.0, ecc=0.80, a0=0.85, inc=65.0, n_transits=46, n_rv=14, rv_noise=0.4, seed=55
        )
        joint = fit_joint_orbit(df_a, df_v, min_period=85.0, max_period=150.0, top_k=2, rv_top_k=1)
        rep = verify_discovery(df_a, joint, df_rv=df_v)
        oos = next(c for c in rep.checks if c.name == "oos_cv")
        self.assertEqual(oos.status, "PASS")
        self.assertTrue(oos.metrics.get("joint_oos_cv"))
        self.assertGreater(oos.metrics["oos_dchi2"], 20.0)
        self.assertLess(oos.metrics["oos_rms_ratio"], 0.85)
        self.assertLess(oos.metrics["oos_rv_rms_ratio"], 0.85)

        # Pure white noise (with no orbital signal) must fail joint oos_cv honestly.
        rng = np.random.default_rng(56)
        dt_noise = transit_normal_points(df_a, clip_sigma=None)
        dt_noise["w"] = single_star_columns(dt_noise) @ np.array([0.0, 0.0, 2.5, 4.0, -6.0]) + rng.normal(
            0.0, dt_noise["err"].values
        )
        rv_noise_df = df_v.copy()
        rv_noise_df["rv"] = -12.0 + rng.normal(0.0, rv_noise_df["rv_err"].values)
        chk_noise = check_oos_cv(dt_noise, replace(joint, jitter=0.0, rv_jitter_kms=0.0), df_rv=rv_noise_df)
        self.assertIn(chk_noise.status, ("FAIL", "ERROR"))


class TestQualificationAndWriterJointMethods(unittest.TestCase):
    def _joint_fixture(self, *, method: str, ess: float, accept: float) -> tuple[dict, dict, dict]:
        row, prov, cv = qualification_inputs()
        row["mode"] = "joint"
        prov["checks"][2]["status"] = "PASS"
        prov.update(rv_mask_valid=True, raw_rv_sha256="d" * 64)
        row["rv_mask"] = {"retained_sha256": "e" * 64}
        row["posterior"].update(method=method, ess=ess, acceptance_rate=accept)
        row["posterior"]["assumptions"]["rv_sha256"] = "e" * 64
        return row, prov, cv

    def test_marginalized_joint_samplers_qualify_and_render_and_enforce_strict_gates(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for method, accept, expected_phrase in (
                ("marginalized_joint_student_t_is", 1.0, "importance sampling"),
                ("marginalized_joint_demc", 0.25, "differential-evolution Markov chain Monte Carlo"),
                ("goodman_weare_mcmc", 0.30, "ensemble Markov chain Monte Carlo"),
            ):
                with self.subTest(method=method):
                    row, prov, cv = self._joint_fixture(method=method, ess=600.0, accept=accept)
                    q = qualify_candidate(row, provenance=prov, validation=cv)
                    self.assertEqual(q["status"], "READY", q["reasons"])

                    dossier = {
                        "schema_version": 1,
                        "source_id": row["source_id"],
                        "qualification": q,
                        "policy_version": q["policy_version"],
                        "candidate": row,
                        "provenance": prov,
                        "validation": cv,
                        "claim_scope": "Local orbit analysis only.",
                        "author": {"name": "Oddur Sigurdsson", "affiliation": "Serre AI"},
                        "references": [
                            {
                                "id": "gaia-dr4",
                                "title": "Gaia DR4 archive documentation",
                                "url": "https://gea.esac.esa.int/archive/documentation/GDR4/",
                            }
                        ],
                    }
                    out = render_dossier(
                        dossier,
                        root,
                        expected_sha256=dossier_sha256(dossier),
                        expected_source_id=row["source_id"],
                        expected_policy=POLICY_SHA256,
                    )
                    md = (Path(out["path"]) / "manuscript.md").read_text(encoding="utf-8")
                    self.assertIn(expected_phrase, md)

        # Gates remain strictly enforced: low ESS, wrong acceptance_rate, and non-joint methods are blocked.
        for bad_kwargs in (
            {"method": "marginalized_joint_student_t_is", "ess": 0.0, "accept": 1.0},
            {"method": "marginalized_joint_student_t_is", "ess": 49.9, "accept": 1.0},
            {"method": "marginalized_joint_student_t_is", "ess": 600.0, "accept": 0.5},
            {"method": "marginalized_joint_demc", "ess": 49.9, "accept": 0.25},
            {"method": "marginalized_joint_demc", "ess": 600.0, "accept": 1.0},
            {"method": "marginalized_joint_demc", "ess": 600.0, "accept": 0.0},
            {"method": "marginalized_student_t_is", "ess": 600.0, "accept": 1.0},
        ):
            with self.subTest(bad=bad_kwargs):
                row, prov, cv = self._joint_fixture(**bad_kwargs)
                q = qualify_candidate(row, provenance=prov, validation=cv)
                self.assertEqual(q["status"], "BLOCKED")
                self.assertIn("posterior", q["reasons"])


if __name__ == "__main__":
    unittest.main()
