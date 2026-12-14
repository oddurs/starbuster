"""Chronological held-out prediction for screened astrometric model classes."""

from typing import Any

import numpy as np
import pandas as pd
from scipy.optimize import least_squares

from starnoodle.solvers.astrometry import (
    _ordered_observations,
    _period_grid,
    _require_rank,
    _row_digest,
    acceleration_columns,
    design,
    full_jacobian,
    grid_search,
    single_star_columns,
    transit_normal_points,
)
from starnoodle.solvers.eclipse import chronological_folds
from starnoodle.solvers.kepler import DAYS_PER_YEAR

Record = dict[str, Any]
_FIT_ERRORS = (ValueError, RuntimeError, ArithmeticError, np.linalg.LinAlgError)


def validate_prediction_config(
    *,
    acceleration: bool = False,
    n_folds: int = 3,
    min_period: float = 10.0,
    max_period: float = 10000.0,
    top_k: int = 6,
    max_nfev: int = 200,
) -> Record:
    """Fix the model family, common period bounds in days and per-fold budget."""
    if type(acceleration) is not bool or type(n_folds) is not int or n_folds < 2:
        raise ValueError("expected a Boolean acceleration option and at least two folds")
    if type(top_k) is not int or top_k < 1 or type(max_nfev) is not int or max_nfev < 1:
        raise ValueError("positive integer search budgets required")
    lo, hi = float(min_period), float(max_period)
    if not np.isfinite([lo, hi]).all() or not 0 < lo < hi:
        raise ValueError("require finite period limits with 0 < min_period < max_period")
    return {
        "acceleration": acceleration,
        "n_folds": n_folds,
        "min_period": lo,
        "max_period": hi,
        "top_k": top_k,
        "max_nfev": max_nfev,
    }


def _neg2loglik(
    residual: np.ndarray,
    error: np.ndarray,
    jitter: float,
    extra_var: np.ndarray | None = None,
) -> float:
    var = error**2 + jitter**2
    if extra_var is not None:
        var = var + extra_var
    value = float(np.sum(np.log(2 * np.pi * var) + residual**2 / var))
    if not np.isfinite(value):
        raise ValueError("nonfinite Gaussian score")
    return value


def _fit_start(
    train: pd.DataFrame, base: np.ndarray, start: tuple[float, float, float] | None, config: Record
) -> Record:
    """Profile the linear coefficients at each trial orbit and jitter, training data only."""
    w, err = train.w.values, train.err.values
    jitter_cap = max(float(np.ptp(w)), float(err.max()))
    p0 = [float(np.median(err))]
    bounds = ([0.0], [jitter_cap])
    names = ["jitter"]
    span = float(np.ptp(train.t.values) * DAYS_PER_YEAR)
    sin_th, cos_th = np.sin(train.theta.values), np.cos(train.theta.values)
    days = train.t.values * DAYS_PER_YEAR
    if start is not None:
        period, ecc, tp = start
        bounds[0].extend([span / config["max_period"], 0.0, -1.0])
        bounds[1].extend([span / config["min_period"], 0.98, 2.0])
        p0.extend([float(np.clip(span / period, bounds[0][1], bounds[1][1])), ecc, tp / period])
        names.extend(["period", "eccentricity", "phase"])

    def solve(p: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        matrix = base
        if start is not None:
            period = span / p[1]
            matrix = design(
                train, period, p[2], period * (p[3] % 1), base=base, sin_th=sin_th, cos_th=cos_th, t_days=days
            )
        sigma = np.hypot(err, p[0])
        coef, _, rank, _ = np.linalg.lstsq(matrix / sigma[:, None], w / sigma, rcond=1e-12)
        if rank != matrix.shape[1]:
            raise ValueError("rank deficient training design")
        return coef, w - matrix @ coef

    def objective(p: np.ndarray) -> np.ndarray:
        # Include the variance normalization so increased jitter incurs its likelihood cost.
        return np.r_[solve(p)[1] / np.hypot(err, p[0]), np.sqrt(np.log1p((p[0] / err) ** 2))]

    result = least_squares(objective, p0, bounds=bounds, x_scale="jac", max_nfev=config["max_nfev"])
    if not result.success:
        raise RuntimeError(str(result.message))
    active = [name for name, flag in zip(names, result.active_mask, strict=True) if flag]
    p = result.x
    coef, residual = solve(p)
    nll = _neg2loglik(residual, err, p[0])
    zero = p.copy()
    zero[0] = 0.0
    coef0, residual0 = solve(zero)
    nll0 = _neg2loglik(residual0, err, 0.0)
    if nll0 <= nll:
        p, coef, nll = zero, coef0, nll0
        if "jitter" not in active:
            active.append("jitter")
    fit: Record = {
        "linear": coef.tolist(),
        "k": len(coef) + len(p),
        "jitter_mas": float(p[0]),
        "train_neg2loglik": nll,
        "active_bounds": active,
        "nfev": int(result.nfev),
    }
    if start is not None:
        period = float(span / p[1])
        fit.update(period_days=period, eccentricity=float(p[2]), t_periastron_days=float(period * (p[3] % 1)))
    return fit


def _fit_orbit(train: pd.DataFrame, config: Record) -> Record:
    base = acceleration_columns(train) if config["acceleration"] else single_star_columns(train)
    span = float(np.ptp(train.t.values) * DAYS_PER_YEAR)
    lo, hi = config["min_period"], config["max_period"]
    if 4 * max(span, 1.0) * (1 / lo - 1 / hi) > 100000:
        raise ValueError("frequency grid exceeds search budget")
    starts = grid_search(train, hi, min_period=lo, top_k=config["top_k"], base=base)
    fits = []
    failures = []
    for start in starts:
        try:
            fits.append(_fit_start(train, base, start, config))
        except _FIT_ERRORS as exc:
            failures.append(str(exc))
    fit = min(fits, key=lambda item: item["train_neg2loglik"], default={})
    fit.update(
        starts_attempted=len(starts),
        starts_converged=len(fits),
        start_failures=failures,
        grid_periods=len(_period_grid(span, lo, hi)),
    )
    return fit


def _predict(test: pd.DataFrame, fit: Record, acceleration: bool) -> np.ndarray:
    base = acceleration_columns(test) if acceleration else single_star_columns(test)
    if "period_days" in fit:
        base = design(test, fit["period_days"], fit["eccentricity"], fit["t_periastron_days"], base=base)
    return base @ np.array(fit["linear"])


def _laplace_pred_var_from_jac(j_tr: np.ndarray, j_te: np.ndarray) -> np.ndarray | None:
    """Compute exact diag(J_te @ (J_tr^T J_tr)^-1 @ J_te^T) via column-equilibrated SVD."""
    col_norm = np.linalg.norm(j_tr, axis=0)
    if not np.isfinite(col_norm).all() or np.any(col_norm <= 0.0):
        return None
    jac_eq = j_tr / col_norm[None, :]
    if not np.isfinite(jac_eq).all() or not np.isfinite(j_te).all():
        return None
    try:
        _, sv, vt = np.linalg.svd(jac_eq, full_matrices=False)
        _require_rank(sv, j_tr.shape[1])
    except (ValueError, np.linalg.LinAlgError):
        return None
    proj = ((j_te / col_norm[None, :]) @ vt.T) / sv[None, :]
    pred_var = np.sum(proj * proj, axis=1)
    if not np.isfinite(pred_var).all() or np.any(pred_var < 0.0):
        return None
    return pred_var


def _laplace_predictive_variance(
    train: pd.DataFrame | None,
    test: pd.DataFrame,
    model: Record,
    acceleration: bool,
) -> np.ndarray:
    """Linearized Laplace parameter-uncertainty variance on test points, symmetric for null and orbit."""
    zeros = np.zeros(len(test), dtype=float)
    if train is None or train.empty or "linear" not in model or "jitter_mas" not in model:
        return zeros
    jitter = float(model["jitter_mas"])
    sig_tr = np.hypot(train.err.values, jitter)
    if not np.isfinite(sig_tr).all() or np.any(sig_tr <= 0.0):
        return zeros

    base_tr = acceleration_columns(train) if acceleration else single_star_columns(train)
    base_te = acceleration_columns(test) if acceleration else single_star_columns(test)

    if "period_days" not in model:
        j_tr = base_tr / sig_tr[:, None]
        j_te = base_te
        pred_var = _laplace_pred_var_from_jac(j_tr, j_te)
        return pred_var if pred_var is not None else zeros

    per = float(model["period_days"])
    ecc = float(model["eccentricity"])
    tp = float(model["t_periastron_days"])
    coef = np.asarray(model["linear"], dtype=float)
    full = np.concatenate([[per, ecc, tp], coef])
    sin_tr, cos_tr = np.sin(train.theta.values), np.cos(train.theta.values)
    t_tr_days = train.t.values * DAYS_PER_YEAR
    sin_te, cos_te = np.sin(test.theta.values), np.cos(test.theta.values)
    t_te_days = test.t.values * DAYS_PER_YEAR

    j_tr = full_jacobian(base_tr, sin_tr, cos_tr, t_tr_days, sig_tr, full)
    j_te = full_jacobian(base_te, sin_te, cos_te, t_te_days, np.ones(len(test), dtype=float), full)
    pred_var = _laplace_pred_var_from_jac(j_tr, j_te)
    if pred_var is None and ecc < 1e-5:
        # At exact circular orbits (e -> 0), T_p is a gauge rotation of (A, B, F, G).
        keep = [i for i in range(j_tr.shape[1]) if i != 2]
        pred_var = _laplace_pred_var_from_jac(j_tr[:, keep], j_te[:, keep])
    return pred_var if pred_var is not None else zeros


def _scores(
    test: pd.DataFrame,
    orbit: Record,
    null: Record,
    acceleration: bool,
    train: pd.DataFrame | None = None,
) -> Record:
    out: Record = {}
    for name, model, accel in (("orbit", orbit, acceleration), ("null", null, True)):
        residual = test.w.values - _predict(test, model, accel)
        pred_var = _laplace_predictive_variance(train, test, model, accel)
        out[name + "_neg2loglik"] = _neg2loglik(residual, test.err.values, model["jitter_mas"], extra_var=pred_var)
        out[name + "_rms_mas"] = float(np.sqrt(np.mean(residual**2)))
    out["delta_log_score"] = (out["null_neg2loglik"] - out["orbit_neg2loglik"]) / 2
    return out


def _pool(folds: list[Record]) -> Record:
    pooled: Record = {}
    for name in ("orbit", "null"):
        rms = name + "_rms_mas"
        ll = name + "_neg2loglik"
        pooled[rms] = float(
            np.sqrt(np.average([f["scores"][rms] ** 2 for f in folds], weights=[f["n_test"] for f in folds]))
        )
        pooled[ll] = sum(f["scores"][ll] for f in folds)
    pooled["delta_log_score"] = sum(f["scores"]["delta_log_score"] for f in folds)
    pooled["worst_block_delta_log_score"] = min(f["scores"]["delta_log_score"] for f in folds)
    return pooled


def validate_orbit_prediction(
    df_astro: pd.DataFrame,
    *,
    acceleration: bool = False,
    n_folds: int = 3,
    min_period: float = 10.0,
    max_period: float = 10000.0,
    top_k: int = 6,
    max_nfev: int = 200,
) -> Record:
    """Refit on complementary time blocks and score each withheld transit exactly once.

    Supply all loader-quality CCD rows. The caller selects the model family only.
    No period, mask or noise estimate from screening enters a training fold.
    """
    config = validate_prediction_config(
        acceleration=acceleration,
        n_folds=n_folds,
        min_period=min_period,
        max_period=max_period,
        top_k=top_k,
        max_nfev=max_nfev,
    )
    folds: list[Record] = []
    out: Record = {
        "status": "UNAVAILABLE",
        "reason": "insufficient_epochs",
        "n_ccd": len(df_astro),
        "n_transits": 0,
        "n_completed": 0,
        "n_failed_starts": 0,
        "n_failed_null_fits": 0,
        "folds": folds,
        "config": config,
        "pooled": None,
        "promoted": False,
        "assumptions": {
            "scope": "Conditional on screened source and model class. Astrometry only, no independent confirmation.",
            "data": "All supplied CCDs averaged by inverse variance within each transit. No clipping.",
            "validation": "Contiguous epoch blocks. Both interpolation and extrapolation, no time buffer.",
            "noise": "Gaussian Laplace predictive variance with separate training jitters and linearized training-parameter uncertainty; ignores between-transit predictive covariance.",
            "search": "Training-only period grid and finite local starts, eccentricity 0 to 0.98. Count failed orbital starts separately. At least one must converge in each fold.",
            "null": "Seven-parameter constant acceleration plus jitter.",
            "rule": "Local diagnostic. PASS requires lower pooled RMS and higher log score in every block. FAIL for nonpositive pooled log gain. Otherwise WARN.",
        },
    }
    columns = ["t", "theta", "f_al", "w", "err"]
    if not {*columns, "transit_id"}.issubset(df_astro.columns):
        return dict(out, status="ERROR", reason="missing_observation_columns")
    if df_astro.empty:
        return out
    if (
        df_astro.transit_id.isna().any()
        or not np.isfinite(df_astro[columns].to_numpy(dtype=float)).all()
        or (df_astro.err <= 0).any()
    ):
        return dict(out, status="ERROR", reason="invalid_observations")
    ccd_rows, order = _ordered_observations(df_astro, rv=False)
    out["input_sha256"] = _row_digest(ccd_rows, order)
    points = transit_normal_points(df_astro, clip_sigma=None).sort_values(["t", "transit_id"]).reset_index(drop=True)
    out["n_transits"] = len(points)
    if len(np.unique(points.t.values)) < n_folds:
        return out
    rows, _ = _ordered_observations(points, rv=False)
    indices = np.arange(len(points))
    for index, test_idx in enumerate(chronological_folds(points.t.values, n_folds)):
        train_idx = np.setdiff1d(indices, test_idx)
        test = points.iloc[test_idx]
        train = points.iloc[train_idx]
        fold: Record = {
            "fold_index": index,
            "n_train": len(train),
            "n_test": len(test),
            "train_sha256": _row_digest(rows, train_idx),
            "test_sha256": _row_digest(rows, test_idx),
            "test_transit_ids": test.transit_id.astype(str).tolist(),
        }
        folds.append(fold)
        if len(train) <= (15 if acceleration else 13) or np.ptp(train.t.values) == 0:
            fold.update(status="unavailable", reason="insufficient_training_data")
            continue
        try:
            null = _fit_start(train, acceleration_columns(train), None, config)
            null.update(starts_attempted=1, starts_converged=1)
            fold["null"] = null
            orbit = _fit_orbit(train, config)
            fold["orbit"] = orbit
            out["n_failed_starts"] += orbit["starts_attempted"] - orbit["starts_converged"]
            if not orbit["starts_converged"]:
                raise RuntimeError("no converged training orbit")
            fold["scores"] = _scores(test, orbit, null, acceleration, train=train)
            fold["status"] = "scored"
        except _FIT_ERRORS as exc:
            if "null" not in fold:
                out["n_failed_null_fits"] += 1
            fold.update(status="error", reason=str(exc))
    out["n_completed"] = sum(f["status"] == "scored" for f in folds)
    if any(f["status"] == "error" for f in folds):
        return dict(out, status="ERROR", reason="fold_failure")
    if out["n_completed"] != n_folds:
        return dict(out, reason="insufficient_training_data")
    pooled = _pool(folds)
    if pooled["delta_log_score"] <= 0:
        return dict(out, status="FAIL", reason="no_pooled_log_gain", pooled=pooled)
    if pooled["worst_block_delta_log_score"] <= 0 or pooled["orbit_rms_mas"] >= pooled["null_rms_mas"]:
        return dict(out, status="WARN", reason="mixed_prediction", pooled=pooled)
    return dict(out, status="PASS", reason="all_blocks_improved", pooled=pooled)
