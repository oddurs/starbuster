"""Asymmetric Bayesian posterior sampling and correlation matrices for fitted Gaia DR4 orbits.

Uses 3D marginalized Student-t importance sampling (with exact conditional linear draws)
for 12-parameter and 14-parameter astrometric orbits, and Goodman & Weare (2010)
affine-invariant ensemble MCMC for 13-parameter joint astrometry + RV orbits.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field, replace

import numpy as np
import pandas as pd
from scipy.special import gammaln

from starnoodle.solvers.astrometry import (
    OrbitResult,
    OrbitWithAccelResult,
    _require_rank,
    _restore_observations,
    acceleration_columns,
    design,
    full_jacobian,
    linear_fit,
    single_star_columns,
    transit_normal_points,
)
from starnoodle.solvers.kepler import (
    DAYS_PER_YEAR,
    align_omega_node,
    astrometric_mass_function,
    campbell,
    companion_mass,
    kepler_xy,
    thiele_innes,
)
from starnoodle.solvers.radial_velocity import JointOrbitResult, radial_velocity_model

# The old linear solve already used this diagonal precision. Include its
# Gaussian penalty in the marginal likelihood as well as the normal matrix.
_COEFFICIENT_PRECISION = 1e-12


def _log_orbit_prior(period: float, ecc: float, tp: float, ref_tp: float, max_period: float) -> float:
    """Uniform P, e and phase, expressed in days on one chart around the fitted epoch."""
    if not (2.0 < period < max_period and 0.0 <= ecc < 0.995):
        return -np.inf
    if not ref_tp - period / 2 <= tp < ref_tp + period / 2:
        return -np.inf
    # A uniform epoch density without 1/P would favor longer periods.
    return -float(np.log(period))


def _joint_log_prior(p: np.ndarray, center: np.ndarray, max_period: float) -> float:
    """One turn per angle, isotropic orientation and broad Gaussian nuisance priors."""
    lp = _log_orbit_prior(p[0], p[1], p[2], center[2], max_period)
    if not (p[5] > 1e-4 and p[8] > 1e-6 and 0 < p[9] < np.pi):
        return -np.inf
    for k in (10, 11):
        if not center[k] - np.pi <= p[k] < center[k] + np.pi:
            return -np.inf
    penalty = _COEFFICIENT_PRECISION * (p[3:9] @ p[3:9] + p[12] ** 2)
    return lp + float(np.log(np.sin(p[9]))) - 0.5 * float(penalty)


@dataclass(frozen=True)
class PosteriorSummary:
    """Asymmetric 16th/50th/84th credible intervals, ESS, and parameter correlation matrix."""

    method: str
    ess: float
    acceptance_rate: float
    n_draws: int
    quantiles: dict[str, dict[str, float]]
    param_names: list[str]
    correlation_matrix: list[list[float]]
    assumptions: dict[str, object] = field(default_factory=dict)

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


def _weighted_quantiles(values: np.ndarray, weights: np.ndarray) -> dict[str, float]:
    order = np.argsort(values)
    v = values[order]
    w = weights[order]
    cdf = np.cumsum(w)
    cdf /= cdf[-1]
    p16, p50, p84 = np.interp([0.158655, 0.5, 0.841345], cdf, v)
    return {
        "p16": float(p16),
        "p50": float(p50),
        "p84": float(p84),
        "plus": float(p84 - p50),
        "minus": float(p50 - p16),
    }


def _weighted_corr_matrix(samples: np.ndarray, weights: np.ndarray) -> list[list[float]]:
    w = weights / np.sum(weights)
    mean = np.sum(samples * w[:, None], axis=0)
    centered = samples - mean[None, :]
    cov = (centered * w[:, None]).T @ centered
    std = np.sqrt(np.maximum(np.diag(cov), 1e-30))
    corr = cov / np.outer(std, std)
    corr = np.clip(corr, -1.0, 1.0)
    np.fill_diagonal(corr, 1.0)
    return [[round(float(x), 4) for x in row] for row in corr]


def _sokal_ess(chain: np.ndarray) -> float:
    """Conservative autocorrelation ESS for an ensemble, with zero for unresolved tails.

    Pool same-walker lag products about the ensemble mean. Apply Geyer's
    initial monotone sequence to adjacent lag pairs. This is a local mixing
    diagnostic, not a convergence test with independent chains.
    """
    n_steps, n_walkers, n_dim = chain.shape
    if n_steps < 4 or not n_walkers or not n_dim or not np.isfinite(chain).all():
        return 0.0
    ess_list: list[float] = []
    for d in range(n_dim):
        x = chain[:, :, d]
        # Different starting positions can hide a complete lack of walker motion.
        if np.all(x == x[0]):
            return 0.0
        mean = float(np.mean(x))
        xc = x - mean
        var = float(np.mean(xc**2))
        if var <= 1e-30:
            return 0.0
        tau = -1.0
        previous = float("inf")
        for lag in range(0, n_steps // 2, 2):
            even = 1.0 if lag == 0 else float(np.mean(xc[:-lag] * xc[lag:])) / var
            odd = float(np.mean(xc[: -(lag + 1)] * xc[lag + 1 :])) / var
            pair = min(previous, even + odd)
            if pair <= 0:
                break
            tau += 2 * pair
            previous = pair
        else:
            # A fixed lag cap can manufacture high ESS for walkers stuck in
            # separate basins. Do not extrapolate an unresolved positive tail.
            return 0.0
        ess_list.append((n_steps * n_walkers) / max(tau, 1.0))
    return float(min(ess_list))


def _goodman_weare_mcmc(
    log_prob_fn,
    init_pos: np.ndarray,
    *,
    n_steps: int,
    burn: int,
    a: float = 2.0,
    rng: np.random.Generator,
) -> tuple[np.ndarray, float, float]:
    """Vectorized Goodman & Weare (2010) affine-invariant stretch-move ensemble sampler."""
    n_walkers, n_dim = init_pos.shape
    half = n_walkers // 2
    if not 0 <= burn < n_steps:
        raise ValueError("MCMC requires 0 <= burn < n_steps")
    # Stretch moves cannot leave the affine span of the starting walkers.
    if not np.isfinite(init_pos).all() or np.linalg.matrix_rank(init_pos - init_pos[0]) != n_dim:
        raise ValueError("MCMC initial ensemble does not span parameter space")
    pos = init_pos.copy()
    lp = np.array([log_prob_fn(pos[i]) for i in range(n_walkers)], dtype=float)
    if not np.isfinite(lp).all():
        raise ValueError("MCMC initial ensemble outside posterior support")
    chain = np.empty((n_steps, n_walkers, n_dim), dtype=float)
    n_accept = 0
    n_total = 0

    for step in range(n_steps):
        for batch in (0, 1):
            active = np.arange(0, half) if batch == 0 else np.arange(half, n_walkers)
            comp = np.arange(half, n_walkers) if batch == 0 else np.arange(0, half)
            partners = comp[rng.integers(0, len(comp), size=len(active))]
            u = rng.random(len(active))
            z = ((a - 1.0) * u + 1.0) ** 2 / a
            proposals = pos[partners] + z[:, None] * (pos[active] - pos[partners])
            lp_prop = np.array([log_prob_fn(proposals[k]) for k in range(len(active))], dtype=float)
            log_alpha = (n_dim - 1) * np.log(z) + lp_prop - lp[active]
            accept = np.isfinite(lp_prop) & (np.log(rng.random(len(active))) < log_alpha)
            for k, idx in enumerate(active):
                if accept[k]:
                    pos[idx] = proposals[k]
                    lp[idx] = lp_prop[k]
            n_accept += int(np.sum(accept))
            n_total += len(active)
        chain[step] = pos

    post_chain = chain[burn:]
    ess = _sokal_ess(post_chain)
    acc_rate = float(n_accept / max(n_total, 1))
    return post_chain.reshape(-1, n_dim), ess, acc_rate


def _summarize_draws(
    *,
    method: str,
    ess: float,
    acceptance_rate: float,
    param_draws: dict[str, np.ndarray],
    weights: np.ndarray,
    ref_node: float,
    ref_omega: float,
) -> PosteriorSummary:
    # Only sky positions are invariant to a simultaneous half-turn.
    joint = method == "goodman_weare_mcmc"
    node_span = 360.0 if joint else 180.0
    param_draws = param_draws.copy()
    if "arg_periastron" in param_draws and "pos_ascending_node" in param_draws:
        omega, node = param_draws["arg_periastron"], param_draws["pos_ascending_node"]
        if not joint:
            omega, node = align_omega_node(omega, node, ref_node)
        param_draws["arg_periastron"] = ref_omega + ((omega - ref_omega + 180.0) % 360.0 - 180.0)
        param_draws["pos_ascending_node"] = ref_node + ((node - ref_node + node_span / 2) % node_span - node_span / 2)
    # Periastron times already lie within half of each draw's period of the fitted epoch.
    param_names = list(param_draws.keys())
    quantiles = {k: _weighted_quantiles(param_draws[k], weights) for k in param_names}
    # Wrap angle medians back into canonical [0, 360) / [0, 180) display ranges while preserving +hi/-lo.
    if "arg_periastron" in quantiles:
        q = quantiles["arg_periastron"]
        p50 = q["p50"] % 360.0
        quantiles["arg_periastron"] = {
            "p16": p50 - q["minus"],
            "p50": p50,
            "p84": p50 + q["plus"],
            "plus": q["plus"],
            "minus": q["minus"],
        }
    if "pos_ascending_node" in quantiles:
        q = quantiles["pos_ascending_node"]
        p50 = q["p50"] % node_span
        quantiles["pos_ascending_node"] = {
            "p16": p50 - q["minus"],
            "p50": p50,
            "p84": p50 + q["plus"],
            "plus": q["plus"],
            "minus": q["minus"],
        }

    mat = np.column_stack([param_draws[k] for k in param_names])
    corr = _weighted_corr_matrix(mat, weights)
    return PosteriorSummary(
        method=method,
        ess=float(ess),
        acceptance_rate=float(acceptance_rate),
        n_draws=len(weights),
        quantiles=quantiles,
        param_names=param_names,
        correlation_matrix=corr,
    )


def _sample_marginalized_is(
    dt: pd.DataFrame,
    result: OrbitResult,
    *,
    m1: float | None,
    max_period: float,
    n_samples: int,
    rng: np.random.Generator,
) -> PosteriorSummary:
    """3D marginalized Student-t(df=5) importance sampling over (P, e, T_p) + exact conditional linear draws."""
    is_triple = isinstance(result, OrbitWithAccelResult)
    w = dt.w.values
    err = dt.err.values
    sigma = np.hypot(err, result.jitter)
    sin_th, cos_th = np.sin(dt.theta.values), np.cos(dt.theta.values)
    t_days = dt.t.values * DAYS_PER_YEAR
    base = acceleration_columns(dt) if is_triple else single_star_columns(dt)
    n_base = base.shape[1]
    n_lin = n_base + 4

    mat0 = design(
        dt,
        result.period,
        result.eccentricity,
        result.t_periastron,
        base=base,
        sin_th=sin_th,
        cos_th=cos_th,
        t_days=t_days,
    )
    coef0, _ = linear_fit(mat0, w, err, result.jitter)
    full0 = np.concatenate([[result.period, result.eccentricity, result.t_periastron], coef0])
    jac = full_jacobian(base, sin_th, cos_th, t_days, sigma, full0)
    _, sv, vt = np.linalg.svd(jac, full_matrices=False)
    _require_rank(sv, jac.shape[1])
    cov = (vt.T / sv**2) @ vt

    mu3 = np.array([result.period, result.eccentricity, result.t_periastron], dtype=float)
    base_cov3 = 0.5 * (cov[:3, :3] + cov[:3, :3].T)
    chol3: np.ndarray | None = None
    for eps in (1e-12, 1e-10, 1e-8, 1e-6, 1e-4):
        try:
            chol3 = np.linalg.cholesky(base_cov3 + np.diag([eps, eps, eps]))
            break
        except np.linalg.LinAlgError:
            continue
    if chol3 is None:
        raise RuntimeError("covariance submatrix is not positive definite")
    log_det_cov3 = 2.0 * float(np.sum(np.log(np.diag(chol3))))

    df_t = 5.0
    g_draws = rng.standard_normal((n_samples, 3))
    chi2_draws = rng.chisquare(df_t, size=n_samples)
    props = mu3[None, :] + (g_draws @ chol3.T) / np.sqrt(chi2_draws / df_t)[:, None]

    def supported(p: np.ndarray) -> bool:
        return bool(np.isfinite(_log_orbit_prior(p[0], p[1], p[2], result.t_periastron, max_period)))

    valid = np.array([supported(p) for p in props], dtype=bool)
    props = props[valid]
    if len(props) < 50:
        raise RuntimeError("too few valid Student-t proposals in importance sampler")

    diff = props - mu3[None, :]
    z_mahal = np.linalg.solve(chol3, diff.T)
    quad = np.sum(z_mahal**2, axis=0)
    log_q = (
        gammaln(0.5 * (df_t + 3.0))
        - gammaln(0.5 * df_t)
        - 1.5 * np.log(df_t * np.pi)
        - 0.5 * log_det_cov3
        - 0.5 * (df_t + 3.0) * np.log1p(quad / df_t)
    )

    y_w = w / sigma
    base_w = base / sigma[:, None]
    c_w = cos_th / sigma
    s_w = sin_th / sigma
    g_bb = base_w.T @ base_w
    rhs_b = base_w.T @ y_w
    diag_lin = np.arange(n_lin)

    def _eval_marginalized_batch(
        pts: np.ndarray, z_noise: np.ndarray, *, chunk_size: int = 512
    ) -> tuple[np.ndarray, np.ndarray]:
        n_pts = len(pts)
        lp_out = np.full(n_pts, -np.inf, dtype=float)
        draws_out = np.empty((n_pts, n_lin), dtype=float)
        for start in range(0, n_pts, chunk_size):
            end = min(start + chunk_size, n_pts)
            p_sub = pts[start:end]
            z_sub = z_noise[start:end]
            per_sub = p_sub[:, 0]
            ecc_sub = p_sub[:, 1]
            tp_sub = p_sub[:, 2]
            in_supp = (
                (per_sub > 2.0)
                & (per_sub < max_period)
                & (ecc_sub >= 0.0)
                & (ecc_sub < 0.995)
                & (tp_sub >= result.t_periastron - 0.5 * per_sub)
                & (tp_sub < result.t_periastron + 0.5 * per_sub)
            )
            if not np.any(in_supp):
                continue
            idx_ok = np.flatnonzero(in_supp)
            per_ok = per_sub[idx_ok]
            ecc_ok = ecc_sub[idx_ok]
            tp_ok = tp_sub[idx_ok]
            z_ok = z_sub[idx_ok]
            m_cnt = len(idx_ok)

            x_b, y_b = kepler_xy(t_days[None, :], per_ok[:, None], ecc_ok[:, None], tp_ok[:, None])
            orb = np.stack([x_b * c_w, x_b * s_w, y_b * c_w, y_b * s_w], axis=-1)
            g_bo = np.matmul(base_w.T, orb)
            g_oo = np.matmul(orb.swapaxes(-1, -2), orb)

            gram = np.empty((m_cnt, n_lin, n_lin), dtype=float)
            gram[:, :n_base, :n_base] = g_bb
            gram[:, :n_base, n_base:] = g_bo
            gram[:, n_base:, :n_base] = g_bo.swapaxes(-1, -2)
            gram[:, n_base:, n_base:] = g_oo
            gram[:, diag_lin, diag_lin] += _COEFFICIENT_PRECISION

            rhs = np.empty((m_cnt, n_lin), dtype=float)
            rhs[:, :n_base] = rhs_b
            rhs[:, n_base:] = np.matmul(orb.swapaxes(-1, -2), y_w)

            try:
                chol_g = np.linalg.cholesky(gram)
                chol_ok = np.ones(m_cnt, dtype=bool)
            except np.linalg.LinAlgError:
                chol_g = np.broadcast_to(np.eye(n_lin), (m_cnt, n_lin, n_lin)).copy()
                chol_ok = np.zeros(m_cnt, dtype=bool)
                for j in range(m_cnt):
                    try:
                        chol_g[j] = np.linalg.cholesky(gram[j])
                        chol_ok[j] = True
                    except np.linalg.LinAlgError:
                        continue

            u_rhs = np.linalg.solve(chol_g, rhs[..., None])[..., 0]
            rhs2 = np.stack([u_rhs, z_ok], axis=-1)
            sol2 = np.linalg.solve(chol_g.swapaxes(-1, -2), rhs2)
            mu_l = sol2[:, :, 0]
            eps_draw = sol2[:, :, 1]

            pred = mu_l[:, :n_base] @ base_w.T + np.matmul(orb, mu_l[:, n_base:, None])[..., 0]
            resid = y_w[None, :] - pred
            rss = np.sum(resid * resid, axis=-1)
            penalty = _COEFFICIENT_PRECISION * np.sum(mu_l * mu_l, axis=-1)
            log_det_g = 2.0 * np.sum(np.log(chol_g[:, diag_lin, diag_lin]), axis=-1)
            lp_sub = -np.log(per_ok) - 0.5 * (rss + penalty + log_det_g)

            valid_local = idx_ok[chol_ok]
            lp_out[start + valid_local] = lp_sub[chol_ok]
            draws_out[start + valid_local] = mu_l[chol_ok] + eps_draw[chol_ok]
        return lp_out, draws_out

    def _eval_marginalized_3d(per_i: float, ecc_i: float, tp_i: float) -> float:
        prior = _log_orbit_prior(per_i, ecc_i, tp_i, result.t_periastron, max_period)
        if not np.isfinite(prior):
            return -np.inf
        x, yk = kepler_xy(t_days, per_i, ecc_i, tp_i)
        orb = np.column_stack([x * c_w, x * s_w, yk * c_w, yk * s_w])
        g_bo = base_w.T @ orb
        gram = np.empty((n_lin, n_lin), dtype=float)
        gram[:n_base, :n_base] = g_bb
        gram[:n_base, n_base:] = g_bo
        gram[n_base:, :n_base] = g_bo.T
        gram[n_base:, n_base:] = orb.T @ orb
        gram[diag_lin, diag_lin] += _COEFFICIENT_PRECISION
        try:
            chol_g = np.linalg.cholesky(gram)
        except np.linalg.LinAlgError:
            return -np.inf
        rhs = np.concatenate([rhs_b, orb.T @ y_w])
        mu_l = np.linalg.solve(chol_g.T, np.linalg.solve(chol_g, rhs))
        resid = y_w - (base_w @ mu_l[:n_base] + orb @ mu_l[n_base:])
        log_det_g = 2.0 * float(np.sum(np.log(np.diag(chol_g))))
        penalty = _COEFFICIENT_PRECISION * float(mu_l @ mu_l)
        return prior - 0.5 * (float(resid @ resid) + penalty + log_det_g)

    n_valid = len(props)
    z_lin = rng.standard_normal((n_valid, n_lin))
    log_p, lin_draws = _eval_marginalized_batch(props, z_lin)

    ok = np.isfinite(log_p) & (lin_draws[:, 2] > 0.0)
    props = props[ok]
    lin_draws = lin_draws[ok]
    if not np.any(ok):
        raise RuntimeError("no valid conditional astrometric draws")
    log_w = log_p[ok] - log_q[ok]
    log_w -= float(np.max(log_w))
    weights = np.exp(log_w)
    weights /= float(np.sum(weights))
    ess = float(1.0 / np.sum(weights**2))
    method = "marginalized_student_t_is"
    acc_rate = 1.0

    # Fall back to 3D marginalized Goodman-Weare MCMC when strongly non-Gaussian tails depress IS ESS.
    if ess < 200.0:
        n_walk = 24
        init3 = np.empty((n_walk, 3), dtype=float)
        init3[0] = mu3
        for k in range(1, n_walk):
            placed = False
            for scale in (0.15, 0.05, 0.01, 1e-3, 1e-4, 1e-5):
                for _ in range(30):
                    cand = mu3 + scale * (chol3 @ rng.standard_normal(3))
                    if supported(cand):
                        init3[k] = cand
                        placed = True
                        break
                if placed:
                    break
            if not placed:
                init3[k] = mu3

        def _log_prob_3d(theta3: np.ndarray) -> float:
            return _eval_marginalized_3d(float(theta3[0]), float(theta3[1]), float(theta3[2]))

        chain3, chain_ess, chain_accept = _goodman_weare_mcmc(_log_prob_3d, init3, n_steps=1200, burn=200, rng=rng)
        n_m = len(chain3)
        z_m = rng.standard_normal((n_m, n_lin))
        lp_m, lin_m = _eval_marginalized_batch(chain3, z_m)
        keep_m = np.isfinite(lp_m) & (lin_m[:, 2] > 0.0)
        if int(np.sum(keep_m)) >= 50:
            props = chain3[keep_m]
            lin_draws = lin_m[keep_m]
            weights = np.full(len(props), 1.0 / len(props), dtype=float)
            ess = min(chain_ess, float(len(props)))
            acc_rate = chain_accept
            method = "marginalized_goodman_weare_mcmc"

    ti = lin_draws[:, n_base : n_base + 4]
    a0, inc, omega, node = campbell(ti[:, 0], ti[:, 1], ti[:, 2], ti[:, 3])
    plx = lin_draws[:, 2]
    per_arr = props[:, 0]
    fm = astrometric_mass_function(a0, plx, per_arr)

    draws: dict[str, np.ndarray] = {
        "period": per_arr,
        "eccentricity": props[:, 1],
        "t_periastron": props[:, 2],
        "semi_major_axis": a0,
        "inclination": inc,
        "arg_periastron": omega,
        "pos_ascending_node": node,
        "parallax": plx,
        "mass_function": fm,
    }
    if is_triple:
        draws["accel_mag"] = np.hypot(lin_draws[:, 5], lin_draws[:, 6])
    if m1 is not None and m1 > 0.0:
        draws["m2"] = np.array([companion_mass(max(float(f), 0.0), float(m1)) for f in fm], dtype=float)

    return _summarize_draws(
        method=method,
        ess=ess,
        acceptance_rate=acc_rate,
        param_draws=draws,
        weights=weights,
        ref_node=result.pos_ascending_node,
        ref_omega=result.arg_periastron,
    )


def _sample_joint_mcmc(
    dt: pd.DataFrame,
    df_rv: pd.DataFrame,
    result: JointOrbitResult,
    *,
    m1: float | None,
    max_period: float,
    n_walkers: int,
    n_steps: int,
    burn: int,
    rv_clip_sigma: float | None,
    rng: np.random.Generator,
) -> PosteriorSummary:
    """Goodman & Weare (2010) affine-invariant ensemble MCMC for 13-parameter joint astrometry+RV orbits."""
    w = dt.w.values
    err = dt.err.values
    sig_a = np.hypot(err, result.jitter)
    sin_th, cos_th = np.sin(dt.theta.values), np.cos(dt.theta.values)
    t_days = dt.t.values * DAYS_PER_YEAR
    base = single_star_columns(dt)

    t_rv_days = df_rv["t"].values.astype(float) * DAYS_PER_YEAR
    v_obs = df_rv["rv"].values.astype(float)
    v_err = df_rv["rv_err"].values.astype(float)
    if rv_clip_sigma is not None and len(v_obs) > result.n_rv:
        v_mod0 = radial_velocity_model(
            t_rv_days,
            result.period,
            result.eccentricity,
            result.t_periastron,
            result.parallax,
            result.semi_major_axis,
            result.inclination,
            result.arg_periastron,
            result.gamma_kms,
        )
        resid_v = v_obs - v_mod0
        mad_sig = 1.4826 * float(np.median(np.abs(resid_v - float(np.median(resid_v)))))
        inlier_rv = np.abs(resid_v) <= rv_clip_sigma * np.hypot(v_err, mad_sig)
        if int(np.sum(inlier_rv)) >= 4:
            t_rv_days, v_obs, v_err = t_rv_days[inlier_rv], v_obs[inlier_rv], v_err[inlier_rv]
    sig_v = np.hypot(v_err, result.rv_jitter_kms)

    # Reconstruct 13-parameter MAP vector and local covariance for tight walker initialization.
    aa0, bb0, ff0, gg0 = thiele_innes(
        result.semi_major_axis, result.inclination, result.arg_periastron, result.pos_ascending_node
    )
    x0, y0 = kepler_xy(t_days, result.period, result.eccentricity, result.t_periastron)
    w_orb0 = (bb0 * x0 + gg0 * y0) * sin_th + (aa0 * x0 + ff0 * y0) * cos_th
    c5, _ = linear_fit(base, w - w_orb0, err, result.jitter)

    p_map = np.array(
        [
            result.period,
            np.clip(result.eccentricity, 1e-4, 0.994),
            result.t_periastron,
            float(c5[0]),
            float(c5[1]),
            result.parallax,
            result.pmra,
            result.pmdec,
            result.semi_major_axis,
            np.radians(result.inclination),
            np.radians(result.arg_periastron),
            np.radians(result.pos_ascending_node),
            result.gamma_kms,
        ],
        dtype=float,
    )

    def _resid13(p: np.ndarray) -> np.ndarray:
        per, ecc, tp, da, dd, plx, pma, pmd, a0, inc_r, wr, or_, gam = p
        aa, bb, ff, gg = thiele_innes(a0, np.degrees(inc_r), np.degrees(wr), np.degrees(or_))
        xx, yy = kepler_xy(t_days, per, ecc, tp)
        w_mod = base @ np.array([da, dd, plx, pma, pmd]) + (bb * xx + gg * yy) * sin_th + (aa * xx + ff * yy) * cos_th
        v_mod = radial_velocity_model(t_rv_days, per, ecc, tp, plx, a0, np.degrees(inc_r), np.degrees(wr), gam)
        return np.concatenate([(w - w_mod) / sig_a, (v_obs - v_mod) / sig_v])

    f0_13 = _resid13(p_map)
    jac13 = np.empty((len(w) + len(v_obs), 13), dtype=float)
    for k in range(13):
        step = np.zeros(13, dtype=float)
        h = 1e-6 * max(abs(float(p_map[k])), 1e-3)
        step[k] = h
        if (k == 1 and p_map[1] - h < 0.0) or (k in (0, 5, 8, 9) and p_map[k] - h <= 0.0):
            jac13[:, k] = (_resid13(p_map + step) - f0_13) / h
        elif (k == 1 and p_map[1] + h >= 0.999) or (k == 9 and p_map[9] + h >= np.pi):
            jac13[:, k] = (f0_13 - _resid13(p_map - step)) / h
        else:
            jac13[:, k] = (_resid13(p_map + step) - _resid13(p_map - step)) / (2.0 * h)
    _, sv, vt = np.linalg.svd(jac13, full_matrices=False)
    _require_rank(sv, jac13.shape[1])
    cov13 = (vt.T / sv**2) @ vt
    base_cov13 = 0.5 * (cov13 + cov13.T)
    diag_scale13 = np.maximum(np.abs(np.diag(base_cov13)), 1.0)
    chol13: np.ndarray | None = None
    for eps in (1e-14, 1e-12, 1e-10, 1e-8, 1e-6, 1e-4):
        try:
            chol13 = np.linalg.cholesky(base_cov13 + np.diag(eps * diag_scale13))
            break
        except np.linalg.LinAlgError:
            continue
    if chol13 is None:
        raise RuntimeError("joint covariance matrix is not positive definite")

    def log_prob(p: np.ndarray) -> float:
        prior = _joint_log_prior(p, p_map, max_period)
        if not np.isfinite(prior):
            return -np.inf
        r = _resid13(p)
        return prior - 0.5 * float(r @ r)

    if not np.isfinite(log_prob(p_map)):
        raise ValueError("fitted joint orbit outside posterior support")

    nw = max(int(n_walkers), 28)
    if nw % 2 == 1:
        nw += 1
    init_pos = np.empty((nw, 13), dtype=float)
    for i in range(nw):
        placed = False
        for scale in (0.25, 0.1, 0.03, 0.01, 1e-3, 1e-4, 1e-5):
            for _ in range(30):
                cand = p_map + scale * (chol13 @ rng.standard_normal(13))
                if np.isfinite(log_prob(cand)):
                    init_pos[i] = cand
                    placed = True
                    break
            if placed:
                break
        if not placed:
            init_pos[i] = p_map

    flat, ess, acc_rate = _goodman_weare_mcmc(log_prob, init_pos, n_steps=n_steps, burn=burn, rng=rng)
    weights = np.full(len(flat), 1.0 / len(flat), dtype=float)

    per_arr = flat[:, 0]
    plx_arr = flat[:, 5]
    a0_arr = flat[:, 8]
    fm = astrometric_mass_function(a0_arr, plx_arr, per_arr)

    draws: dict[str, np.ndarray] = {
        "period": per_arr,
        "eccentricity": flat[:, 1],
        "t_periastron": flat[:, 2],
        "semi_major_axis": a0_arr,
        "inclination": np.degrees(flat[:, 9]),
        "arg_periastron": np.degrees(flat[:, 10]) % 360.0,
        "pos_ascending_node": np.degrees(flat[:, 11]) % 360.0,
        "parallax": plx_arr,
        "gamma_kms": flat[:, 12],
        "mass_function": fm,
    }
    if m1 is not None and m1 > 0.0:
        draws["m2"] = np.array([companion_mass(max(float(f), 0.0), float(m1)) for f in fm], dtype=float)

    return _summarize_draws(
        method="goodman_weare_mcmc",
        ess=ess,
        acceptance_rate=acc_rate,
        param_draws=draws,
        weights=weights,
        ref_node=result.pos_ascending_node,
        ref_omega=result.arg_periastron,
    )


def sample_orbit_posterior(
    df_astro: pd.DataFrame,
    result: OrbitResult,
    *,
    df_rv: pd.DataFrame | None = None,
    m1: float | None = None,
    clip_sigma: float | None = 3.0,
    transit_clip_sigma: float | None = 3.0,
    rv_clip_sigma: float | None = 4.0,
    max_period: float = 20000.0,
    n_samples: int = 4000,
    n_walkers: int = 32,
    n_steps: int = 1200,
    burn: int = 200,
    seed: int = 0,
) -> PosteriorSummary:
    """Compute local intervals at fixed fit jitter on the fitted measurements.

    Stored observation masks take precedence over clipping arguments.
    Only legacy results without masks use approximate residual clipping.

    A single phase cycle and one turn of each joint angle are centered on
    the canonical fitted coordinates to avoid cutting through a local mode.
    The prior support on the physical orbit is independent of this choice.
    """
    if not np.isfinite(max_period) or not 2.0 < result.period < max_period:
        raise ValueError("posterior requires 2 < fitted period < finite max_period in days")
    result = replace(
        result,
        t_periastron=result.t_periastron % result.period,
        arg_periastron=result.arg_periastron % 360.0,
        pos_ascending_node=result.pos_ascending_node % 360.0,
    )
    if not np.isfinite(
        _log_orbit_prior(result.period, result.eccentricity, result.t_periastron, result.t_periastron, max_period)
    ):
        raise ValueError("fitted orbit outside posterior support")
    rng = np.random.default_rng(seed)
    exact = result.astrometry_mask is not None
    if result.astrometry_mask is not None:
        kept = _restore_observations(df_astro, result.astrometry_mask, rv=False)
        dt = transit_normal_points(kept, clip_sigma=None)
        if len(dt) != result.n_transits or len(kept) != result.n_ccd_kept or len(df_astro) != result.n_ccd_total:
            raise ValueError("astrometric observation counts differ from fit")
    else:
        dt = transit_normal_points(df_astro, clip_sigma=clip_sigma)
        if transit_clip_sigma is not None and len(dt) > result.n_transits:
            base = acceleration_columns(dt) if isinstance(result, OrbitWithAccelResult) else single_star_columns(dt)
            w, err = dt.w.values, dt.err.values
            mat = design(dt, result.period, result.eccentricity, result.t_periastron, base=base)
            coef, _ = linear_fit(mat, w, err, result.jitter)
            inlier = np.abs(w - mat @ coef) <= transit_clip_sigma * np.hypot(err, result.jitter)
            if int(np.sum(inlier)) > base.shape[1] + 7:
                dt = dt.loc[inlier].reset_index(drop=True)
    if isinstance(result, JointOrbitResult):
        if df_rv is None or df_rv.empty:
            raise ValueError("joint posterior requires the fitted radial velocities")
        if exact != (result.rv_mask is not None):
            raise ValueError("incomplete joint observation masks")
        if result.rv_mask is not None:
            df_rv = _restore_observations(df_rv, result.rv_mask, rv=True)
            if len(df_rv) != result.n_rv:
                raise ValueError("radial velocity observation count differs from fit")
            rv_clip_sigma = None
        summary = _sample_joint_mcmc(
            dt,
            df_rv,
            result,
            m1=m1,
            max_period=max_period,
            n_walkers=n_walkers,
            n_steps=n_steps,
            burn=burn,
            rv_clip_sigma=rv_clip_sigma,
            rng=rng,
        )

        orientation = "isotropic inclination, uniform omega and node over full turns"
        limits = "parallax > 1e-4 mas, semimajor axis > 1e-6 mas"
    else:
        summary = _sample_marginalized_is(dt, result, m1=m1, max_period=max_period, n_samples=n_samples, rng=rng)
        orientation = "induced by Gaussian Thiele-Innes coefficients"
        limits = "parallax > 0 mas"
    return replace(
        summary,
        assumptions={
            "scope": "local to fitted solution, competing modes not assessed",
            "noise": "fixed fitted jitter per channel",
            "ess": "Local ensemble lag-pair estimate. Zero indicates frozen coordinates or unresolved autocorrelation. Independent-chain convergence untested."
            if summary.method.endswith("mcmc")
            else "Inverse sum of squared normalized importance weights. Competing modes untested.",
            "mask": "exact retained fit observations"
            if exact
            else "legacy residual reconstruction, exact fit membership unverified",
            "n_transits": len(dt),
            "astrometry_sha256": result.astrometry_mask["retained_sha256"] if result.astrometry_mask else None,
            "rv_sha256": result.rv_mask["retained_sha256"]
            if isinstance(result, JointOrbitResult) and result.rv_mask
            else None,
            "period_days": f"uniform (2, {max_period})",
            "eccentricity": "uniform [0, 0.995)",
            "periastron_phase": "uniform over one cycle",
            "orientation": orientation,
            "truncation": limits,
            "coefficients": "independent zero-mean Gaussian, sigma 1e6 in native units",
        },
    )
