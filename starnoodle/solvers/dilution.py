"""Joint astrometry and RV fit that measures the photocentre dilution instead of assuming a dark companion.

Gaia astrometry follows the photocentre. Epoch radial velocities follow the primary.
Light from the companion pulls the photocentre towards the barycentre, so
``eta = a_phot / a_1`` falls below one. ``fit_joint_orbit`` fixes ``eta = 1``.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Literal

import numpy as np
import pandas as pd
from scipy.optimize import least_squares

from starnoodle.solvers.astrometry import (
    _converged,
    _equilibrated_cov,
    design,
    linear_fit,
    single_star_columns,
    solve_jitter,
    transit_normal_points,
)
from starnoodle.solvers.kepler import (
    AU_PER_DAY_TO_KM_S,
    DAYS_PER_YEAR,
    GM_SUN_KM3_S2,
    campbell,
    companion_mass,
    kepler_xy,
    thiele_innes,
)

Link = Literal["tied", "free", "split"]

# Main-sequence mass (Msun) and absolute G magnitude, B9V to M5V, from E. Mamajek,
# "A Modern Mean Dwarf Stellar Color and Effective Temperature Sequence"
# (Pecaut & Mamajek 2013, ApJS 208, 9, online table). Non-monotonic A-type rows omitted.
_MS_MASS = (
    0.162, 0.184, 0.23, 0.27, 0.37, 0.40, 0.44, 0.47, 0.50, 0.54, 0.57, 0.59, 0.62, 0.64, 0.69, 0.70, 0.73, 0.78, 0.82,
    0.86, 0.88, 0.90, 0.94, 0.95, 0.97, 0.98, 0.99, 1.00, 1.03, 1.06, 1.08, 1.13, 1.18, 1.21, 1.25, 1.33, 1.38, 1.44,
    1.46, 1.50, 1.61, 1.75, 1.83, 1.88, 1.98, 2.05, 2.18, 2.68, 2.75,
)  # fmt: skip
_MS_MG = (
    12.45, 12.04, 11.21, 10.87, 10.05, 9.67, 9.29, 8.98, 8.82, 8.44, 8.16, 8.03, 7.74, 7.57, 7.02, 6.83, 6.53, 6.20,
    5.83, 5.65, 5.553, 5.34, 5.098, 5.006, 4.914, 4.801, 4.703, 4.635, 4.462, 4.325, 4.195, 4.105, 3.90, 3.66, 3.56,
    3.26, 3.10, 2.99, 2.89, 2.69, 2.51, 2.37, 2.09, 1.98, 1.345, 1.16, 1.00, 0.615, 0.515,
)  # fmt: skip


@dataclass(frozen=True)
class DilutionResult:
    """Orbit with an independent primary velocity amplitude, compared with the tied model on the same rows."""

    period: float
    period_error: float
    eccentricity: float
    eccentricity_error: float
    t_periastron: float
    parallax: float
    parallax_error: float
    semi_major_axis: float
    semi_major_axis_error: float
    inclination: float
    inclination_error: float
    arg_periastron: float
    k1_kms: float
    k1_kms_error: float
    eta: float
    eta_error: float
    delta_omega: float
    delta_omega_error: float
    dbic_free_vs_tied: float
    dbic_split_vs_free: float
    mass_function_spec: float
    jitter: float
    rv_jitter_kms: float
    rv_rms_kms: float
    n_transits: int
    n_rv: int
    n_rv_total: int
    rv_phase_gap: float

    def to_dict(self) -> dict[str, float | int]:
        return asdict(self)


def ms_absolute_g(mass: float) -> float:
    """Absolute G magnitude of a main-sequence star. Masses outside 0.162-2.75 Msun return NaN."""
    return float(np.interp(mass, _MS_MASS, _MS_MG, left=np.nan, right=np.nan))


def eta_from_flux(q: float, flux_ratio: float) -> float:
    """Photocentre axis over primary axis for mass ratio q = M2/M1 and flux ratio F2/F1."""
    return 1.0 - flux_ratio / (1.0 + flux_ratio) * (1.0 + q) / q


def flux_ratio_from_eta(q: float, eta: float) -> float:
    """Invert :func:`eta_from_flux`. Negative values mean that eta exceeds one."""
    beta = (1.0 - eta) * q / (1.0 + q)
    return float("inf") if beta >= 1.0 else beta / (1.0 - beta)


def dynamical_companion_mass(result: DilutionResult, m1: float) -> float:
    """Companion mass from K1 and the astrometric inclination. This mass does not assume a dark companion."""
    return companion_mass(result.mass_function_spec / np.sin(np.radians(result.inclination)) ** 3, m1)


def _rv_basis(t: np.ndarray, per: float, ecc: float, tp: float) -> tuple[np.ndarray, np.ndarray]:
    x, y = kepler_xy(t, per, ecc, tp)
    r = np.hypot(x, y)
    return x / r + ecc, -y / r


def _photocentre_k(per: float, ecc: float, plx: float, a0: float, inc: float) -> float:
    return float(AU_PER_DAY_TO_KM_S * 2.0 * np.pi * (a0 / plx) * np.sin(inc) / (per * np.sqrt(1.0 - ecc**2)))


class _Data:
    """Retained rows for both channels."""

    def __init__(self, dt: pd.DataFrame, rv: pd.DataFrame) -> None:
        self.dt, self.rv = dt, rv
        self.w, self.err = dt.w.to_numpy(float), dt.err.to_numpy(float)
        self.sin, self.cos = np.sin(dt.theta.to_numpy()), np.cos(dt.theta.to_numpy())
        self.t = dt.t.to_numpy(float) * DAYS_PER_YEAR
        self.base = single_star_columns(dt)
        self.tv = rv["t"].to_numpy(float) * DAYS_PER_YEAR
        self.v, self.verr = rv["rv"].to_numpy(float), rv["rv_err"].to_numpy(float)

    def raw_residuals(self, p: np.ndarray, link: Link) -> tuple[np.ndarray, np.ndarray]:
        per, ecc, tp, plx, a0, inc, om, node = p[0], p[1], p[2], p[5], p[8], p[9], p[10], p[11]
        a, b, f, g = thiele_innes(a0, *np.degrees([inc, om, node]))
        x, y = kepler_xy(self.t, per, ecc, tp)
        model = self.base @ p[3:8] + (b * x + g * y) * self.sin + (a * x + f * y) * self.cos
        k = _photocentre_k(per, ecc, plx, a0, inc) if link == "tied" else p[13]
        om_v = p[14] if link == "split" else om
        c, s = _rv_basis(self.tv, per, ecc, tp)
        return self.w - model, self.v - p[12] - k * (np.cos(om_v) * c + np.sin(om_v) * s)

    def start(self, per: float, ecc: float, tp: float) -> np.ndarray:
        """Solve both channels linearly at fixed P, e, Tp, then pick the node branch that matches the RV phase."""
        mat = design(self.dt, per, ecc, tp, base=self.base, sin_th=self.sin, cos_th=self.cos, t_days=self.t)
        coef, _ = linear_fit(mat, self.w, self.err, 0.0)
        a0, inc, om, node = campbell(*coef[5:9])
        c, s = _rv_basis(self.tv, per, ecc, tp)
        rv_coef, _ = linear_fit(np.column_stack([np.ones_like(c), c, s]), self.v, self.verr, 0.0)
        om_v = float(np.arctan2(rv_coef[2], rv_coef[1]))
        om, node = np.radians(om), np.radians(node)
        if np.cos(om - om_v) < 0.0:
            om, node = om + np.pi, node + np.pi
        om_v = om + (om_v - om + np.pi) % (2.0 * np.pi) - np.pi
        k = max(float(np.hypot(rv_coef[1], rv_coef[2])), 1e-3)
        inc = np.radians(np.clip(inc, 0.5, 179.5))
        plx = max(coef[2], 1e-3)
        return np.array([per, ecc, tp, *coef[:2], plx, *coef[3:5], max(a0, 1e-5), inc, om, node, rv_coef[0], k, om_v])


_N = {"tied": 13, "free": 14, "split": 15}


def _fit(d: _Data, p0: np.ndarray, link: Link, p_max: float) -> tuple[np.ndarray, float, float, np.ndarray, float]:
    """Alternate least squares and per-channel jitter. Return parameters, jitters, covariance and -2 ln L."""
    n = _N[link]
    inf = np.inf
    lo = np.array([1.0, 0.0, -inf, -inf, -inf, 1e-4, -inf, -inf, 1e-6, 0.0, -inf, -inf, -inf, 1e-4, -inf])[:n]
    hi = np.array([p_max, 0.99, inf, inf, inf, inf, inf, inf, inf, np.pi, inf, inf, inf, inf, inf])[:n]
    p = np.clip(p0[:n], lo + 1e-9, hi - 1e-9)
    ja = jv = 0.0
    # The astrometric channel constrains 12 parameters. Gamma, K1 and omega belong to the RVs.
    dof_a, dof_v = max(len(d.w) - 12, 1), max(len(d.v) - (n - 12), 1)
    for _ in range(12):
        sa, sv = np.hypot(d.err, ja), np.hypot(d.verr, jv)

        def scaled(q: np.ndarray, _sa: np.ndarray = sa, _sv: np.ndarray = sv) -> np.ndarray:
            ra, rv = d.raw_residuals(q, link)
            return np.concatenate([ra / _sa, rv / _sv])

        sol = least_squares(scaled, p, bounds=(lo, hi), x_scale="jac", max_nfev=400)
        if not _converged(sol):
            raise RuntimeError(f"{link} dilution fit did not converge")
        p = sol.x
        ra, rv = d.raw_residuals(p, link)
        na, nv = solve_jitter(ra, d.err, dof_a), solve_jitter(rv, d.verr, dof_v)
        done = abs(na - ja) < 1e-5 and abs(nv - jv) < 1e-4
        ja, jv = na, nv
        if done:
            break
    va, vv = d.err**2 + ja**2, d.verr**2 + jv**2
    neg2ll = float(np.sum(np.log(va) + ra**2 / va) + np.sum(np.log(vv) + rv**2 / vv))
    return p, ja, jv, _equilibrated_cov(sol.jac), neg2ll


def fit_dilution(
    df_astro: pd.DataFrame,
    df_rv: pd.DataFrame,
    starts: list[tuple[float, float, float]],
    *,
    transit_clip_sigma: float = 3.0,
    rv_clip_sigma: float = 4.0,
) -> DilutionResult:
    """Fit eta from ``(period, eccentricity, t_periastron)`` starts, for example separate astrometric and RV fits."""
    if len(df_rv) < 8:
        raise ValueError(f"need at least 8 radial velocities to free K1, got {len(df_rv)}")
    if not starts:
        raise ValueError("at least one start is required")
    d = _Data(transit_normal_points(df_astro), df_rv.reset_index(drop=True))
    p_max = 5.0 * max(s[0] for s in starts)

    best = None
    for start in starts:
        try:
            trial = _fit(d, d.start(*start), "free", p_max)
        except (RuntimeError, np.linalg.LinAlgError):
            continue
        if best is None or trial[4] < best[4]:
            best = trial
    if best is None:
        raise RuntimeError("no dilution start converged")

    # Clip against the free model. The tied model misfits the velocities of a luminous binary.
    for _ in range(4):
        ra, rv = d.raw_residuals(best[0], "free")
        keep_a = np.abs(ra) <= transit_clip_sigma * np.hypot(d.err, best[1])
        mad = 1.4826 * float(np.median(np.abs(rv - np.median(rv))))
        keep_v = np.abs(rv) <= rv_clip_sigma * np.hypot(d.verr, mad)
        if (keep_a.all() and keep_v.all()) or keep_v.sum() < 8 or keep_a.sum() <= 14:
            break
        d = _Data(d.dt.loc[keep_a].reset_index(drop=True), d.rv.loc[keep_v].reset_index(drop=True))
        best = _fit(d, best[0], "free", p_max)

    p, ja, jv, cov, free_ll = best
    per, ecc, tp, plx, a0, inc, k1 = p[0], p[1], p[2], p[5], p[8], p[9], p[13]
    eta = _photocentre_k(per, ecc, plx, a0, inc) / k1
    grad = np.zeros(14)
    grad[[0, 1, 5, 8, 9, 13]] = eta * np.array(
        [-1.0 / per, ecc / (1.0 - ecc**2), -1.0 / plx, 1.0 / a0, 1.0 / np.tan(inc), -1.0 / k1]
    )
    se = np.sqrt(np.maximum(np.diag(cov), 0.0))

    log_n = float(np.log(len(d.w) + len(d.v)))
    # Start the tied fit from the free solution and from every caller start, so a poor start cannot inflate dBIC.
    tied_ll = np.inf
    for q0 in [p, *(d.start(*s) for s in starts)]:
        try:
            tied_ll = min(tied_ll, _fit(d, q0, "tied", p_max)[4])
        except (RuntimeError, np.linalg.LinAlgError):
            continue
    if not np.isfinite(tied_ll):
        raise RuntimeError("tied comparison fit did not converge")
    split_p, _, _, split_cov, split_ll = _fit(d, np.append(p, p[10]), "split", p_max)
    d_om = (split_p[14] - split_p[10] + np.pi) % (2.0 * np.pi) - np.pi
    var_om = split_cov[14, 14] + split_cov[10, 10] - 2.0 * split_cov[10, 14]

    phase = np.sort(((d.tv - tp) / per) % 1.0)
    _, rv = d.raw_residuals(p, "free")
    return DilutionResult(
        period=float(per),
        period_error=float(se[0]),
        eccentricity=float(ecc),
        eccentricity_error=float(se[1]),
        t_periastron=float(tp % per),
        parallax=float(plx),
        parallax_error=float(se[5]),
        semi_major_axis=float(a0),
        semi_major_axis_error=float(se[8]),
        inclination=float(np.degrees(inc)),
        inclination_error=float(np.degrees(se[9])),
        arg_periastron=float(np.degrees(p[10]) % 360.0),
        k1_kms=float(k1),
        k1_kms_error=float(se[13]),
        eta=float(eta),
        eta_error=float(np.sqrt(max(0.0, grad @ cov @ grad))),
        delta_omega=float(np.degrees(d_om)),
        delta_omega_error=float(np.degrees(np.sqrt(max(0.0, var_om)))),
        dbic_free_vs_tied=float(tied_ll - free_ll - log_n),
        dbic_split_vs_free=float(free_ll - split_ll - log_n),
        mass_function_spec=float(per * 86400.0 * k1**3 * (1.0 - ecc**2) ** 1.5 / (2.0 * np.pi * GM_SUN_KM3_S2)),
        jitter=float(ja),
        rv_jitter_kms=float(jv),
        rv_rms_kms=float(np.sqrt(np.mean(rv**2))),
        n_transits=len(d.w),
        n_rv=len(d.v),
        n_rv_total=len(df_rv),
        rv_phase_gap=float(np.max(np.diff(np.append(phase, phase[0] + 1.0)))),
    )
