"""Conditional RV period alternatives on one fixed observation set."""

from collections.abc import Mapping, Sequence
from typing import Any

import numpy as np
import pandas as pd
from scipy.optimize import least_squares

from starnoodle.solvers.astrometry import _observation_mask, _ordered_observations, _period_grid
from starnoodle.solvers.kepler import DAYS_PER_YEAR
from starnoodle.solvers.radial_velocity import _rv_design, rv_grid_search


def predict_rv_mode(mode: Mapping[str, Any], t_days: Sequence[float] | np.ndarray) -> np.ndarray:
    """Predict the fitted velocity in km/s at TCB days from J2017.5."""
    times = np.asarray(t_days, dtype=float)
    if times.ndim != 1 or not np.isfinite(times).all():
        raise ValueError("prediction epochs must be a finite vector")
    if times.size == 0:
        return np.empty(0)
    e = mode["eccentricity"]
    matrix = _rv_design(times, mode["period_days"], e, mode["t_periastron_days"])
    omega = np.radians(mode["arg_periastron_deg"])
    return mode["gamma_kms"] + mode["semi_amplitude_kms"] * (
        (matrix[:, 1] + e) * np.cos(omega) - matrix[:, 2] * np.sin(omega)
    )


def _fit(
    time: np.ndarray,
    velocity: np.ndarray,
    error: np.ndarray,
    limits: tuple[float, float],
    start: tuple[float, float, float] | None,
    max_nfev: int,
) -> dict[str, Any]:
    """Profile the linear coefficients at each nonlinear trial, including the trial jitter."""
    baseline = float(np.ptp(time))
    constant = start is None
    jitter_cap = max(float(np.ptp(velocity)), float(np.max(error)))
    lower, upper = limits
    initial = [float(np.median(error))]
    bounds = ([0.0], [jitter_cap])
    names = ["jitter"]
    if start is not None:
        period, ecc, tp = start
        # Frequency in cycles per baseline gives comparable scales across aliases.
        initial.extend([np.clip(baseline / period, baseline / upper, baseline / lower), ecc, tp / period])
        bounds[0].extend([baseline / upper, 0.0, -1.0])
        bounds[1].extend([baseline / lower, 0.98, 2.0])
        names.extend(["period", "eccentricity", "phase"])

    def solve(p: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        if constant:
            mat = np.ones((len(time), 1))
        else:
            period = baseline / p[1]
            mat = _rv_design(time, period, p[2], period * (p[3] % 1))
        sigma = np.hypot(error, p[0])
        coef, _, rank, _ = np.linalg.lstsq(mat / sigma[:, None], velocity / sigma, rcond=1e-12)
        if rank != mat.shape[1]:
            raise ValueError("rank deficient RV design")
        return coef, (velocity - mat @ coef) / sigma

    def residual(p: np.ndarray) -> np.ndarray:
        # Squared norm equals -2 log L up to a parameter-independent constant.
        return np.concatenate([solve(p)[1], np.sqrt(np.log1p((p[0] / error) ** 2))])

    result = least_squares(
        residual, initial, bounds=bounds, x_scale="jac", max_nfev=max_nfev, ftol=1e-10, xtol=1e-10, gtol=1e-10
    )
    if not result.success:
        raise RuntimeError(str(result.message))

    def evaluate(p: np.ndarray) -> tuple[float, np.ndarray]:
        coef, z = solve(p)
        return float(z @ z + np.log(2 * np.pi * (error**2 + p[0] ** 2)).sum()), coef

    p = result.x.copy()
    nll, coef = evaluate(p)
    active = [name for name, flag in zip(names, result.active_mask, strict=True) if flag]
    # Near zero the derivative in jitter vanishes, even when zero is optimal.
    zero = p.copy()
    zero[0] = 0.0
    nll_zero, coef_zero = evaluate(zero)
    if nll_zero <= nll:
        p, nll, coef = zero, nll_zero, coef_zero
        if "jitter" not in active:
            active.append("jitter")
    if not np.isfinite(nll) or not np.isfinite(coef).all():
        raise ValueError("nonfinite likelihood or coefficients")
    k = 2 if constant else 7
    fit = {
        "k": k,
        "neg2loglik": nll,
        "bic": float(nll + k * np.log(len(time))),
        "jitter_kms": float(p[0]),
        "active_bounds": active,
        "nfev": int(result.nfev),
        "gamma_kms": float(coef[0]),
    }
    if not constant:
        period = float(baseline / p[1])
        # The intercept includes e K cos(omega).
        fit.update(
            period_days=period,
            eccentricity=float(p[2]),
            phase=float(p[3] % 1),
            t_periastron_days=float((p[3] % 1) * period),
            gamma_kms=float(coef[0] - p[2] * coef[1]),
            semi_amplitude_kms=float(np.hypot(coef[1], coef[2])),
            arg_periastron_deg=float(np.degrees(np.arctan2(-coef[2], coef[1])) % 360),
        )
    return fit


def validate_search_config(
    *,
    min_period: float = 1.5,
    max_period: float | None = None,
    top_k: int = 12,
    max_nfev: int = 300,
    prediction_days: Sequence[float] | np.ndarray | None = None,
) -> dict[str, Any]:
    """Validate a catalog-wide search before applying data-dependent period limits."""
    if type(top_k) is not int or top_k < 1 or type(max_nfev) is not int or max_nfev < 1:
        raise ValueError("positive integer search budgets required")
    lo = float(min_period)
    hi = float(max_period) if max_period is not None else None
    if not np.isfinite(lo) or lo <= 0 or (hi is not None and (not np.isfinite(hi) or hi <= lo)):
        raise ValueError("require positive finite min_period and a larger finite max_period when supplied")
    epochs = np.asarray([] if prediction_days is None else prediction_days, dtype=float)
    if epochs.ndim != 1 or not np.isfinite(epochs).all():
        raise ValueError("prediction epochs must be a finite vector")
    return {
        "min_period": lo,
        "max_period": hi,
        "top_k": top_k,
        "max_nfev": max_nfev,
        "prediction_days": epochs.tolist(),
    }


def search_rv_modes(
    df_rv: pd.DataFrame,
    *,
    min_period: float = 1.5,
    max_period: float | None = None,
    top_k: int = 12,
    max_nfev: int = 300,
    prediction_days: Sequence[float] | np.ndarray | None = None,
) -> dict[str, Any]:
    """Search a finite number of RV aliases without clipping, reweighting modes or changing primary fits.

    Supply t in Julian years since J2017.5 and rv, rv_err in km/s. Prediction epochs
    are TCB days since J2017.5. Only the supplied measurements enter this comparison.
    """
    config = validate_search_config(
        min_period=min_period, max_period=max_period, top_k=top_k, max_nfev=max_nfev, prediction_days=prediction_days
    )
    epochs = config["prediction_days"]
    columns = ["t", "rv", "rv_err"]
    if not set(columns).issubset(df_rv.columns):
        raise ValueError("expected t, rv and rv_err")
    _, order = _ordered_observations(df_rv, rv=True)
    t, v, err = df_rv.iloc[order][columns].to_numpy(dtype=float).T
    t = t * DAYS_PER_YEAR
    if not all(np.isfinite(x).all() for x in (t, v, err)) or np.any(err <= 0):
        raise ValueError("finite RV data and positive uncertainties required")
    baseline = float(np.ptp(t)) if len(t) else 0.0
    lo = config["min_period"]
    hi = config["max_period"] or max(3 * baseline, 1000.0)
    if not np.isfinite(baseline) or not np.isfinite(hi) or hi <= lo:
        raise ValueError("invalid baseline or effective period interval")
    config.update(max_period=hi, eccentricity_bounds=[0.0, 0.98], baseline_days=baseline)
    modes: list[dict[str, Any]] = []
    trials: list[dict[str, Any]] = []
    out: dict[str, Any] = {
        "status": "excluded",
        "n_rv": len(t),
        "rv_mask": _observation_mask(df_rv, order, rv=True),
        "config": config,
        "constant": None,
        "trials": trials,
        "modes": modes,
        "predictions": [],
        "promoted": False,
        "assumptions": {
            "data": "All supplied rows, no clipping. Independent Gaussian velocity errors plus fitted common jitter per model.",
            "search": "Finite grid with formal errors, then local likelihood fits. No posterior probabilities or completeness guarantee.",
            "bic": "Nominal k=7 orbit and k=2 constant, including jitter. Boundary or weakly identified parameters limit BIC interpretation.",
            "distinct": "Separate if frequency differs by more than 0.01 cycles over the baseline or eccentricity differs by more than 0.01.",
            "prediction": "TCB days since J2017.5, km/s. Fixed fitted curves only, without epoch or parameter uncertainty.",
        },
    }
    if len(np.unique(t)) <= 7:
        return dict(out, reason="insufficient_distinct_epochs")
    if np.ptp(v) == 0:
        return dict(out, reason="constant_velocities")
    if 4 * max(1.0, baseline) * (1 / lo - 1 / hi) > 100000:
        raise ValueError("RV frequency grid exceeds search budget")
    limits = (lo, hi)
    config.update(
        jitter_bounds_kms=[0.0, max(float(np.ptp(v)), float(np.max(err)))],
        grid_periods=len(_period_grid(baseline, lo, hi)),
        grid_eccentricities=14,
        grid_phases=32,
    )
    errors = (ValueError, RuntimeError, np.linalg.LinAlgError, ArithmeticError)
    try:
        constant = _fit(t, v, err, limits, None, max_nfev)
        out["constant"] = constant
        starts = rv_grid_search(t, v, err, min_period=lo, max_period=hi, top_k=top_k)
    except errors as exc:
        return dict(out, status="error", reason=str(exc))
    candidates = []
    for i, start in enumerate(starts):
        trial: dict[str, Any] = {
            "trial_index": i,
            "start_period_days": float(start[0]),
            "start_eccentricity": float(start[1]),
            "start_phase": float(start[2] / start[0]),
        }
        trials.append(trial)
        try:
            fit = _fit(t, v, err, limits, start, max_nfev)
        except errors as exc:
            trial.update(status="error", reason=str(exc))
            continue
        fit.update(trial_index=i, dbic_vs_const=constant["bic"] - fit["bic"])
        trial.update(status="converged", period_days=fit["period_days"], bic=fit["bic"], nfev=fit["nfev"])
        candidates.append(fit)
    for fit in sorted(candidates, key=lambda row: row["bic"]):
        same = next(
            (
                i
                for i, m in enumerate(modes)
                if abs(1 / m["period_days"] - 1 / fit["period_days"]) * baseline <= 0.01
                and abs(m["eccentricity"] - fit["eccentricity"]) <= 0.01
            ),
            None,
        )
        if same is None:
            same = len(modes)
            modes.append(fit)
            fit["delta_bic"] = fit["bic"] - modes[0]["bic"]
        trials[fit["trial_index"]]["mode_index"] = same
    if not modes:
        return dict(out, status="error", reason="no_converged_modes")
    if len(epochs):
        curves = np.array([predict_rv_mode(m, epochs) for m in modes])
        for day, values in zip(epochs, curves.T, strict=True):
            out["predictions"].append(
                {
                    "t_days": float(day),
                    "rv_kms": values.tolist(),
                    "spread_kms": float(np.ptp(values)),
                    "top_two_gap_kms": float(abs(values[0] - values[1])) if len(modes) > 1 else None,
                }
            )
    out["status"] = "scored"
    return out
