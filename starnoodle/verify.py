"""Evidence-aware verification engine for Gaia DR4 astrometric and joint orbits."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

import numpy as np
import pandas as pd
from scipy.optimize import least_squares
from scipy.stats import kurtosis, shapiro

from starnoodle.solvers.astrometry import (
    DAYS_PER_YEAR,
    OrbitResult,
    OrbitWithAccelResult,
    _restore_observations,
    acceleration_columns,
    design,
    fit_orbit,
    linear_fit,
    make_varpro,
    single_star_columns,
    transit_normal_points,
)
from starnoodle.solvers.kepler import kepler_xy, thiele_innes
from starnoodle.solvers.radial_velocity import JointOrbitResult, radial_velocity_model
from starnoodle.sources.verify_catalogs import classify_blend_risk

# Gaia scanning-law precession (63.0 d) harmonics and Earth-orbit aliases.
STRICT_ALIAS_PERIODS = (31.5, 63.0)
WARN_ALIAS_PERIODS = (31.5, 63.0, 126.0, 189.0, 182.625, 365.25)

# Empirical Pecaut & Mamajek (2013/2022) single-star main-sequence CMD locus.
_MS_BPRP = np.array([0.00, 0.25, 0.50, 0.70, 0.85, 1.00, 1.25, 1.50, 1.80, 2.10, 2.40, 2.75, 3.10, 3.50], dtype=float)
_MS_MG = np.array([1.45, 2.35, 3.25, 4.10, 4.75, 5.45, 6.45, 7.35, 8.40, 9.45, 10.55, 11.70, 12.80, 14.00], dtype=float)


@dataclass
class VerificationCheck:
    """Single verification pillar outcome."""

    name: str
    label: str
    status: str  # PASS | WARN | FAIL | UNAVAILABLE | ERROR | NOT_APPLICABLE
    value: float | str | None
    threshold: str
    detail: str
    metrics: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class VerificationReport:
    """Verification outcomes and evidence coverage for a candidate."""

    overall_status: str  # PASS | WARN | FAIL
    n_pass: int
    n_warn: int
    n_fail: int
    checks: list[VerificationCheck]
    dark_exclusion: dict[str, Any] | None = None
    neighbor_blend: dict[str, Any] | None = None
    nss_status: dict[str, Any] | None = None
    multiwavelength: dict[str, Any] | None = None
    companion_class: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "overall_status": self.overall_status,
            "n_pass": self.n_pass,
            "n_warn": self.n_warn,
            "n_fail": self.n_fail,
            "n_unavailable": sum(c.status == "UNAVAILABLE" for c in self.checks),
            "n_error": sum(c.status == "ERROR" for c in self.checks),
            "n_not_applicable": sum(c.status == "NOT_APPLICABLE" for c in self.checks),
            "n_tested": self.n_pass + self.n_warn + self.n_fail,
            "coverage_status": "INCOMPLETE"
            if any(
                c.status in {"UNAVAILABLE", "ERROR"} or c.metrics.get("coverage_status") == "INCOMPLETE"
                for c in self.checks
            )
            else "COMPLETE",
            "checks": [c.to_dict() for c in self.checks],
            "dark_exclusion": self.dark_exclusion,
            "neighbor_blend": self.neighbor_blend,
            "nss_status": self.nss_status,
            "multiwavelength": self.multiwavelength,
            "companion_class": self.companion_class,
        }


def _max_phase_gap(t_yr: np.ndarray, period_d: float) -> float:
    if len(t_yr) < 2 or period_d <= 0:
        return 1.0
    phases = np.sort(((t_yr * DAYS_PER_YEAR) % period_d) / period_d)
    gaps = np.diff(np.concatenate([phases, [phases[0] + 1.0]]))
    return float(np.max(gaps))


def _model_matrices(dt: pd.DataFrame, result: OrbitResult) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    is_triple = isinstance(result, OrbitWithAccelResult)
    base = acceleration_columns(dt) if is_triple else single_star_columns(dt)
    w = dt["w"].values.astype(float)
    err = dt["err"].values.astype(float)
    sig = np.hypot(err, max(float(result.jitter), 0.0))
    mat_orb = design(dt, result.period, result.eccentricity, result.t_periastron, base=base)
    return base, mat_orb, w, sig


def check_scan_law_alias(
    period: float,
    phase_gap: float | None,
    *,
    rv_confirmed: bool = False,
    sb1_period: float | None = None,
) -> VerificationCheck:
    """Pillar 1: Gaia 63 d precession harmonics, 0.5/1 yr aliases, and phase coverage."""
    strict_dists = {p: abs(period - p) / p for p in STRICT_ALIAS_PERIODS}
    warn_dists = {p: abs(period - p) / p for p in WARN_ALIAS_PERIODS}
    nearest_p, min_frac = min(warn_dists.items(), key=lambda kv: kv[1])
    min_strict_p, min_strict_frac = min(strict_dists.items(), key=lambda kv: kv[1])
    gap = (
        float(phase_gap)
        if phase_gap is not None and not isinstance(phase_gap, bool) and np.isfinite(phase_gap)
        else None
    )

    sb1_match = sb1_period is not None and sb1_period > 0 and abs(period - sb1_period) / sb1_period < 0.02
    externally_confirmed = bool(rv_confirmed or sb1_match)

    if (min_strict_frac < 0.01 and not externally_confirmed) or (gap is not None and gap > 0.65):
        status = "FAIL"
    elif gap is None or min_frac < 0.03 or gap > 0.50:
        status = "WARN"
    else:
        status = "PASS"

    gap_detail = f"max phase gap {gap:.2f}" if gap is not None else "max phase gap unavailable"
    detail = f"Nearest alias {nearest_p:g} d ({100.0 * min_frac:.1f}% away); {gap_detail}" + (
        " [Gaia RV/SB1 support]" if externally_confirmed else ""
    )
    metrics: dict[str, Any] = {
        "min_alias_frac": round(min_frac, 5),
        "nearest_alias_d": float(nearest_p),
        "min_strict_alias_frac": round(min_strict_frac, 5),
        "nearest_strict_alias_d": float(min_strict_p),
        "max_phase_gap": round(gap, 4) if gap is not None else None,
        "gaia_rv_support": externally_confirmed,
        "independent_confirmation": False,
    }
    if gap is None:
        metrics["coverage_status"] = "INCOMPLETE"
    return VerificationCheck(
        name="scan_law_alias",
        label="Scan-Law Alias & Phase Coverage",
        status=status,
        value=round(min_frac, 4),
        threshold=">=1% from 31.5/63d, gap <=0.65",
        detail=detail,
        metrics=metrics,
    )


def check_original_scan_context(
    df_astro: pd.DataFrame, result: OrbitResult, *, clip_sigma: float | None = 3.0
) -> dict[str, Any]:
    """Retain upstream artifact evidence that sequential subtraction can hide."""
    try:
        points = transit_normal_points(df_astro, clip_sigma=clip_sigma)
        check = check_scan_angle_psf(points, result).to_dict()
    except (ValueError, KeyError, ArithmeticError, np.linalg.LinAlgError) as exc:
        check = {"status": "ERROR", "error_type": type(exc).__name__}
    return {**check, "scope": "original positions before primary subtraction", "automatic_veto": False}


def check_scan_angle_psf(
    dt: pd.DataFrame,
    result: OrbitResult,
    *,
    ipd_harmonic: float | None = None,
) -> VerificationCheck:
    """Pillar 2: Second- and third-harmonic scan-angle blend tests."""
    base, mat_orb, w, sig = _model_matrices(dt, result)
    err = dt["err"].values.astype(float)
    coef_orb, _ = linear_fit(mat_orb, w, err, result.jitter)
    model_orb = mat_orb @ coef_orb
    resid = w - model_orb
    orb_signal = model_orb - base @ coef_orb[: base.shape[1]]

    psi = dt["theta"].values.astype(float)
    scan2 = np.column_stack([np.cos(2.0 * psi), np.sin(2.0 * psi)])

    # Weighted regression of residuals on [cos(2*psi), sin(2*psi)].
    rw = resid / sig
    s2w = scan2 / sig[:, None]
    coef_r, *_ = np.linalg.lstsq(s2w, rw, rcond=None)
    chi2_res0 = float(rw @ rw)
    chi2_res2 = float(np.sum((rw - s2w @ coef_r) ** 2))
    dchi2_res_scan2 = max(0.0, chi2_res0 - chi2_res2)

    # Fraction of orbital signal explainable by pure scan-angle 2*psi modulation.
    ow = orb_signal / sig
    coef_o, *_ = np.linalg.lstsq(s2w, ow, rcond=None)
    denom_o = float(ow @ ow)
    r2_orb_scan2 = float(np.clip(1.0 - np.sum((ow - s2w @ coef_o) ** 2) / max(denom_o, 1e-12), 0.0, 1.0))

    # BIC comparison: Keplerian orbit (7 extra params) vs [base, cos(2*psi), sin(2*psi)] (2 extra params).
    m_blend = np.column_stack([base, scan2])
    coef_blend, _ = linear_fit(m_blend, w, err, result.jitter)
    chi2_blend = float(np.sum(((w - m_blend @ coef_blend) / sig) ** 2))
    n = len(w)
    dbic_vs_scan2 = (chi2_blend - chi2_res0) - 5.0 * float(np.log(max(n, 2)))

    # Gaia DR4 models marginally resolved centroid shifts with the third harmonic.
    scan3 = np.column_stack([np.cos(3.0 * psi), np.sin(3.0 * psi)])
    s3w = scan3 / sig[:, None]
    coef_r3, *_ = np.linalg.lstsq(s3w, rw, rcond=None)
    dchi2_res_scan3 = max(0.0, chi2_res0 - float(np.sum((rw - s3w @ coef_r3) ** 2)))
    m_blend3 = np.column_stack([base, scan3])
    coef_blend3, _ = linear_fit(m_blend3, w, err, result.jitter)
    chi2_blend3 = float(np.sum(((w - m_blend3 @ coef_blend3) / sig) ** 2))
    dbic_vs_scan3 = (chi2_blend3 - chi2_res0) - 5.0 * float(np.log(max(n, 2)))

    # Rayleigh scan-angle uniformity R_{2*psi} = |(1/N) * sum exp(i * 2 * psi_k)|.
    rayleigh_r2psi = float(np.abs(np.mean(np.exp(2j * psi)))) if len(psi) > 0 else 0.0

    ipd_val = float(ipd_harmonic) if ipd_harmonic is not None and np.isfinite(ipd_harmonic) else None
    if (
        min(dbic_vs_scan2, dbic_vs_scan3) < 15.0
        or max(dchi2_res_scan2, dchi2_res_scan3) > 15.0
        or rayleigh_r2psi >= 0.85
    ):
        status = "FAIL"
    elif (
        max(dchi2_res_scan2, dchi2_res_scan3) > 9.0
        or r2_orb_scan2 > 0.40
        or rayleigh_r2psi >= 0.70
        or (ipd_val is not None and ipd_val >= 0.10)
    ):
        status = "WARN"
    else:
        status = "PASS"

    detail = (
        f"dBIC(orb vs 2psi/3psi)={dbic_vs_scan2:+.1f}/{dbic_vs_scan3:+.1f}, "
        f"dchi2_res(2psi/3psi)={dchi2_res_scan2:.1f}/{dchi2_res_scan3:.1f}, "
        f"R2_orb={r2_orb_scan2:.2f}, R2psi={rayleigh_r2psi:.3f}"
        + (f", ipd_harm={ipd_val:.3f}" if ipd_val is not None else "")
    )
    return VerificationCheck(
        name="scan_angle_psf",
        label="Scan-Angle PSF Ellipticity & Coverage",
        status=status,
        value=round(min(dbic_vs_scan2, dbic_vs_scan3), 2),
        threshold="Both harmonics: dBIC >= 15, dchi2_res <= 15; R2psi < 0.85",
        detail=detail,
        metrics={
            "dbic_vs_scan3": round(dbic_vs_scan3, 3),
            "dchi2_res_scan3": round(dchi2_res_scan3, 3),
            "dbic_vs_scan2": round(dbic_vs_scan2, 3),
            "dchi2_res_scan2": round(dchi2_res_scan2, 3),
            "r2_orb_scan2": round(r2_orb_scan2, 4),
            "rayleigh_r2psi": round(rayleigh_r2psi, 4),
            "ipd_harmonic": round(ipd_val, 4) if ipd_val is not None else None,
        },
    )


def _varpro_train_and_eval(
    train: pd.DataFrame,
    test: pd.DataFrame,
    result: OrbitResult,
) -> tuple[float, float, np.ndarray, np.ndarray]:
    """Warm-start variable-projection fit on train fold; evaluate against base null on test fold."""
    is_triple = isinstance(result, OrbitWithAccelResult)
    base_tr = acceleration_columns(train) if is_triple else single_star_columns(train)
    base_te = acceleration_columns(test) if is_triple else single_star_columns(test)

    w_tr = train["w"].values.astype(float)
    err_tr = train["err"].values.astype(float)

    w_te = test["w"].values.astype(float)
    err_te = test["err"].values.astype(float)
    sig_te = np.hypot(err_te, max(float(result.jitter), 0.0))

    # Null model fit on train, evaluated on test.
    coef_null, _ = linear_fit(base_tr, w_tr, err_tr, result.jitter)
    res_null_te = w_te - base_te @ coef_null
    chi2_null_te = float(np.sum((res_null_te / sig_te) ** 2))

    # Warm-start Keplerian nonlinear fit on train fold.
    p0 = float(result.period)
    e0 = float(np.clip(result.eccentricity, 0.0, 0.985))
    tp0 = float(result.t_periastron)
    p_lo = max(2.0, 0.7 * p0)
    p_hi = max(p_lo + 1.0, 1.3 * p0)

    sin_tr, cos_tr = np.sin(train["theta"].values), np.cos(train["theta"].values)
    t_tr_d = train["t"].values * DAYS_PER_YEAR
    resid_fn, jac_fn = make_varpro(base_tr, sin_tr, cos_tr, t_tr_d, w_tr, err_tr, result.jitter)

    lo3 = np.array([p_lo, 0.0, tp0 - 0.6 * p0], dtype=float)
    hi3 = np.array([p_hi, 0.99, tp0 + 0.6 * p0], dtype=float)
    x0 = np.clip(np.array([p0, e0, tp0], dtype=float), lo3, hi3)
    opt = least_squares(
        resid_fn,
        x0=x0,
        jac=jac_fn,
        bounds=(lo3, hi3),
        x_scale="jac",
        max_nfev=200,
    )
    if not opt.success or not np.all(np.isfinite(opt.x)):
        raise ValueError("conditional training orbit did not converge")
    pf, ef, tpf = float(opt.x[0]), float(opt.x[1]), float(opt.x[2])

    mat_tr = design(train, pf, ef, tpf, base=base_tr, sin_th=sin_tr, cos_th=cos_tr, t_days=t_tr_d)
    coef_orb, _ = linear_fit(mat_tr, w_tr, err_tr, result.jitter)
    mat_te = design(test, pf, ef, tpf, base=base_te)
    res_orb_te = w_te - mat_te @ coef_orb
    chi2_orb_te = float(np.sum((res_orb_te / sig_te) ** 2))
    return chi2_null_te, chi2_orb_te, res_null_te, res_orb_te


def _joint_train_and_eval(
    astro_tr: pd.DataFrame,
    astro_te: pd.DataFrame,
    rv_tr: pd.DataFrame,
    rv_te: pd.DataFrame,
    result: JointOrbitResult,
) -> tuple[float, float, float, float, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Warm-start joint astro+RV fit on train fold; evaluate against null on test fold."""
    base_tr = single_star_columns(astro_tr)
    base_te = single_star_columns(astro_te)

    w_tr = astro_tr["w"].values.astype(float)
    err_tr = astro_tr["err"].values.astype(float)
    sig_a_tr = np.hypot(err_tr, max(float(result.jitter), 0.0))
    sin_tr, cos_tr = np.sin(astro_tr["theta"].values), np.cos(astro_tr["theta"].values)
    t_a_tr = astro_tr["t"].values.astype(float) * DAYS_PER_YEAR

    w_te = astro_te["w"].values.astype(float)
    err_te = astro_te["err"].values.astype(float)
    sig_a_te = np.hypot(err_te, max(float(result.jitter), 0.0))
    sin_te, cos_te = np.sin(astro_te["theta"].values), np.cos(astro_te["theta"].values)
    t_a_te = astro_te["t"].values.astype(float) * DAYS_PER_YEAR

    t_v_tr = rv_tr["t"].values.astype(float) * DAYS_PER_YEAR
    v_tr = rv_tr["rv"].values.astype(float)
    sig_v_tr = np.hypot(rv_tr["rv_err"].values.astype(float), max(float(result.rv_jitter_kms), 0.0))

    t_v_te = rv_te["t"].values.astype(float) * DAYS_PER_YEAR
    v_te = rv_te["rv"].values.astype(float)
    sig_v_te = np.hypot(rv_te["rv_err"].values.astype(float), max(float(result.rv_jitter_kms), 0.0))

    # Null models fit on train, evaluated on test.
    coef_null_a, _ = linear_fit(base_tr, w_tr, err_tr, result.jitter)
    res_null_a_te = w_te - base_te @ coef_null_a
    chi2_null_a_te = float(np.sum((res_null_a_te / sig_a_te) ** 2))

    iv_v_tr = 1.0 / (sig_v_tr**2)
    gamma_null = float(np.sum(iv_v_tr * v_tr) / np.sum(iv_v_tr))
    res_null_v_te = v_te - gamma_null
    chi2_null_v_te = float(np.sum((res_null_v_te / sig_v_te) ** 2))

    p0 = float(result.period)
    e0 = float(np.clip(result.eccentricity, 0.0, 0.985))
    tp0 = float(result.t_periastron)
    p_lo = max(2.0, 0.7 * p0)
    p_hi = max(p_lo + 1.0, 1.3 * p0)

    # Project out the 6 linear parameters (da, dd, pma, pmd, gamma, a0 > 1e-6) during the fold refit.
    b4_w = base_tr[:, [0, 1, 3, 4]] / sig_a_tr[:, None]
    f_w = base_tr[:, 2] / sig_a_tr
    y_w = w_tr / sig_a_tr
    q4, _ = np.linalg.qr(b4_w, mode="reduced")
    y_perp = y_w - q4 @ (q4.T @ y_w)
    f_perp = f_w - q4 @ (q4.T @ f_w)

    e_v = 1.0 / sig_v_tr
    q_v = e_v / float(np.linalg.norm(e_v))
    yv_w = v_tr / sig_v_tr
    yv_perp = yv_w - float(q_v @ yv_w) * q_v

    lo7 = np.array([p_lo, 0.0, tp0 - 0.6 * p0, 1e-4, 0.0, -np.inf, -np.inf], dtype=float)
    hi7 = np.array([p_hi, 0.99, tp0 + 0.6 * p0, np.inf, np.pi, np.inf, np.inf], dtype=float)
    p0_7 = np.clip(
        np.array(
            [
                p0,
                e0,
                tp0,
                float(result.parallax),
                float(np.radians(result.inclination)),
                float(np.radians(result.arg_periastron)),
                float(np.radians(result.pos_ascending_node)),
            ],
            dtype=float,
        ),
        lo7,
        hi7,
    )

    def _unit_vectors(phi: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        per, ecc, tp, plx, inc_r, wr, or_ = phi
        aa, bb, ff, gg = thiele_innes(1.0, np.degrees(inc_r), np.degrees(wr), np.degrees(or_))
        xx, yy = kepler_xy(t_a_tr, per, ecc, tp)
        u_w = ((bb * xx + gg * yy) * sin_tr + (aa * xx + ff * yy) * cos_tr) / sig_a_tr
        u_perp = u_w - q4 @ (q4.T @ u_w)
        u_v = radial_velocity_model(t_v_tr, per, ecc, tp, plx, 1.0, np.degrees(inc_r), np.degrees(wr), 0.0) / sig_v_tr
        uv_perp = u_v - float(q_v @ u_v) * q_v
        return u_w, u_perp, u_v, uv_perp

    def _res7(phi: np.ndarray) -> np.ndarray:
        _, u_perp, _, uv_perp = _unit_vectors(phi)
        r_a0 = y_perp - float(phi[3]) * f_perp
        denom = float(u_perp @ u_perp + uv_perp @ uv_perp)
        a0 = max(float(u_perp @ r_a0 + uv_perp @ yv_perp) / max(denom, 1e-30), 1e-6)
        return np.concatenate([r_a0 - a0 * u_perp, yv_perp - a0 * uv_perp])

    opt = least_squares(_res7, p0_7, bounds=(lo7, hi7), x_scale="jac", ftol=1e-4, xtol=1e-4, max_nfev=200)
    if not opt.success or not np.all(np.isfinite(opt.x)):
        raise ValueError("conditional joint training orbit did not converge")

    per, ecc, tp, plx, inc_r, wr, or_ = opt.x
    u_w, u_perp, u_v, uv_perp = _unit_vectors(opt.x)
    r_a0 = y_perp - float(plx) * f_perp
    denom = float(u_perp @ u_perp + uv_perp @ uv_perp)
    a0 = max(float(u_perp @ r_a0 + uv_perp @ yv_perp) / max(denom, 1e-30), 1e-6)
    c4, *_ = np.linalg.lstsq(b4_w, y_w - float(plx) * f_w - a0 * u_w, rcond=None)
    gam = float(e_v @ (yv_w - a0 * u_v)) / float(e_v @ e_v)

    aa, bb, ff, gg = thiele_innes(a0, np.degrees(inc_r), np.degrees(wr), np.degrees(or_))
    xx_te, yy_te = kepler_xy(t_a_te, per, ecc, tp)
    w_mod_te = (
        base_te @ np.array([float(c4[0]), float(c4[1]), float(plx), float(c4[2]), float(c4[3])])
        + (bb * xx_te + gg * yy_te) * sin_te
        + (aa * xx_te + ff * yy_te) * cos_te
    )
    v_mod_te = radial_velocity_model(t_v_te, per, ecc, tp, float(plx), a0, np.degrees(inc_r), np.degrees(wr), gam)
    res_orb_a_te = w_te - w_mod_te
    res_orb_v_te = v_te - v_mod_te
    chi2_orb_a_te = float(np.sum((res_orb_a_te / sig_a_te) ** 2))
    chi2_orb_v_te = float(np.sum((res_orb_v_te / sig_v_te) ** 2))
    return (
        chi2_null_a_te,
        chi2_orb_a_te,
        chi2_null_v_te,
        chi2_orb_v_te,
        res_null_a_te,
        res_orb_a_te,
        res_null_v_te,
        res_orb_v_te,
    )


def check_oos_cv(
    dt: pd.DataFrame,
    result: OrbitResult,
    *,
    df_rv: pd.DataFrame | None = None,
) -> VerificationCheck:
    """Pillar 3: Conditional odd/even diagnostic using full-fit initialization and noise."""
    dt_sorted = dt.sort_values("t").reset_index(drop=True)
    if len(dt_sorted) < 24:
        return VerificationCheck(
            name="oos_cv",
            label="Conditional odd/even check",
            status="WARN",
            value=None,
            threshold="oos_dchi2 >= 20, rms_ratio <= 0.85",
            detail=f"Only {len(dt_sorted)} transits; odd/even CV under-sampled",
            metrics={"n_transits": len(dt_sorted), "coverage_status": "INCOMPLETE"},
        )

    even = dt_sorted.iloc[0::2].reset_index(drop=True)
    odd = dt_sorted.iloc[1::2].reset_index(drop=True)
    use_joint = isinstance(result, JointOrbitResult) and df_rv is not None and len(df_rv) >= 4
    extra_metrics: dict[str, Any] = {}

    try:
        if use_joint:
            assert isinstance(result, JointOrbitResult) and df_rv is not None
            rv_sorted = df_rv.sort_values("t").reset_index(drop=True)
            rv_even = rv_sorted.iloc[0::2].reset_index(drop=True)
            rv_odd = rv_sorted.iloc[1::2].reset_index(drop=True)
            c_na1, c_oa1, c_nv1, c_ov1, r_null_1, r_orb_1, rv_null_1, rv_orb_1 = _joint_train_and_eval(
                even, odd, rv_even, rv_odd, result
            )
            c_na2, c_oa2, c_nv2, c_ov2, r_null_2, r_orb_2, rv_null_2, rv_orb_2 = _joint_train_and_eval(
                odd, even, rv_odd, rv_even, result
            )
            oos_astro_dchi2 = (c_na1 - c_oa1) + (c_na2 - c_oa2)
            oos_rv_dchi2 = (c_nv1 - c_ov1) + (c_nv2 - c_ov2)
            oos_dchi2 = oos_astro_dchi2 + oos_rv_dchi2
            rv_rms_null = float(np.sqrt(np.mean(np.concatenate([rv_null_1, rv_null_2]) ** 2)))
            rv_rms_orb = float(np.sqrt(np.mean(np.concatenate([rv_orb_1, rv_orb_2]) ** 2)))
            extra_metrics = {
                "joint_oos_cv": True,
                "oos_astro_dchi2": round(oos_astro_dchi2, 2),
                "oos_rv_dchi2": round(oos_rv_dchi2, 2),
                "oos_rv_rms_null_kms": round(rv_rms_null, 4),
                "oos_rv_rms_orb_kms": round(rv_rms_orb, 4),
                "oos_rv_rms_ratio": round(rv_rms_orb / max(rv_rms_null, 1e-12), 4),
            }
        else:
            c_null_1, c_orb_1, r_null_1, r_orb_1 = _varpro_train_and_eval(even, odd, result)
            c_null_2, c_orb_2, r_null_2, r_orb_2 = _varpro_train_and_eval(odd, even, result)
            oos_dchi2 = (c_null_1 - c_orb_1) + (c_null_2 - c_orb_2)
    except (ValueError, RuntimeError, ArithmeticError, np.linalg.LinAlgError) as exc:
        return VerificationCheck(
            "oos_cv",
            "Conditional odd/even check",
            "ERROR",
            None,
            "both training fits must converge",
            type(exc).__name__,
            {"coverage_status": "INCOMPLETE", "independent_confirmation": False},
        )

    rms_null = float(np.sqrt(np.mean(np.concatenate([r_null_1, r_null_2]) ** 2)))
    rms_orb = float(np.sqrt(np.mean(np.concatenate([r_orb_1, r_orb_2]) ** 2)))
    oos_rms_ratio = rms_orb / max(rms_null, 1e-12)

    if oos_dchi2 >= 20.0 and oos_rms_ratio <= 0.85:
        status = "PASS"
    elif oos_dchi2 >= 5.0 and oos_rms_ratio <= 0.95:
        status = "WARN"
    else:
        status = "FAIL"

    return VerificationCheck(
        name="oos_cv",
        label="Conditional odd/even check",
        status=status,
        value=round(oos_dchi2, 1),
        threshold="oos_dchi2 >= 20, rms_ratio <= 0.85",
        detail=f"Held-out dchi2={oos_dchi2:+.1f}, OOS RMS ratio={oos_rms_ratio:.3f}",
        metrics={
            "scope": "Conditional on full-fit period window, jitter and retained observations",
            "independent_confirmation": False,
            "oos_dchi2": round(oos_dchi2, 2),
            "oos_rms_ratio": round(oos_rms_ratio, 4),
            "oos_rms_null_mas": round(rms_null, 4),
            "oos_rms_orb_mas": round(rms_orb, 4),
            **extra_metrics,
        },
    )


def check_residual_diagnostics(dt: pd.DataFrame, result: OrbitResult) -> VerificationCheck:
    """Pillar 4: Residual normality (Shapiro-Wilk, kurtosis) and Durbin-Watson autocorrelation."""
    dt_sorted = dt.sort_values("t").reset_index(drop=True)
    _, mat_orb, w, sig = _model_matrices(dt_sorted, result)
    err = dt_sorted["err"].values.astype(float)
    coef_orb, _ = linear_fit(mat_orb, w, err, result.jitter)
    z = (w - mat_orb @ coef_orb) / sig

    if 3 <= len(z) <= 5000 and float(np.std(z)) > 1e-12:
        raw_sw_p = float(shapiro(z).pvalue)
        sw_p = raw_sw_p if np.isfinite(raw_sw_p) else 1.0
    else:
        sw_p = 1.0
    if len(z) >= 4 and float(np.std(z)) > 1e-12:
        raw_kurt = float(kurtosis(z, fisher=True))
        kurt = raw_kurt if np.isfinite(raw_kurt) else 0.0
    else:
        kurt = 0.0
    denom = float(np.sum(z**2))
    dw = float(np.sum(np.diff(z) ** 2) / max(denom, 1e-12)) if len(z) >= 3 else 2.0
    if len(z) >= 3 and np.std(z[:-1]) > 1e-12 and np.std(z[1:]) > 1e-12:
        lag1 = float(np.corrcoef(z[:-1], z[1:])[0, 1])
    else:
        lag1 = 0.0

    if dw < 1.30 or dw > 2.75 or lag1 > 0.35:
        status = "FAIL"
    elif dw < 1.50 or dw > 2.60 or sw_p < 0.01 or abs(kurt) > 3.0:
        status = "WARN"
    else:
        status = "PASS"

    return VerificationCheck(
        name="residual_diagnostics",
        label="Residual Normality & Autocorrelation",
        status=status,
        value=round(dw, 3),
        threshold="1.30 <= DW <= 2.75, lag1 <= 0.35",
        detail=f"DW={dw:.2f}, lag1={lag1:+.2f}, Shapiro p={sw_p:.3f}, kurt={kurt:+.2f}",
        metrics={
            "durbin_watson": round(dw, 4),
            "lag1_autocorr": round(lag1, 4),
            "shapiro_p": round(sw_p, 5),
            "excess_kurtosis": round(kurt, 4),
        },
    )


def compute_dark_companion_exclusion(
    result: OrbitResult,
    *,
    m1: float | None = None,
    m2_dyn: float | None = None,
    dilution_ratio: float | None = None,
    logg: float | None = None,
    e_sb1: float | None = None,
) -> dict[str, Any] | None:
    """Compute MS single-star and equal-mass inner-binary luminosity exclusion sigmas from SB1 dilution."""
    if (
        dilution_ratio is None
        or m1 is None
        or m2_dyn is None
        or not (np.isfinite(dilution_ratio) and np.isfinite(m1) and np.isfinite(m2_dyn))
        or m1 <= 0.0
        or m2_dyn <= 0.0
        or dilution_ratio <= 0.0
    ):
        return None

    rel_a0 = float(result.semi_major_axis_error) / max(float(result.semi_major_axis), 1e-9)
    rel_plx = float(result.parallax_error) / max(float(result.parallax), 1e-9)
    sigma_dil = float(dilution_ratio) * float(np.hypot(rel_a0, rel_plx))

    q = float(m2_dyn) / float(m1)
    alpha = 3.5
    l_single = q**alpha
    dil_single = abs(1.0 - l_single / q) / (1.0 + l_single)
    l_binary = 2.0 * (0.5 * q) ** alpha
    dil_binary = abs(1.0 - l_binary / q) / (1.0 + l_binary)

    dark_sigma_single = (float(dilution_ratio) - dil_single) / max(sigma_dil, 1e-9)
    dark_sigma_binary = (float(dilution_ratio) - dil_binary) / max(sigma_dil, 1e-9)

    logg_f = _opt_float(logg)
    evolved_giant_host = bool(logg_f is not None and logg_f < 3.8)
    e_sb1_f = _opt_float(e_sb1)
    e_astro_sb1_delta = abs(float(result.eccentricity) - e_sb1_f) if e_sb1_f is not None else None
    eccentricity_discrepancy = bool(e_astro_sb1_delta is not None and e_astro_sb1_delta > 0.35)

    dark_rejection_reason: str | None = None
    if evolved_giant_host:
        dark_rejection_reason = "evolved_giant_host"
    elif eccentricity_discrepancy:
        dark_rejection_reason = "eccentricity_discrepancy_pending_rv"

    is_dark_compact = bool(
        (m2_dyn > m1 or result.mass_function >= 0.35)
        and float(dilution_ratio) >= 0.85
        and dark_sigma_single >= 5.0
        and dark_sigma_binary >= 3.0
        and logg_f is not None
        and not evolved_giant_host
        and not eccentricity_discrepancy
    )

    return {
        "coverage_status": "COMPLETE" if logg_f is not None else "INCOMPLETE",
        "dilution_ratio": round(float(dilution_ratio), 4),
        "sigma_dilution": round(sigma_dil, 4),
        "mass_ratio_q": round(q, 4),
        "expected_dil_single_ms": round(dil_single, 4),
        "expected_dil_binary_ms": round(dil_binary, 4),
        "dark_sigma_single": round(dark_sigma_single, 2),
        "dark_sigma_binary": round(dark_sigma_binary, 2),
        "logg_gspphot": round(logg_f, 3) if logg_f is not None else None,
        "evolved_giant_host": evolved_giant_host,
        "e_astro_sb1_delta": round(e_astro_sb1_delta, 4) if e_astro_sb1_delta is not None else None,
        "eccentricity_discrepancy": eccentricity_discrepancy,
        "dark_rejection_reason": dark_rejection_reason,
        "is_dark_compact": is_dark_compact,
    }


def check_dark_companion_exclusion(
    result: OrbitResult,
    *,
    m1: float | None = None,
    m2_dyn: float | None = None,
    dilution_ratio: float | None = None,
    logg: float | None = None,
    e_sb1: float | None = None,
) -> tuple[VerificationCheck, dict[str, Any] | None]:
    """Pillar 5: Dark-companion luminosity exclusion via astrometric/SB1 photocentric dilution."""
    excl = compute_dark_companion_exclusion(
        result,
        m1=m1,
        m2_dyn=m2_dyn,
        dilution_ratio=dilution_ratio,
        logg=logg,
        e_sb1=e_sb1,
    )
    if excl is None:
        return (
            VerificationCheck(
                name="dark_companion_exclusion",
                label="Photometric Dilution & Dark Exclusion",
                status="UNAVAILABLE",
                value="N/A",
                threshold="single >= 5s, binary >= 3s, dil >= 0.85, logg >= 3.8",
                detail="No SB1 dilution ratio available; mass inferred from astrometry/RV",
                metrics={},
            ),
            None,
        )

    s1 = excl["dark_sigma_single"]
    s2 = excl["dark_sigma_binary"]
    status = "WARN" if excl["eccentricity_discrepancy"] or excl["coverage_status"] == "INCOMPLETE" else "PASS"
    if excl["is_dark_compact"]:
        detail = (
            f"Dark compact candidate: dil={excl['dilution_ratio']:.3f}+/-{excl['sigma_dilution']:.3f} "
            f"excludes MS star at {s1:+.1f}s and equal-mass MS binary at {s2:+.1f}s"
        )
    elif excl["evolved_giant_host"]:
        detail = (
            f"Evolved giant host (logg={excl['logg_gspphot']:.2f} < 3.8): "
            f"dil={excl['dilution_ratio']:.3f} consistent with MS companion outshone by giant"
        )
    elif excl["eccentricity_discrepancy"]:
        detail = (
            f"Unresolved eccentricity discrepancy |e_astro - e_sb1|={excl['e_astro_sb1_delta']:.3f} > 0.35 "
            f"(dil={excl['dilution_ratio']:.3f}; held pending epoch-RV confirmation)"
        )
    else:
        detail = (
            f"dil={excl['dilution_ratio']:.3f}+/-{excl['sigma_dilution']:.3f} "
            f"(single MS {s1:+.1f}s, binary MS {s2:+.1f}s; consistent with luminous/triple companion)"
        )
    return (
        VerificationCheck(
            name="dark_companion_exclusion",
            label="Photometric Dilution & Dark Exclusion",
            status=status,
            value=round(s1, 2),
            threshold="single >= 5s, binary >= 3s, dil >= 0.85, logg >= 3.8",
            detail=detail,
            metrics=excl,
        ),
        excl,
    )


def check_neighbor_and_nss(
    neighbor_data: dict[str, Any] | None = None,
    nss_data: dict[str, Any] | None = None,
) -> tuple[VerificationCheck, dict[str, Any] | None, dict[str, Any] | None]:
    """Pillar 6: Gaia 10-arcsec neighbor blend risk and full DR4 NSS publication status."""
    nb_out = dict(neighbor_data) if isinstance(neighbor_data, dict) else None
    nss_out = dict(nss_data) if isinstance(nss_data, dict) else None

    if not nb_out or nb_out.get("error_type"):
        risk = "UNKNOWN"
        status = "ERROR" if nb_out and nb_out.get("error_type") else "UNAVAILABLE"
        nb_detail = "Neighbor cone search not yet cached"
    else:
        neighbors = nb_out.get("neighbors") or []
        risk = str(nb_out.get("blend_risk") or classify_blend_risk(neighbors)).upper()
        nb_out["blend_risk"] = risk
        if risk == "UNKNOWN":
            status = "UNAVAILABLE"
        elif risk == "HIGH":
            status = "FAIL"
        elif risk == "MODERATE":
            status = "WARN"
        else:
            status = "PASS"
        n_nb = int(nb_out.get("n_neighbors", len(neighbors)))
        nearest = nb_out.get("nearest_sep_arcsec")
        dg = nb_out.get("nearest_delta_g")
        if n_nb == 0 or nearest is None:
            nb_detail = '0 Gaia neighbors within 10"'
        else:
            dg_str = f"dG={float(dg):+.2f}" if dg is not None else "dG=n/a"
            nb_detail = f'{n_nb} neighbor(s) <10" (nearest {float(nearest):.2f}", {dg_str}, risk={risk})'

    if risk == "UNKNOWN":
        nb_detail = "Neighbor search unavailable"
    pub_status = str(nss_out.get("publication_status", "UNKNOWN")) if nss_out else "UNKNOWN"
    nss_complete = bool(nss_out and nss_out.get("coverage_status") == "COMPLETE")
    if (pub_status == "VIM_FLAGGED" or not nss_complete) and status == "PASS":
        status = "WARN"

    return (
        VerificationCheck(
            name="neighbor_and_nss",
            label="Gaia Neighbor Blend & NSS Status",
            status=status,
            value=risk,
            threshold='No neighbor <2" (dG<4) or <1"',
            detail=f"{nb_detail}; NSS={pub_status}",
            metrics={
                "blend_risk": risk,
                "publication_status": pub_status,
                "coverage_status": "COMPLETE" if nss_complete and risk != "UNKNOWN" else "INCOMPLETE",
                "n_neighbors": int(nb_out.get("n_neighbors", len(nb_out.get("neighbors") or []))) if nb_out else None,
                "nearest_sep_arcsec": nb_out.get("nearest_sep_arcsec") if nb_out else None,
                "nearest_delta_g": nb_out.get("nearest_delta_g") if nb_out else None,
            },
        ),
        nb_out,
        nss_out,
    )


def check_loto_and_posterior(
    loto_max_sigma: float | None,
    alias_dbic: float | None,
    *,
    ess: float | None = None,
) -> VerificationCheck:
    """Pillar 7: Leave-one-transit-out stability, periodogram alias clearance, and posterior ESS."""
    loto = float(loto_max_sigma) if loto_max_sigma is not None and np.isfinite(loto_max_sigma) else None
    alias = float(alias_dbic) if alias_dbic is not None and np.isfinite(alias_dbic) else None
    ess_f = float(ess) if ess is not None and np.isfinite(ess) else None

    if (
        (loto is not None and loto > 2.5)
        or (ess_f is not None and ess_f < 20.0)
        or (alias is not None and alias < 10.0)
    ):
        status = "FAIL"
    elif (loto is not None and loto > 1.5) or (ess_f is not None and ess_f < 50.0):
        status = "WARN"
    else:
        status = "PASS"

    parts = []
    if loto is not None:
        parts.append(f"LOTO={loto:.2f}s")
    if alias is not None:
        parts.append(f"alias_dBIC={alias:+.1f}")
    if ess_f is not None:
        parts.append(f"ESS={ess_f:.1f}")
    missing = [name for name, value in (("LOTO", loto), ("alias", alias), ("ESS", ess_f)) if value is None]
    if not parts:
        status = "UNAVAILABLE"
    elif missing and status == "PASS":
        status = "WARN"
    detail = ", ".join(parts) if parts else "No LOTO/ESS diagnostics supplied"
    if missing:
        detail += "; unavailable: " + ", ".join(missing)

    return VerificationCheck(
        name="loto_and_posterior",
        label="LOTO Stability & Posterior Convergence",
        status=status,
        value=round(loto, 3) if loto is not None else None,
        threshold="LOTO <= 2.5s, alias_dBIC >= 10, ESS >= 20",
        detail=detail,
        metrics={
            "coverage_status": "INCOMPLETE" if missing else "COMPLETE",
            "loto_max_sigma": round(loto, 4) if loto is not None else None,
            "alias_dbic": round(alias, 2) if alias is not None else None,
            "ess": round(ess_f, 1) if ess_f is not None else None,
        },
    )


def _opt_float(val: Any) -> float | None:
    if val is None:
        return None
    try:
        f = float(val)
    except (TypeError, ValueError):
        return None
    return f if np.isfinite(f) else None


def check_multiwavelength_sed_var(
    mw_data: dict[str, Any] | None = None,
    *,
    bp_rp: float | None = None,
    classification: str | None = None,
) -> tuple[VerificationCheck, dict[str, Any] | None]:
    """Pillar 8: Multi-wavelength UV/IR SED excess, X-ray, eclipsing binary, and archival RV check."""
    if not isinstance(mw_data, dict) or not mw_data or mw_data.get("error_type"):
        return (
            VerificationCheck(
                name="multiwavelength_sed_var",
                label="Multi-Wavelength SED & Variability",
                status="ERROR" if isinstance(mw_data, dict) and mw_data.get("error_type") else "UNAVAILABLE",
                value="no_data",
                threshold="No EB on dark cand; no UV/IR/X-ray anomaly",
                detail="No multi-wavelength archive data cached",
                metrics={},
            ),
            None,
        )

    uv = mw_data.get("uv") or {}
    ir = mw_data.get("ir") or {}
    xray = mw_data.get("xray") or {}
    var = mw_data.get("variability") or {}
    spec = mw_data.get("spectroscopy") or {}

    bp_rp_f = _opt_float(bp_rp if bp_rp is not None else mw_data.get("bp_rp"))
    w1_mag = _opt_float(ir.get("w1_mag"))
    w2_mag = _opt_float(ir.get("w2_mag"))
    w1_w2 = _opt_float(ir.get("w1_minus_w2"))
    w2_w3 = _opt_float(ir.get("w2_minus_w3"))
    g_k = _opt_float(ir.get("g_minus_k"))
    j_k = _opt_float(ir.get("j_minus_k"))

    # AllWISE saturation guard: W1 < 8.0 or W2 < 7.0 saturates on naked-eye stars.
    wise_unsaturated = w1_mag is not None and w2_mag is not None and w1_mag >= 8.0 and w2_mag >= 7.0
    ir_excess = bool(
        wise_unsaturated and ((w1_w2 is not None and w1_w2 > 0.20) or (w2_w3 is not None and w2_w3 > 0.50))
    )

    excess_gk: float | None = None
    optical_ir_blend = False
    if g_k is not None and bp_rp_f is not None and 0.3 <= bp_rp_f <= 2.0:
        expected_gk = 1.85 * bp_rp_f - 0.05
        excess_gk = g_k - expected_gk
        optical_ir_blend = excess_gk > 0.60

    galex_matched = bool(uv.get("galex_matched"))
    fuv_nuv = _opt_float(uv.get("fuv_minus_nuv"))
    nuv_g = _opt_float(uv.get("nuv_minus_g"))
    uv_excess = bool(
        galex_matched
        and (
            (fuv_nuv is not None and fuv_nuv < 1.0)
            or (nuv_g is not None and bp_rp_f is not None and bp_rp_f > 0.6 and nuv_g < 2.5)
        )
    )

    xray_detected = bool(xray.get("matched"))
    is_eb = bool(var.get("is_eclipsing_binary"))
    sb9_matched = bool(spec.get("sb9_matched"))

    if is_eb and classification == "dark_compact_candidate":
        status = "FAIL"
    elif is_eb or xray_detected or ir_excess or optical_ir_blend or uv_excess:
        status = "WARN"
    else:
        status = "PASS"

    if is_eb:
        sed_interp = "eclipsing_binary_detected"
    elif uv_excess:
        sed_interp = "uv_excess_hot_wd_candidate"
    elif optical_ir_blend or ir_excess:
        sed_interp = "optical_ir_blend_excess"
    elif xray_detected:
        sed_interp = "xray_active_binary"
    elif classification == "dark_compact_candidate":
        sed_interp = "clean_photosphere_dark_consistent"
    else:
        sed_interp = "clean_photosphere"

    mw_out = dict(mw_data)
    errors = mw_data.get("errors") or {}
    failed_catalogs = sorted(errors) if isinstance(errors, dict) else []
    queried = mw_data.get("catalogs_queried") or []
    incomplete = bool(failed_catalogs) or not queried
    if incomplete and status == "PASS":
        status = "ERROR" if failed_catalogs and (not queried or set(queried) <= set(failed_catalogs)) else "WARN"
        sed_interp = "incomplete_archive_coverage"
    mw_out["errors"] = dict.fromkeys(failed_catalogs, "query_failed")
    mw_out["coverage_status"] = "INCOMPLETE" if incomplete else "COMPLETE"
    mw_out["sed_interpretation"] = sed_interp
    mw_out["flags"] = {
        "coverage_status": mw_out["coverage_status"],
        "failed_catalogs": failed_catalogs,
        "wise_unsaturated": wise_unsaturated,
        "ir_excess": ir_excess,
        "optical_ir_blend": optical_ir_blend,
        "excess_gk": round(excess_gk, 3) if excess_gk is not None else None,
        "uv_excess": uv_excess,
        "xray_detected": xray_detected,
        "is_eclipsing_binary": is_eb,
        "sb9_matched": sb9_matched,
    }

    parts = [sed_interp]
    if j_k is not None:
        parts.append(f"J-Ks={j_k:+.2f}")
    if w1_w2 is not None:
        parts.append(f"W1-W2={w1_w2:+.3f}" + ("" if wise_unsaturated else " (sat)"))
    if excess_gk is not None:
        parts.append(f"d(G-Ks)={excess_gk:+.2f}")
    if xray_detected:
        parts.append(f"X-ray={xray.get('catalog') or 'yes'}")
    if is_eb:
        parts.append(f"EB={var.get('asassn_type') or 'TESS'}")
    if sb9_matched:
        parts.append("SB9")

    return (
        VerificationCheck(
            name="multiwavelength_sed_var",
            label="Multi-Wavelength SED & Variability",
            status=status,
            value=sed_interp,
            threshold="No EB on dark cand; no UV/IR/X-ray anomaly",
            detail="; ".join(parts),
            metrics=mw_out["flags"],
        ),
        mw_out,
    )


def _worst_status(*statuses: str) -> str:
    rank = {"PASS": 0, "WARN": 1, "FAIL": 2}
    return max(statuses, key=lambda s: rank.get(s, 0))


def check_rv_astro_consistency(
    result: OrbitResult,
    *,
    sb1_period: float | None = None,
    sb1_ecc: float | None = None,
    sb1_omega_deg: float | None = None,
) -> VerificationCheck:
    """Pillar 9: Cross-check astrometric elements against Gaia SB1 and/or epoch radial velocities."""
    p_sb1 = _opt_float(sb1_period)
    e_sb1 = _opt_float(sb1_ecc)
    w_sb1 = _opt_float(sb1_omega_deg)
    has_sb1 = p_sb1 is not None and p_sb1 > 0.0
    has_rv = isinstance(result, JointOrbitResult) and result.n_rv > 0

    if not has_sb1 and not has_rv:
        return VerificationCheck(
            name="rv_astro_consistency",
            label="RV & SB1 Orbit Consistency",
            status="UNAVAILABLE",
            value="N/A",
            threshold="|de| <= 0.35, dP/P <= 15%, rv_dBIC >= 0",
            detail="Astrometry-only orbit; no RV or SB1 cross-check available",
            metrics={},
        )

    statuses: list[str] = ["PASS"]
    parts: list[str] = []
    metrics: dict[str, Any] = {
        "independent_confirmation": False,
        "epoch_rv_reused_in_fit": has_rv,
        "sb1_same_survey": has_sb1,
    }
    val_out: float | str = "OK"

    if has_sb1 and p_sb1 is not None:
        dp_rel = abs(float(result.period) - p_sb1) / p_sb1
        metrics["sb1_dp_rel"] = round(dp_rel, 5)
        de_val: float | None = None
        if e_sb1 is not None:
            de_val = abs(float(result.eccentricity) - e_sb1)
            metrics["sb1_de"] = round(de_val, 4)
            val_out = round(de_val, 4)
        else:
            val_out = round(dp_rel, 4)
        if w_sb1 is not None and float(result.eccentricity) > 0.15:
            diff_w = abs(float(result.arg_periastron) - w_sb1) % 180.0
            domega = min(diff_w, 180.0 - diff_w)
            metrics["sb1_domega_deg"] = round(domega, 2)

        if dp_rel > 0.15 or (de_val is not None and de_val > 0.35):
            statuses.append("FAIL")
        elif dp_rel > 0.05 or (de_val is not None and de_val > 0.20):
            statuses.append("WARN")

        sb1_str = f"SB1 dP/P={100.0 * dp_rel:.2f}%"
        if de_val is not None:
            sb1_str += f", |de|={de_val:.3f}"
        parts.append(sb1_str)

    if isinstance(result, JointOrbitResult) and result.n_rv > 0:
        rv_dbic = float(result.rv_dbic_vs_const)
        k1 = float(result.semi_amplitude_kms)
        rv_rms = float(result.rv_rms_kms)
        rv_ratio = rv_rms / k1 if k1 > 1e-9 else float("inf")
        metrics["rv_dbic_vs_const"] = round(rv_dbic, 2)
        metrics["rv_rms_over_k1"] = round(rv_ratio, 4) if np.isfinite(rv_ratio) else None
        metrics["n_rv"] = int(result.n_rv)
        if not has_sb1:
            val_out = round(rv_ratio, 3) if np.isfinite(rv_ratio) else round(rv_dbic, 1)

        if rv_dbic < 0.0 or (rv_ratio > 1.0 and rv_dbic < 10.0):
            statuses.append("FAIL")
        elif rv_ratio > 0.50 or rv_dbic < 10.0:
            statuses.append("WARN")
        parts.append(f"RV(n={result.n_rv}) dBIC={rv_dbic:+.1f}, rms/K1={rv_ratio:.2f}")

    status = _worst_status(*statuses)
    return VerificationCheck(
        name="rv_astro_consistency",
        label="RV & SB1 Orbit Consistency",
        status=status,
        value=val_out,
        threshold="|de| <= 0.35, dP/P <= 15%, rv_dBIC >= 0",
        detail="; ".join(parts),
        metrics=metrics,
    )


def check_cmd_and_degeneracy(
    result: OrbitResult,
    *,
    phot_g_mean_mag: float | None = None,
    parallax_gaia: float | None = None,
    parallax_error_gaia: float | None = None,
    bp_rp: float | None = None,
    ag_gspphot: float | None = None,
    ebpminrp_gspphot: float | None = None,
    logg: float | None = None,
    posterior: dict[str, Any] | None = None,
    ess: float | None = None,
) -> VerificationCheck:
    """Pillar 10: CMD binary-sequence lift and parallax-orbit degeneracy check."""
    statuses: list[str] = ["PASS"]
    parts: list[str] = []
    metrics: dict[str, Any] = {}

    # Sub-check A: CMD binary-sequence lift against Pecaut & Mamajek single-star MS locus.
    g_mag = _opt_float(phot_g_mean_mag)
    plx_g = _opt_float(parallax_gaia if parallax_gaia is not None else result.parallax)
    bprp = _opt_float(bp_rp)
    ag = _opt_float(ag_gspphot) or 0.0
    ebr_raw = _opt_float(ebpminrp_gspphot)
    ebr = ebr_raw if ebr_raw is not None else (ag / 1.89)
    logg_f = _opt_float(logg)

    delta_mg: float | None = None
    if g_mag is not None and plx_g is not None and plx_g > 0.0 and bprp is not None:
        mg0 = g_mag + 5.0 * float(np.log10(plx_g / 100.0)) - ag
        bprp0 = bprp - ebr
        is_wd = mg0 > 10.0 + 2.6 * bprp0 and bprp0 < 1.5 and mg0 > 9.5
        if not is_wd and 0.0 <= bprp0 <= 3.5 and (logg_f is None or logg_f >= 3.8):
            mg_ms = float(np.interp(bprp0, _MS_BPRP, _MS_MG))
            delta_mg = mg0 - mg_ms
            metrics["cmd_delta_mg"] = round(delta_mg, 3)
            metrics["cmd_bp_rp0"] = round(bprp0, 3)
            metrics["cmd_mg0"] = round(mg0, 3)
            if logg_f is not None and logg_f >= 4.25 and delta_mg < -0.55:
                statuses.append("WARN")
            parts.append(f"dM_G={delta_mg:+.2f} mag")

    # Sub-check B: Parallax-orbit degeneracy (posterior correlation, sigma inflation, 1-yr alias).
    corr_plx_a0: float | None = None
    if isinstance(posterior, dict):
        pnames = posterior.get("param_names")
        cmat = posterior.get("correlation_matrix")
        if isinstance(pnames, list) and isinstance(cmat, list) and "parallax" in pnames and "semi_major_axis" in pnames:
            i_p = pnames.index("parallax")
            i_a = pnames.index("semi_major_axis")
            if i_p < len(cmat) and i_a < len(cmat[i_p]):
                c_val = _opt_float(cmat[i_p][i_a])
                if c_val is not None:
                    corr_plx_a0 = abs(c_val)
                    metrics["corr_plx_a0"] = round(corr_plx_a0, 4)

    plx_err_g = _opt_float(parallax_error_gaia)
    plx_err_ratio: float | None = None
    if plx_err_g is not None and plx_err_g > 0.0 and np.isfinite(result.parallax_error):
        plx_err_ratio = float(result.parallax_error) / plx_err_g
        metrics["plx_err_ratio"] = round(plx_err_ratio, 3)

    yr_frac = abs(float(result.period) - 365.25) / 365.25
    inc_err = float(result.inclination_error) if np.isfinite(result.inclination_error) else 0.0
    is_astro_only = not (isinstance(result, JointOrbitResult) and result.n_rv > 0)
    ess_f = _opt_float(ess)
    metrics["one_year_frac"] = round(yr_frac, 4)

    one_yr_degenerate = (
        is_astro_only
        and yr_frac < 0.02
        and (
            inc_err > 45.0
            or (plx_err_ratio is not None and plx_err_ratio > 3.5)
            or (ess_f is not None and ess_f < 100.0)
        )
    )
    if (
        (corr_plx_a0 is not None and corr_plx_a0 > 0.85)
        or (plx_err_ratio is not None and plx_err_ratio > 5.0)
        or one_yr_degenerate
    ):
        statuses.append("FAIL")
    elif (
        (corr_plx_a0 is not None and corr_plx_a0 > 0.70)
        or (plx_err_ratio is not None and plx_err_ratio > 3.5)
        or (is_astro_only and yr_frac < 0.02)
    ):
        statuses.append("WARN")

    if corr_plx_a0 is not None:
        parts.append(f"|corr(plx,a0)|={corr_plx_a0:.2f}")
    if plx_err_ratio is not None:
        parts.append(f"sig_plx_ratio={plx_err_ratio:.2f}x")
    if is_astro_only and yr_frac < 0.02:
        parts.append(f"1yr_dist={100.0 * yr_frac:.2f}% (sig_i={inc_err:.1f}deg)")

    status = _worst_status(*statuses)
    missing = []
    if g_mag is None or bprp is None:
        missing.append("CMD photometry")
    if corr_plx_a0 is None and plx_err_ratio is None:
        missing.append("parallax uncertainty or covariance")
    metrics["coverage_status"] = "INCOMPLETE" if missing else "COMPLETE"
    if missing:
        parts.append("unavailable: " + ", ".join(missing))
        if status == "PASS":
            status = "UNAVAILABLE" if len(missing) == 2 else "WARN"
    val_out: float | str = (
        round(plx_err_ratio, 2)
        if plx_err_ratio is not None
        else (
            round(corr_plx_a0, 3) if corr_plx_a0 is not None else (round(delta_mg, 2) if delta_mg is not None else "OK")
        )
    )
    return VerificationCheck(
        name="cmd_and_degeneracy",
        label="CMD Binary-Lift & Parallax Degeneracy",
        status=status,
        value=val_out,
        threshold="|corr| <= 0.85, sig_plx_ratio <= 5x, no 1yr degen",
        detail="; ".join(parts) if parts else "No CMD or parallax-orbit degeneracy detected",
        metrics=metrics,
    )


def verify_discovery(
    df_astro: pd.DataFrame,
    result: OrbitResult,
    *,
    df_rv: pd.DataFrame | None = None,
    clip_sigma: float = 3.0,
    transit_clip_sigma: float | None = None,
    ipd_harmonic: float | None = None,
    rv_confirmed: bool = False,
    sb1_period: float | None = None,
    sb1_omega_deg: float | None = None,
    m1: float | None = None,
    m2_dyn: float | None = None,
    dilution_ratio: float | None = None,
    loto_max_sigma: float | None = None,
    alias_dbic: float | None = None,
    ess: float | None = None,
    neighbor_data: dict[str, Any] | None = None,
    nss_data: dict[str, Any] | None = None,
    multiwavelength_data: dict[str, Any] | None = None,
    bp_rp: float | None = None,
    logg: float | None = None,
    e_sb1: float | None = None,
    phot_g_mean_mag: float | None = None,
    parallax_gaia: float | None = None,
    parallax_error_gaia: float | None = None,
    ag_gspphot: float | None = None,
    ebpminrp_gspphot: float | None = None,
    posterior: dict[str, Any] | None = None,
    include_multiwavelength: bool = False,
    include_extended_pillars: bool = False,
    base_classification: str | None = None,
) -> VerificationReport:
    """Run 7, 8, or all 10 verification pillars on an astrometric/triple/joint orbit fit."""
    if result.astrometry_mask is not None:
        retained = _restore_observations(df_astro, result.astrometry_mask, rv=False)
        dt = transit_normal_points(retained, clip_sigma=None) if "transit_id" in retained else retained
    elif {"t", "w", "err", "theta"}.issubset(df_astro.columns) and "transit_id" not in df_astro.columns:
        dt = df_astro.copy()
    else:
        dt = transit_normal_points(df_astro, clip_sigma=clip_sigma)

    rv_use: pd.DataFrame | None = None
    if isinstance(result, JointOrbitResult) and df_rv is not None and not df_rv.empty:
        rv_use = _restore_observations(df_rv, result.rv_mask, rv=True) if result.rv_mask is not None else df_rv.copy()

    gap = _max_phase_gap(dt["t"].values.astype(float), result.period)
    c1 = check_scan_law_alias(result.period, gap, rv_confirmed=rv_confirmed, sb1_period=sb1_period)
    c2 = check_scan_angle_psf(dt, result, ipd_harmonic=ipd_harmonic)
    c3 = check_oos_cv(dt, result, df_rv=rv_use)
    c4 = check_residual_diagnostics(dt, result)
    c5, dark_excl = check_dark_companion_exclusion(
        result,
        m1=m1,
        m2_dyn=m2_dyn,
        dilution_ratio=dilution_ratio,
        logg=logg,
        e_sb1=e_sb1,
    )
    c6, nb_out, nss_out = check_neighbor_and_nss(neighbor_data=neighbor_data, nss_data=nss_data)
    alias_complete = result.alias_search_complete is True
    c7 = check_loto_and_posterior(loto_max_sigma, alias_dbic if alias_complete else None, ess=ess)
    c7.metrics.update(
        alias_search_complete=alias_complete,
        alias_search_scope=result.alias_search_scope,
        n_failed_starts=result.n_failed_starts,
    )

    comp_class = base_classification
    if dark_excl is not None:
        if dark_excl.get("is_dark_compact"):
            comp_class = "dark_compact_candidate"
        elif dark_excl.get("coverage_status") == "COMPLETE" and comp_class in (
            "dark_compact_candidate",
            "dark_companion",
        ):
            comp_class = "stellar_or_wd_binary"

    checks = [c1, c2, c3, c4, c5, c6, c7]
    mw_out: dict[str, Any] | None = None
    if multiwavelength_data is not None or include_multiwavelength:
        c8, mw_out = check_multiwavelength_sed_var(
            multiwavelength_data,
            bp_rp=bp_rp,
            classification=comp_class,
        )
        checks.append(c8)

    if include_extended_pillars or include_multiwavelength:
        c9 = check_rv_astro_consistency(
            result,
            sb1_period=sb1_period,
            sb1_ecc=e_sb1,
            sb1_omega_deg=sb1_omega_deg,
        )
        c10 = check_cmd_and_degeneracy(
            result,
            phot_g_mean_mag=phot_g_mean_mag,
            parallax_gaia=parallax_gaia,
            parallax_error_gaia=parallax_error_gaia,
            bp_rp=bp_rp,
            ag_gspphot=ag_gspphot,
            ebpminrp_gspphot=ebpminrp_gspphot,
            logg=logg,
            posterior=posterior,
            ess=ess,
        )
        checks.extend([c9, c10])

    n_pass = sum(1 for c in checks if c.status == "PASS")
    n_warn = sum(1 for c in checks if c.status == "WARN")
    n_fail = sum(1 for c in checks if c.status == "FAIL")
    incomplete = any(
        c.status in {"UNAVAILABLE", "ERROR"} or c.metrics.get("coverage_status") == "INCOMPLETE" for c in checks
    )
    overall = "FAIL" if n_fail > 0 else ("WARN" if n_warn > 0 or incomplete else "PASS")

    return VerificationReport(
        overall_status=overall,
        n_pass=n_pass,
        n_warn=n_warn,
        n_fail=n_fail,
        checks=checks,
        dark_exclusion=dark_excl,
        neighbor_blend=nb_out,
        nss_status=nss_out,
        multiwavelength=mw_out,
        companion_class=comp_class,
    )


def generate_adversarial_datasets(
    dt_template: pd.DataFrame,
    *,
    seed: int = 202607,
) -> dict[str, tuple[pd.DataFrame, str]]:
    """Build synthetic adversarial false-positive transit tables on a real Gaia cadence."""
    rng = np.random.default_rng(seed)
    t = dt_template["t"].values.astype(float)
    theta = dt_template["theta"].values.astype(float)
    err = np.full(len(dt_template), 0.04, dtype=float)
    base_cols = single_star_columns(dt_template)
    true_base = np.array([0.0, 0.0, 3.0, 5.0, -4.0], dtype=float)
    w_base = base_cols @ true_base

    def _make_df(w_vals: np.ndarray, *, custom_theta: np.ndarray | None = None) -> pd.DataFrame:
        out = dt_template.copy()
        if custom_theta is not None:
            out["theta"] = custom_theta
        out["w"] = w_vals
        out["err"] = err
        return out

    # 1. Pure scan-angle cos(2*psi) elliptical-PSF blend artifact.
    w_cos2 = w_base + 0.45 * np.cos(2.0 * theta) + 0.25 * np.sin(2.0 * theta) + rng.normal(0.0, err)

    # 2. Pure Gaia 63.0-day precession-period systematic alias.
    phase63 = 2.0 * np.pi * (t * DAYS_PER_YEAR) / 63.0
    w_prec = (
        w_base + 0.40 * np.cos(phase63) * np.cos(theta) + 0.35 * np.sin(phase63) * np.sin(theta) + rng.normal(0.0, err)
    )

    # 3. Single-epoch catastrophic outlier glitch on a single star.
    w_glitch = w_base + rng.normal(0.0, err)
    w_glitch[len(w_glitch) // 2] += 1.2

    # 4. Unmodeled secular acceleration drift on top of an inner binary (forces correlated residuals in 12p fit).
    ph_in = 2.0 * np.pi * (t * DAYS_PER_YEAR) / 350.0
    w_drift = (
        w_base
        + 0.35 * np.cos(ph_in) * np.cos(theta)
        + 0.35 * np.sin(ph_in) * np.sin(theta)
        + 0.18 * (t**2) * np.cos(theta)
        - 0.14 * (t**2) * np.sin(theta)
        + rng.normal(0.0, err)
    )

    # 5. 1-year parallax-orbit alias (P = 365.25 d, e = 0.05, nearly face-on i = 172 deg).
    ti_1yr = thiele_innes(0.45, 172.0, 40.0, 80.0)
    mat_1yr = design(dt_template, 365.25, 0.05, 100.0, base=base_cols)
    w_1yr = mat_1yr @ np.concatenate([true_base, ti_1yr]) + rng.normal(0.0, err)

    # 6. One-sided scan-angle coverage (all transits confined within [-12 deg, +12 deg], R_2psi ~ 0.96).
    theta_1d = rng.uniform(np.radians(-12.0), np.radians(12.0), size=len(dt_template))
    dt_1d_tmp = _make_df(w_base, custom_theta=theta_1d)
    base_1d = single_star_columns(dt_1d_tmp)
    ti_1d = thiele_innes(0.40, 65.0, 30.0, 75.0)
    mat_1d = design(dt_1d_tmp, 220.0, 0.25, 50.0, base=base_1d)
    w_1d = mat_1d @ np.concatenate([true_base, ti_1d]) + rng.normal(0.0, err)

    return {
        "cos3psi_centroid_blend": (
            _make_df(
                w_base
                + 0.45 * np.cos(3.0 * theta)
                + 0.25 * np.sin(3.0 * theta)
                + np.random.default_rng(seed + 1).normal(0.0, err)
            ),
            "Third-harmonic scan-angle centroid bias",
        ),
        "cos2psi_psf_blend": (_make_df(w_cos2), "Elliptical PSF / unresolved blend cos(2*psi) artifact"),
        "precession_63d_alias": (_make_df(w_prec), "Gaia 63.0 d scanning-law precession alias"),
        "single_epoch_glitch": (_make_df(w_glitch), "Single-transit catastrophic astrometric glitch"),
        "unmodeled_secular_drift": (_make_df(w_drift), "Unmodeled quadratic+cubic secular acceleration drift"),
        "one_year_parallax_alias": (_make_df(w_1yr), "1-year parallactic-orbit degeneracy (P=365.25 d, face-on)"),
        "one_sided_scan_angle": (
            _make_df(w_1d, custom_theta=theta_1d),
            "One-sided scan-angle coverage (R_2psi >= 0.85)",
        ),
    }


def run_adversarial_stress_test(
    dt_template: pd.DataFrame,
    *,
    seed: int = 202607,
) -> dict[str, Any]:
    """Count verification outcomes among fitted stress cases and report fit errors separately."""
    datasets = generate_adversarial_datasets(dt_template, seed=seed)
    cases: list[dict[str, Any]] = []
    for name, (dt_adv, desc) in datasets.items():
        try:
            res = fit_orbit(dt_adv, min_period=15.0, max_period=2500.0)
        except (ValueError, RuntimeError, ArithmeticError, np.linalg.LinAlgError) as exc:
            cases.append(
                {
                    "name": name,
                    "description": desc,
                    "overall_status": "ERROR",
                    "coverage_status": "INCOMPLETE",
                    "error_stage": "fit",
                    "error_type": type(exc).__name__,
                    "rejected": None,
                    "failed_pillars": [],
                }
            )
            continue
        rep = verify_discovery(
            dt_adv,
            res,
            parallax_error_gaia=0.015,
            alias_dbic=res.alias_dbic if res.alias_search_complete else None,
            include_extended_pillars=True,
        )
        cases.append(
            {
                "name": name,
                "description": desc,
                "fitted_period_d": round(float(res.period), 2),
                "fitted_a0_mas": round(float(res.semi_major_axis), 3),
                "overall_status": rep.overall_status,
                "coverage_status": rep.to_dict()["coverage_status"],
                "rejected": rep.overall_status == "FAIL",
                "failed_pillars": [c.name for c in rep.checks if c.status == "FAIL"],
                "n_pass": rep.n_pass,
                "n_warn": rep.n_warn,
                "n_fail": rep.n_fail,
            }
        )
    failed = sum(case["overall_status"] == "ERROR" for case in cases)
    completed = len(cases) - failed
    passed = sum(case["overall_status"] == "PASS" and case["coverage_status"] == "COMPLETE" for case in cases)
    return {
        "n_adversarial": len(cases),
        "n_completed": completed,
        "n_failed": failed,
        "n_passed": passed,
        "n_rejected": sum(case["overall_status"] == "FAIL" for case in cases),
        "fp_pass_rate": round(passed / completed, 4) if completed else None,
        "scope": "Complete verification passes per completed fit. Synthetic parallax error 0.015 mas. "
        "Missing catalog checks can prevent a pass. This stress set does not estimate a survey rate.",
        "cases": cases,
    }
