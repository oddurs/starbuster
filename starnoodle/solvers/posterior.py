"""Asymmetric Bayesian posterior sampling and correlation matrices for fitted Gaia DR4 orbits.

Uses 3D marginalized Student-t importance sampling (with exact conditional linear draws)
for 12-parameter and 14-parameter astrometric orbits, and 7D marginalized Student-t
importance sampling with 7D marginalized differential-evolution MCMC fallback for
13-parameter joint astrometry + RV orbits.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field, replace

import numpy as np
import pandas as pd
from scipy.special import gammaln, log_ndtr, ndtri_exp

from starnoodle.solvers.astrometry import (
    OrbitResult,
    OrbitWithAccelResult,
    _equilibrated_cov,
    _restore_observations,
    acceleration_columns,
    design,
    full_jacobian,
    linear_fit,
    single_star_columns,
    transit_normal_points,
)
from starnoodle.solvers.kepler import (
    AU_PER_DAY_TO_KM_S,
    DAYS_PER_YEAR,
    align_omega_node,
    astrometric_mass_function,
    campbell,
    companion_mass,
    eccentric_anomaly,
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


def _safe_cholesky(mat: np.ndarray, *, label: str = "covariance matrix") -> np.ndarray:
    """Cholesky factor of a symmetric matrix with escalating diagonal jitter fallback."""
    sym = 0.5 * (mat + mat.T)
    diag_scale = np.maximum(np.abs(np.diag(sym)), 1.0)
    for eps in (0.0, 1e-14, 1e-12, 1e-10, 1e-8, 1e-6, 1e-4):
        try:
            return np.linalg.cholesky(sym if eps == 0.0 else sym + np.diag(eps * diag_scale))
        except np.linalg.LinAlgError:
            continue
    raise RuntimeError(f"{label} is not positive definite")


def _demc_mcmc(
    log_prob_batch,
    init_pos: np.ndarray,
    scale_vec: np.ndarray,
    *,
    n_steps: int,
    burn: int,
    rng: np.random.Generator,
) -> tuple[np.ndarray, float, float]:
    """Vectorized ter Braak (2006) Differential-Evolution MCMC ensemble sampler."""
    n_walkers, n_dim = init_pos.shape
    half = n_walkers // 2
    if not 0 <= burn < n_steps:
        raise ValueError("MCMC requires 0 <= burn < n_steps")
    if half < 2:
        raise ValueError("DE-MC requires at least 4 walkers")
    if not np.isfinite(init_pos).all() or np.linalg.matrix_rank(init_pos - init_pos[0]) != n_dim:
        raise ValueError("MCMC initial ensemble does not span parameter space")
    pos = init_pos.copy()
    lp = np.asarray(log_prob_batch(pos), dtype=float)
    if not np.isfinite(lp).all():
        raise ValueError("MCMC initial ensemble outside posterior support")

    gamma0 = 2.38 / np.sqrt(2.0 * n_dim)
    jitter_scale = 1e-4 * np.maximum(np.asarray(scale_vec, dtype=float), 1e-12)

    def _demc_run(
        start_pos: np.ndarray,
        start_lp: np.ndarray,
        *,
        total_steps: int,
        burn_steps: int,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, float, float]:
        pos = start_pos.copy()
        lp = start_lp.copy()
        chain = np.empty((total_steps, n_walkers, n_dim), dtype=float)
        n_accept = 0
        n_total = 0

        for step in range(total_steps):
            for batch in (0, 1):
                active = np.arange(0, half) if batch == 0 else np.arange(half, n_walkers)
                comp = np.arange(half, n_walkers) if batch == 0 else np.arange(0, half)
                m = len(active)
                i1 = rng.integers(0, len(comp), size=m)
                i2 = (i1 + rng.integers(1, len(comp), size=m)) % len(comp)
                r1 = comp[i1]
                r2 = comp[i2]
                # Symmetric random scale preserves exact detailed balance: 10% mode jumps (gamma=1),
                # 90% draws in [0.4, 1.0] * gamma0 to follow curved ridges without stalling.
                gam = np.where(rng.random(m) < 0.10, 1.0, gamma0 * rng.uniform(0.4, 1.0, size=m))
                eps = rng.normal(0.0, jitter_scale, size=(m, n_dim))
                proposals = pos[active] + gam[:, None] * (pos[r1] - pos[r2]) + eps
                lp_prop = np.asarray(log_prob_batch(proposals), dtype=float)
                accept = np.isfinite(lp_prop) & (np.log(rng.random(m)) < (lp_prop - lp[active]))
                if np.any(accept):
                    acc_idx = active[accept]
                    pos[acc_idx] = proposals[accept]
                    lp[acc_idx] = lp_prop[accept]
                n_accept += int(np.sum(accept))
                n_total += m
            chain[step] = pos

        post = chain[burn_steps:]
        return post, pos, lp, _sokal_ess(post), float(n_accept / max(n_total, 1))

    post_chain, end_pos, end_lp, ess, acc_rate = _demc_run(pos, lp, total_steps=n_steps, burn_steps=burn)
    # If a heavy long-period tail still has unresolved autocorrelation, continue the burned-in chain once.
    if n_steps >= 1000 and ess < 500.0:
        ext_steps = max(n_steps, 4000)
        ext_post, _, _, ext_ess, ext_acc = _demc_run(end_pos, end_lp, total_steps=ext_steps, burn_steps=0)
        if ext_ess > ess:
            post_chain = ext_post
            ess = ext_ess
            acc_rate = ext_acc
    return post_chain, ess, acc_rate


def _summarize_draws(
    *,
    method: str,
    ess: float,
    acceptance_rate: float,
    param_draws: dict[str, np.ndarray],
    weights: np.ndarray,
    ref_node: float,
    ref_omega: float,
    joint: bool | None = None,
) -> PosteriorSummary:
    # Only sky positions are invariant to a simultaneous half-turn.
    is_joint = (
        method in ("goodman_weare_mcmc", "marginalized_joint_student_t_is", "marginalized_joint_demc")
        if joint is None
        else bool(joint)
    )
    node_span = 360.0 if is_joint else 180.0
    param_draws = param_draws.copy()
    if "arg_periastron" in param_draws and "pos_ascending_node" in param_draws:
        omega, node = param_draws["arg_periastron"], param_draws["pos_ascending_node"]
        if not is_joint:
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
    cov = _equilibrated_cov(jac)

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
        joint=False,
    )


@dataclass(frozen=True)
class _JointMarginalizedModel:
    """Analytically marginalized 7D joint astro+RV posterior with exact 6D linear conditional draws."""

    t_days: np.ndarray
    s_w: np.ndarray
    c_w: np.ndarray
    b4_w: np.ndarray
    chol4: np.ndarray
    c4_y: np.ndarray
    c4_f: np.ndarray
    y_res: np.ndarray
    f_res: np.ndarray
    t_rv_days: np.ndarray
    sig_v: np.ndarray
    e_v: np.ndarray
    g_gamma: float
    gam_y: float
    yv_res: np.ndarray
    tp_ref: float
    wr_ref: float
    or_ref: float
    max_period: float
    log_norm_const: float

    def eval_phi7_batch(
        self,
        phi7: np.ndarray,
        *,
        chunk_size: int = 1024,
    ) -> np.ndarray:
        """Evaluate exact marginalized log p(phi7) up to the constant log_norm_const."""
        n_pts = len(phi7)
        lp_out = np.full(n_pts, -np.inf, dtype=float)
        for start in range(0, n_pts, chunk_size):
            end = min(start + chunk_size, n_pts)
            lp_sub, _ = self._eval_chunk(phi7[start:end], need_conditional=False)
            lp_out[start:end] = lp_sub
        return lp_out

    def draw_conditional(
        self,
        phi7: np.ndarray,
        rng: np.random.Generator,
        *,
        chunk_size: int = 1024,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        """Draw exact conditional (a0, gamma, c4, log_p) given phi7 samples."""
        n_pts = len(phi7)
        a0_out = np.full(n_pts, np.nan, dtype=float)
        gam_out = np.full(n_pts, np.nan, dtype=float)
        c4_out = np.full((n_pts, 4), np.nan, dtype=float)
        lp_out = np.full(n_pts, -np.inf, dtype=float)
        inv_sqrt_g_gam = 1.0 / np.sqrt(self.g_gamma)

        for start in range(0, n_pts, chunk_size):
            end = min(start + chunk_size, n_pts)
            lp_sub, cond = self._eval_chunk(phi7[start:end], need_conditional=True)
            lp_out[start:end] = lp_sub
            if cond is None:
                continue
            idx, plx_ok, mu_a0, sig_a0, log_trunc, gam_u, c4_u = cond
            m = len(idx)
            u = rng.uniform(1e-15, 1.0 - 1e-15, size=m)
            z_a0 = -ndtri_exp(np.log(u) + log_trunc)
            a0_d = np.maximum(mu_a0 + sig_a0 * z_a0, 1e-6 + 1e-15)
            gam_d = (self.gam_y - a0_d * gam_u) + rng.standard_normal(m) * inv_sqrt_g_gam
            c4_mean = (self.c4_y[None, :] - plx_ok[:, None] * self.c4_f[None, :]) - a0_d[:, None] * c4_u
            c4_eps = np.linalg.solve(self.chol4.T, rng.standard_normal((4, m))).T
            c4_d = c4_mean + c4_eps
            out_idx = start + idx
            a0_out[out_idx] = a0_d
            gam_out[out_idx] = gam_d
            c4_out[out_idx] = c4_d
        return a0_out, gam_out, c4_out, lp_out

    def _eval_chunk(
        self,
        phi7: np.ndarray,
        *,
        need_conditional: bool,
    ) -> tuple[
        np.ndarray,
        tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None,
    ]:
        m_tot = len(phi7)
        lp_out = np.full(m_tot, -np.inf, dtype=float)
        if m_tot == 0:
            return lp_out, None
        per = phi7[:, 0]
        ecc = phi7[:, 1]
        tp = phi7[:, 2]
        plx = phi7[:, 3]
        inc_r = phi7[:, 4]
        wr = phi7[:, 5]
        or_ = phi7[:, 6]
        in_supp = (
            np.isfinite(phi7).all(axis=1)
            & (per > 2.0)
            & (per < self.max_period)
            & (ecc >= 0.0)
            & (ecc < 0.995)
            & (tp >= self.tp_ref - 0.5 * per)
            & (tp < self.tp_ref + 0.5 * per)
            & (plx > 1e-4)
            & (inc_r > 0.0)
            & (inc_r < np.pi)
            & (wr >= self.wr_ref - np.pi)
            & (wr < self.wr_ref + np.pi)
            & (or_ >= self.or_ref - np.pi)
            & (or_ < self.or_ref + np.pi)
        )
        if not np.any(in_supp):
            return lp_out, None

        idx = np.flatnonzero(in_supp)
        per_ok = per[idx]
        ecc_ok = ecc[idx]
        tp_ok = tp[idx]
        plx_ok = plx[idx]
        inc_ok = inc_r[idx]
        wr_ok = wr[idx]
        or_ok = or_[idx]

        cw, sw = np.cos(wr_ok), np.sin(wr_ok)
        co, so = np.cos(or_ok), np.sin(or_ok)
        ci, si = np.cos(inc_ok), np.sin(inc_ok)
        aa = cw * co - sw * so * ci
        bb = cw * so + sw * co * ci
        ff = -sw * co - cw * so * ci
        gg = -sw * so + cw * co * ci

        x_a, y_a = kepler_xy(self.t_days[None, :], per_ok[:, None], ecc_ok[:, None], tp_ok[:, None])
        u_w = (bb[:, None] * x_a + gg[:, None] * y_a) * self.s_w[None, :] + (
            aa[:, None] * x_a + ff[:, None] * y_a
        ) * self.c_w[None, :]

        rhs_u = u_w @ self.b4_w
        c4_u = np.linalg.solve(self.chol4.T, np.linalg.solve(self.chol4, rhs_u.T)).T
        u_res = u_w - c4_u @ self.b4_w.T
        prec_a = np.sum(u_res * u_res, axis=-1) + _COEFFICIENT_PRECISION * np.sum(c4_u * c4_u, axis=-1)
        u_dot_y = u_res @ self.y_res + _COEFFICIENT_PRECISION * (c4_u @ self.c4_y)
        u_dot_f = u_res @ self.f_res + _COEFFICIENT_PRECISION * (c4_u @ self.c4_f)
        b_a = u_dot_y - plx_ok * u_dot_f

        e_rv = eccentric_anomaly(self.t_rv_days[None, :], per_ok[:, None], ecc_ok[:, None], tp_ok[:, None])
        sin_e, cos_e = np.sin(e_rv), np.cos(e_rv)
        denom = 1.0 - ecc_ok[:, None] * cos_e
        n_rad = (2.0 * np.pi / per_ok)[:, None]
        xdot = -sin_e / denom * n_rad
        ydot = np.sqrt(1.0 - ecc_ok[:, None] ** 2) * cos_e / denom * n_rad
        u_v = ((AU_PER_DAY_TO_KM_S * si / plx_ok)[:, None] * (sw[:, None] * xdot + cw[:, None] * ydot)) / self.sig_v[
            None, :
        ]

        gam_u = (u_v @ self.e_v) / self.g_gamma
        uv_res = u_v - gam_u[:, None] * self.e_v[None, :]
        prec_v = np.sum(uv_res * uv_res, axis=-1) + _COEFFICIENT_PRECISION * (gam_u * gam_u)
        b_v = uv_res @ self.yv_res + _COEFFICIENT_PRECISION * (gam_u * self.gam_y)

        prec_a0 = prec_a + prec_v + _COEFFICIENT_PRECISION
        mu_a0 = (b_a + b_v) / prec_a0
        sig_a0 = 1.0 / np.sqrt(prec_a0)

        r_a_opt = (self.y_res[None, :] - plx_ok[:, None] * self.f_res[None, :]) - mu_a0[:, None] * u_res
        c4_opt = (self.c4_y[None, :] - plx_ok[:, None] * self.c4_f[None, :]) - mu_a0[:, None] * c4_u
        r_v_opt = self.yv_res[None, :] - mu_a0[:, None] * uv_res
        gam_opt = self.gam_y - mu_a0 * gam_u
        s_min = (
            np.sum(r_a_opt * r_a_opt, axis=-1)
            + np.sum(r_v_opt * r_v_opt, axis=-1)
            + _COEFFICIENT_PRECISION
            * (np.sum(c4_opt * c4_opt, axis=-1) + gam_opt * gam_opt + mu_a0 * mu_a0 + plx_ok * plx_ok)
        )
        log_trunc = log_ndtr((mu_a0 - 1e-6) / sig_a0)
        lp_ok = -np.log(per_ok) + np.log(si) - 0.5 * s_min - 0.5 * np.log(prec_a0) + log_trunc
        lp_out[idx] = lp_ok
        if need_conditional:
            return lp_out, (idx, plx_ok, mu_a0, sig_a0, log_trunc, gam_u, c4_u)
        return lp_out, None


def _build_joint_marginalized_model(
    dt: pd.DataFrame,
    df_rv: pd.DataFrame,
    result: JointOrbitResult,
    max_period: float,
) -> tuple[_JointMarginalizedModel, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Pre-factor constant nuisance Gram matrices for exact 7D joint marginalization."""
    w = dt.w.values.astype(float)
    err = dt.err.values.astype(float)
    sig_a = np.hypot(err, result.jitter)
    sin_th, cos_th = np.sin(dt.theta.values.astype(float)), np.cos(dt.theta.values.astype(float))
    t_days = dt.t.values.astype(float) * DAYS_PER_YEAR
    base = single_star_columns(dt)
    b4 = base[:, [0, 1, 3, 4]]
    f_al = base[:, 2]

    t_rv_days = df_rv["t"].values.astype(float) * DAYS_PER_YEAR
    v_obs = df_rv["rv"].values.astype(float)
    v_err = df_rv["rv_err"].values.astype(float)
    sig_v = np.hypot(v_err, result.rv_jitter_kms)

    b4_w = b4 / sig_a[:, None]
    f_w = f_al / sig_a
    y_w = w / sig_a
    c_w = cos_th / sig_a
    s_w = sin_th / sig_a

    g4 = b4_w.T @ b4_w + _COEFFICIENT_PRECISION * np.eye(4)
    chol4 = _safe_cholesky(g4, label="astrometric nuisance Gram matrix")
    c4_y = np.linalg.solve(chol4.T, np.linalg.solve(chol4, b4_w.T @ y_w))
    c4_f = np.linalg.solve(chol4.T, np.linalg.solve(chol4, b4_w.T @ f_w))
    y_res = y_w - b4_w @ c4_y
    f_res = f_w - b4_w @ c4_f

    e_v = 1.0 / sig_v
    y_v = v_obs / sig_v
    g_gamma = float(e_v @ e_v) + _COEFFICIENT_PRECISION
    gam_y = float(e_v @ y_v) / g_gamma
    yv_res = y_v - gam_y * e_v

    log_norm_const = float(3.0 * np.log(2.0 * np.pi) - np.sum(np.log(np.diag(chol4))) - 0.5 * np.log(g_gamma))
    model = _JointMarginalizedModel(
        t_days=t_days,
        s_w=s_w,
        c_w=c_w,
        b4_w=b4_w,
        chol4=chol4,
        c4_y=c4_y,
        c4_f=c4_f,
        y_res=y_res,
        f_res=f_res,
        t_rv_days=t_rv_days,
        sig_v=sig_v,
        e_v=e_v,
        g_gamma=g_gamma,
        gam_y=gam_y,
        yv_res=yv_res,
        tp_ref=float(result.t_periastron % result.period),
        wr_ref=float(np.radians(result.arg_periastron % 360.0)),
        or_ref=float(np.radians(result.pos_ascending_node % 360.0)),
        max_period=float(max_period),
        log_norm_const=log_norm_const,
    )
    return model, base, w, err, sig_a, sin_th, cos_th


def _sample_joint_marginalized(
    dt: pd.DataFrame,
    df_rv: pd.DataFrame,
    result: JointOrbitResult,
    *,
    m1: float | None,
    max_period: float,
    n_samples: int | None,
    n_walkers: int,
    n_steps: int,
    burn: int,
    rv_clip_sigma: float | None,
    rng: np.random.Generator,
) -> PosteriorSummary:
    """7D marginalized Student-t IS + 7D DE-MC fallback with exact 6D conditional linear draws."""
    if rv_clip_sigma is not None and len(df_rv) > result.n_rv:
        t_rv_raw = df_rv["t"].values.astype(float) * DAYS_PER_YEAR
        v_raw = df_rv["rv"].values.astype(float)
        v_err_raw = df_rv["rv_err"].values.astype(float)
        v_mod0 = radial_velocity_model(
            t_rv_raw,
            result.period,
            result.eccentricity,
            result.t_periastron,
            result.parallax,
            result.semi_major_axis,
            result.inclination,
            result.arg_periastron,
            result.gamma_kms,
        )
        resid_v = v_raw - v_mod0
        mad_sig = 1.4826 * float(np.median(np.abs(resid_v - float(np.median(resid_v)))))
        inlier_rv = np.abs(resid_v) <= rv_clip_sigma * np.hypot(v_err_raw, mad_sig)
        if int(np.sum(inlier_rv)) >= 4:
            df_rv = df_rv.loc[inlier_rv].reset_index(drop=True)

    model, base, w, err, sig_a, sin_th, cos_th = _build_joint_marginalized_model(dt, df_rv, result, max_period)
    t_days = model.t_days
    t_rv_days = model.t_rv_days
    v_obs = df_rv["rv"].values.astype(float)
    sig_v = model.sig_v

    aa0, bb0, ff0, gg0 = thiele_innes(
        result.semi_major_axis,
        result.inclination,
        result.arg_periastron % 360.0,
        result.pos_ascending_node % 360.0,
    )
    x0, y0 = kepler_xy(t_days, result.period, result.eccentricity, model.tp_ref)
    w_orb0 = (bb0 * x0 + gg0 * y0) * sin_th + (aa0 * x0 + ff0 * y0) * cos_th
    c5, _ = linear_fit(base, w - w_orb0, err, result.jitter)

    inc_ref = float(np.radians(result.inclination))
    phi7_map = np.array(
        [
            result.period,
            float(np.clip(result.eccentricity, 0.0, 0.994)),
            model.tp_ref,
            result.parallax,
            inc_ref,
            model.wr_ref,
            model.or_ref,
        ],
        dtype=float,
    )
    if not (result.semi_major_axis > 1e-6 and np.isfinite(model.eval_phi7_batch(phi7_map[None, :])[0])):
        raise ValueError("fitted joint orbit outside posterior support")

    use_poincare = bool(result.eccentricity < 0.25)
    l0_ref = float(model.wr_ref - 2.0 * np.pi * model.tp_ref / result.period)

    if use_poincare:
        h0 = float(result.eccentricity * np.cos(model.wr_ref))
        k0 = float(result.eccentricity * np.sin(model.wr_ref))
        p_map13 = np.array(
            [
                result.period,
                h0,
                k0,
                l0_ref,
                float(c5[0]),
                float(c5[1]),
                result.parallax,
                result.pmra,
                result.pmdec,
                result.semi_major_axis,
                inc_ref,
                model.or_ref,
                result.gamma_kms,
            ],
            dtype=float,
        )

        def _resid13(p: np.ndarray) -> np.ndarray:
            per, h_c, k_c, l0, da, dd, plx, pma, pmd, a0, inc_r, or_, gam = p
            ecc = float(np.hypot(h_c, k_c))
            wr = 0.0 if ecc < 1e-12 else float(np.arctan2(k_c, h_c))
            tp = float(per * (wr - l0) / (2.0 * np.pi))
            aa, bb, ff, gg = thiele_innes(a0, np.degrees(inc_r), np.degrees(wr), np.degrees(or_))
            xx, yy = kepler_xy(t_days, per, ecc, tp)
            w_mod = (
                base @ np.array([da, dd, plx, pma, pmd]) + (bb * xx + gg * yy) * sin_th + (aa * xx + ff * yy) * cos_th
            )
            v_mod = radial_velocity_model(t_rv_days, per, ecc, tp, plx, a0, np.degrees(inc_r), np.degrees(wr), gam)
            return np.concatenate([(w - w_mod) / sig_a, (v_obs - v_mod) / sig_v])

        pos_cols = (0, 6, 9, 10)
        inc_col = 10
        ecc_col = -1
        idx7 = [0, 1, 2, 3, 6, 10, 11]
    else:
        p_map13 = np.array(
            [
                result.period,
                float(np.clip(result.eccentricity, 1e-4, 0.994)),
                model.tp_ref,
                float(c5[0]),
                float(c5[1]),
                result.parallax,
                result.pmra,
                result.pmdec,
                result.semi_major_axis,
                inc_ref,
                model.wr_ref,
                model.or_ref,
                result.gamma_kms,
            ],
            dtype=float,
        )

        def _resid13(p: np.ndarray) -> np.ndarray:
            per, ecc, tp, da, dd, plx, pma, pmd, a0, inc_r, wr, or_, gam = p
            aa, bb, ff, gg = thiele_innes(a0, np.degrees(inc_r), np.degrees(wr), np.degrees(or_))
            xx, yy = kepler_xy(t_days, per, ecc, tp)
            w_mod = (
                base @ np.array([da, dd, plx, pma, pmd]) + (bb * xx + gg * yy) * sin_th + (aa * xx + ff * yy) * cos_th
            )
            v_mod = radial_velocity_model(t_rv_days, per, ecc, tp, plx, a0, np.degrees(inc_r), np.degrees(wr), gam)
            return np.concatenate([(w - w_mod) / sig_a, (v_obs - v_mod) / sig_v])

        pos_cols = (0, 5, 8, 9)
        inc_col = 9
        ecc_col = 1
        idx7 = [0, 1, 2, 5, 9, 10, 11]

    f0_13 = _resid13(p_map13)
    jac13 = np.empty((len(w) + len(v_obs), 13), dtype=float)
    for k in range(13):
        step = np.zeros(13, dtype=float)
        h_s = 1e-6 * max(abs(float(p_map13[k])), 1e-3)
        step[k] = h_s
        if (k == ecc_col and p_map13[k] - h_s < 0.0) or (k in pos_cols and p_map13[k] - h_s <= 0.0):
            jac13[:, k] = (_resid13(p_map13 + step) - f0_13) / h_s
        elif (k == ecc_col and p_map13[k] + h_s >= 0.999) or (k == inc_col and p_map13[k] + h_s >= np.pi):
            jac13[:, k] = (f0_13 - _resid13(p_map13 - step)) / h_s
        else:
            jac13[:, k] = (_resid13(p_map13 + step) - _resid13(p_map13 - step)) / (2.0 * h_s)

    cov13 = _equilibrated_cov(jac13)
    mu7 = p_map13[idx7].copy()
    cov7 = 0.5 * (cov13[np.ix_(idx7, idx7)] + cov13[np.ix_(idx7, idx7)].T)
    chol7 = _safe_cholesky(cov7, label="joint covariance matrix")
    log_det7 = 2.0 * float(np.sum(np.log(np.diag(chol7))))

    def _to_phi7(pts: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Map sampling coordinates -> (valid_mask, phi7_valid, log_jacobian_valid)."""
        if not use_poincare:
            ok = np.isfinite(pts).all(axis=1)
            return ok, pts[ok], np.zeros(int(np.sum(ok)), dtype=float)
        per = pts[:, 0]
        h_c = pts[:, 1]
        k_c = pts[:, 2]
        l0 = pts[:, 3]
        plx = pts[:, 4]
        inc_r = pts[:, 5]
        or_ = pts[:, 6]
        ecc = np.hypot(h_c, k_c)
        ok = (
            np.isfinite(pts).all(axis=1)
            & (per > 2.0)
            & (per < max_period)
            & (ecc > 0.0)
            & (ecc < 0.995)
            & (l0 >= l0_ref - np.pi)
            & (l0 < l0_ref + np.pi)
            & (plx > 1e-4)
            & (inc_r > 0.0)
            & (inc_r < np.pi)
            & (or_ >= model.or_ref - np.pi)
            & (or_ < model.or_ref + np.pi)
        )
        if not np.any(ok):
            return ok, np.empty((0, 7), dtype=float), np.empty(0, dtype=float)
        per_ok = per[ok]
        ecc_ok = ecc[ok]
        wr_ok = model.wr_ref + ((np.arctan2(k_c[ok], h_c[ok]) - model.wr_ref + np.pi) % (2.0 * np.pi) - np.pi)
        tp_raw = per_ok * (wr_ok - l0[ok]) / (2.0 * np.pi)
        tp_ok = model.tp_ref + ((tp_raw - model.tp_ref + 0.5 * per_ok) % per_ok - 0.5 * per_ok)
        phi7 = np.column_stack([per_ok, ecc_ok, tp_ok, plx[ok], inc_r[ok], wr_ok, or_[ok]])
        # Exact Jacobian |d(P, e, Tp, w) / d(P, h, k, L0)| = P / (2*pi*e).
        # Combined with the -log(P) phase prior inside eval_phi7_batch, this yields -log(e) + const.
        log_jac = np.log(per_ok) - np.log(ecc_ok) - np.log(2.0 * np.pi)
        return ok, phi7, log_jac

    def _eval_space_batch(pts: np.ndarray) -> np.ndarray:
        lp = np.full(len(pts), -np.inf, dtype=float)
        ok, phi7, log_jac = _to_phi7(pts)
        if len(phi7) > 0:
            lp[ok] = model.eval_phi7_batch(phi7) + log_jac
        return lp

    df_t = 5.0
    log_q_const = float(gammaln(0.5 * (df_t + 7.0)) - gammaln(0.5 * df_t) - 3.5 * np.log(df_t * np.pi) - 0.5 * log_det7)

    def _draw_is_batch(n_batch: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        g_draws = rng.standard_normal((n_batch, 7))
        chi2_draws = rng.chisquare(df_t, size=n_batch)
        props = mu7[None, :] + (g_draws @ chol7.T) / np.sqrt(chi2_draws / df_t)[:, None]
        lp = _eval_space_batch(props)
        ok = np.isfinite(lp)
        props_ok = props[ok]
        lp_ok = lp[ok]
        if len(props_ok) == 0:
            return props_ok, lp_ok, np.empty(0, dtype=float)
        diff = props_ok - mu7[None, :]
        z_mahal = np.linalg.solve(chol7, diff.T)
        quad = np.sum(z_mahal**2, axis=0)
        lq_ok = log_q_const - 0.5 * (df_t + 7.0) * np.log1p(quad / df_t)
        return props_ok, lp_ok, lq_ok

    n_is = 8000 if n_samples is None else int(n_samples)
    props_ok, lp_ok, lq_ok = _draw_is_batch(n_is)
    if len(props_ok) < 50:
        extra_p, extra_lp, extra_lq = _draw_is_batch(max(n_is, 8000))
        props_ok = np.vstack([props_ok, extra_p]) if len(extra_p) else props_ok
        lp_ok = np.concatenate([lp_ok, extra_lp]) if len(extra_lp) else lp_ok
        lq_ok = np.concatenate([lq_ok, extra_lq]) if len(extra_lq) else lq_ok

    def _is_weights(lp_arr: np.ndarray, lq_arr: np.ndarray) -> tuple[np.ndarray, float]:
        lw = lp_arr - lq_arr
        lw_shift = lw - float(np.max(lw))
        w_arr = np.exp(lw_shift)
        w_arr /= float(np.sum(w_arr))
        return w_arr, float(1.0 / np.sum(w_arr**2))

    if len(props_ok) > 0:
        weights, ess = _is_weights(lp_ok, lq_ok)
        if 250.0 <= ess < 500.0:
            extra_p, extra_lp, extra_lq = _draw_is_batch(n_is)
            if len(extra_p) > 0:
                props_ok = np.vstack([props_ok, extra_p])
                lp_ok = np.concatenate([lp_ok, extra_lp])
                lq_ok = np.concatenate([lq_ok, extra_lq])
                weights, ess = _is_weights(lp_ok, lq_ok)
    else:
        weights = np.empty(0, dtype=float)
        ess = 0.0

    selected_pts = props_ok
    method = "marginalized_joint_student_t_is"
    acc_rate = 1.0

    # Fall back to 7D marginalized DE-MC when nonlinear ridges or high eccentricity depress IS ESS.
    if ess < 500.0:
        use_full_budget = n_steps >= 1000
        nw = max(int(n_walkers), 48 if use_full_budget else 28)
        if nw % 2 == 1:
            nw += 1
        demc_steps = max(int(n_steps), 2800) if use_full_budget else int(n_steps)
        demc_burn = max(int(burn), demc_steps // 4) if use_full_budget else int(burn)

        init_list: list[np.ndarray] = []
        # Seed up to half the walkers from high-density IS draws (never low-density tail outliers).
        if len(props_ok) > 0:
            hpd_mask = lp_ok >= float(np.max(lp_ok)) - 12.0
            hpd_idx = np.flatnonzero(hpd_mask & (weights > 0.0))
            if len(hpd_idx) >= 4:
                p_hpd = weights[hpd_idx]
                p_sum = float(np.sum(p_hpd))
                if p_sum > 0.0:
                    n_seed_is = min(nw // 2, int(np.sum(p_hpd > 1e-12 * p_sum)))
                    if n_seed_is > 0:
                        chosen = rng.choice(hpd_idx, size=n_seed_is, replace=False, p=p_hpd / p_sum)
                        for idx_c in chosen:
                            init_list.append(props_ok[idx_c].copy())

        while len(init_list) < nw:
            placed = False
            for scale in (0.5, 0.25, 0.1, 0.03, 0.01, 1e-3, 1e-4, 1e-5):
                for _ in range(30):
                    cand = mu7 + scale * (chol7 @ rng.standard_normal(7))
                    if np.isfinite(_eval_space_batch(cand[None, :])[0]):
                        init_list.append(cand)
                        placed = True
                        break
                if placed:
                    break
            if not placed:
                break

        if len(init_list) == nw:
            init_pos = np.asarray(init_list, dtype=float)
            if np.linalg.matrix_rank(init_pos - init_pos[0]) < 7:
                for i in range(nw):
                    for scale in (0.25, 0.1, 0.03, 0.01, 1e-3, 1e-4):
                        cand = mu7 + scale * (chol7 @ rng.standard_normal(7))
                        if np.isfinite(_eval_space_batch(cand[None, :])[0]):
                            init_pos[i] = cand
                            break
            scale_vec = np.sqrt(np.maximum(np.diag(cov7), 1e-24))
            post_chain, chain_ess, chain_acc = _demc_mcmc(
                _eval_space_batch,
                init_pos,
                scale_vec,
                n_steps=demc_steps,
                burn=demc_burn,
                rng=rng,
            )
            if chain_ess > ess or len(selected_pts) == 0:
                total_draws = post_chain.shape[0] * nw
                stride = max(1, total_draws // 16000)
                flat = post_chain[::stride].reshape(-1, 7)
                selected_pts = flat
                weights = np.full(len(flat), 1.0 / len(flat), dtype=float)
                ess = min(chain_ess, float(len(flat)))
                acc_rate = chain_acc
                method = "marginalized_joint_demc"

    if len(selected_pts) == 0:
        raise RuntimeError("no valid joint posterior draws")

    ok_phi, phi7_draws, _ = _to_phi7(selected_pts)
    if not np.all(ok_phi):
        weights = weights[ok_phi]
        weights /= float(np.sum(weights))
    a0_arr, gam_arr, _, lp_cond = model.draw_conditional(phi7_draws, rng)
    keep = np.isfinite(lp_cond) & np.isfinite(a0_arr) & np.isfinite(gam_arr)
    if not np.any(keep):
        raise RuntimeError("no valid conditional joint draws")
    if not np.all(keep):
        phi7_draws = phi7_draws[keep]
        a0_arr = a0_arr[keep]
        gam_arr = gam_arr[keep]
        weights = weights[keep]
        weights /= float(np.sum(weights))
        if method == "marginalized_joint_student_t_is":
            ess = float(1.0 / np.sum(weights**2))
        else:
            ess = min(ess, float(len(weights)))

    per_arr = phi7_draws[:, 0]
    ecc_arr = phi7_draws[:, 1]
    tp_arr = phi7_draws[:, 2]
    plx_arr = phi7_draws[:, 3]
    inc_arr = phi7_draws[:, 4]
    wr_arr = phi7_draws[:, 5]
    or_arr = phi7_draws[:, 6]
    fm = astrometric_mass_function(a0_arr, plx_arr, per_arr)

    draws: dict[str, np.ndarray] = {
        "period": per_arr,
        "eccentricity": ecc_arr,
        "t_periastron": tp_arr,
        "semi_major_axis": a0_arr,
        "inclination": np.degrees(inc_arr),
        "arg_periastron": np.degrees(wr_arr) % 360.0,
        "pos_ascending_node": np.degrees(or_arr) % 360.0,
        "parallax": plx_arr,
        "gamma_kms": gam_arr,
        "mass_function": fm,
    }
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
        joint=True,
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
    n_samples: int | None = None,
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
        summary = _sample_joint_marginalized(
            dt,
            df_rv,
            result,
            m1=m1,
            max_period=max_period,
            n_samples=n_samples,
            n_walkers=n_walkers,
            n_steps=n_steps,
            burn=burn,
            rv_clip_sigma=rv_clip_sigma,
            rng=rng,
        )

        orientation = "isotropic inclination, uniform omega and node over full turns"
        limits = "parallax > 1e-4 mas, semimajor axis > 1e-6 mas"
    else:
        astro_samples = 4000 if n_samples is None else int(n_samples)
        summary = _sample_marginalized_is(dt, result, m1=m1, max_period=max_period, n_samples=astro_samples, rng=rng)
        orientation = "induced by Gaussian Thiele-Innes coefficients"
        limits = "parallax > 0 mas"
    return replace(
        summary,
        assumptions={
            "scope": "local to fitted solution, competing modes not assessed",
            "noise": "fixed fitted jitter per channel",
            "ess": "Local ensemble lag-pair estimate. Zero indicates frozen coordinates or unresolved autocorrelation. Independent-chain convergence untested."
            if summary.method.endswith(("mcmc", "demc"))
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
