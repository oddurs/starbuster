"""Gaia geometric light curves and conditional eclipse-motion comparisons.

Time is barycentric TCB. Geometric eclipse parameters describe magnitudes,
not stellar radii. Motion comparisons do not establish component identities.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
from scipy.optimize import least_squares

from starnoodle.solvers.astrometry import design, single_star_columns
from starnoodle.solvers.kepler import DAYS_PER_YEAR
from starnoodle.sources.datalink import REF_EPOCH_YEARS_AFTER_J2010

MODEL_COMPONENTS = {
    "ONEGAUSSIAN": (1, False),
    "ONEGAUSSIAN_WITH_ELLIPSOIDAL": (1, True),
    "TWOGAUSSIANS": (2, False),
    "TWOGAUSSIANS_WITH_ELLIPSOIDAL_ON_ECLIPSE1": (2, True),
    "TWOGAUSSIANS_WITH_ELLIPSOIDAL_ON_ECLIPSE2": (2, True),
    "ELLIPSOIDAL": (0, True),
}
MOTION_MODELS = ("orbit", "moving", "static", "drifting", "scan")


def _number(row: Mapping[str, Any], key: str) -> float:
    try:
        value = float(row[key])
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError(f"missing or invalid {key}") from exc
    if not np.isfinite(value):
        raise ValueError(f"nonfinite {key}")
    return value


@dataclass(frozen=True)
class EclipseLightCurve:
    """The six published Gaia geometric models, with catalog phase labels."""

    model_type: str
    frequency: float
    reference_time: float
    reference_magnitude: float
    gaussians: tuple[tuple[float, float, float], ...]
    cosine_amplitude: float = 0.0
    cosine_phase: float = 0.0

    @classmethod
    def from_catalog(cls, row: Mapping[str, Any]) -> EclipseLightCurve:
        name = str(row.get("model_type", ""))
        if name not in MODEL_COMPONENTS:
            raise ValueError(f"unsupported eclipse model: {name}")
        count, cosine = MODEL_COMPONENTS[name]
        frequency = _number(row, "frequency")
        if frequency <= 0:
            raise ValueError("frequency must be positive")
        gaussians = []
        for j in range(1, count + 1):
            prefix = f"geom_model_gaussian{j}_"
            phase, sigma, depth = (_number(row, prefix + k) for k in ("phase", "sigma", "depth"))
            if not 0 < sigma <= 0.5 or depth < 0:
                raise ValueError("Gaussian width must lie in (0, 0.5] and depth must be nonnegative")
            gaussians.append((phase % 1, sigma, depth))
        amplitude = _number(row, "geom_model_cosine_half_period_amplitude") if cosine else 0.0
        phase = _number(row, "geom_model_cosine_half_period_phase") % 1 if cosine else 0.0
        if amplitude < 0:
            raise ValueError("cosine amplitude must be nonnegative")
        return cls(
            name,
            frequency,
            _number(row, "reference_time"),
            _number(row, "geom_model_reference_level"),
            tuple(gaussians),
            amplitude,
            phase,
        )

    def magnitude_at_phase(self, phase: np.ndarray) -> np.ndarray:
        phase = np.asarray(phase, dtype=float)
        if not np.all(np.isfinite(phase)):
            raise ValueError("phases must be finite")
        phase = phase % 1
        magnitude = np.full(phase.shape, self.reference_magnitude)
        # Gaia includes neighboring eclipse images; nearest-distance alone loses broad tails.
        for center, sigma, depth in self.gaussians:
            for cycle in range(-2, 3):
                magnitude += depth * np.exp(-0.5 * ((phase - center - cycle) / sigma) ** 2)
        magnitude += self.cosine_amplitude * np.cos(4 * np.pi * (phase - self.cosine_phase))
        return magnitude

    def relative_flux(self, time_tcb_days_since_j2010: np.ndarray) -> np.ndarray:
        """Flux divided by flux at the model reference magnitude, not mean flux."""
        time = np.asarray(time_tcb_days_since_j2010, dtype=float)
        phase = (time - self.reference_time) * self.frequency
        flux = 10 ** (-0.4 * (self.magnitude_at_phase(phase) - self.reference_magnitude))
        if not np.all(np.isfinite(flux)) or np.any(flux <= 0):
            raise ValueError("light model has invalid flux")
        return flux


def vim_multiplier(relative_flux: np.ndarray, cms_over_reference_flux: float) -> np.ndarray:
    """Unnormalized Gaia VIMO factor 1-C/F(t), finite at mass/light cancellation."""
    flux = np.asarray(relative_flux, dtype=float)
    if not np.all(np.isfinite(flux)) or np.any(flux <= 0):
        raise ValueError("flux must be finite and positive")
    if not np.isfinite(cms_over_reference_flux) or cms_over_reference_flux < 0:
        raise ValueError("C/F_reference must be finite and nonnegative")
    return 1 - cms_over_reference_flux / flux


def chronological_folds(time: np.ndarray, n_folds: int = 5) -> list[np.ndarray]:
    """Keep simultaneous measurements together in disjoint chronological blocks."""
    time = np.asarray(time, dtype=float)
    if time.ndim != 1 or not np.all(np.isfinite(time)) or n_folds < 2:
        raise ValueError("invalid time blocks")
    unique = np.unique(time)
    if len(unique) < n_folds:
        raise ValueError("too few distinct epochs")
    return [np.flatnonzero(np.isin(time, block)) for block in np.array_split(unique, n_folds)]


def _fit_motion(
    points: pd.DataFrame,
    flux: np.ndarray,
    model: str,
    train: np.ndarray,
    starts: Sequence[tuple[float, float, float]],
    period_bounds: tuple[float, float],
    max_nfev: int,
) -> tuple[dict[str, Any], np.ndarray]:
    base = single_star_columns(points)
    theta = points.theta.to_numpy()
    factor = 1 / flux - 1
    training_modulation = float(np.ptp(factor[train]))
    if model == "moving" and training_modulation <= 1e-12:
        raise ValueError("VIMO flux ratio is unidentifiable without training-set variability")
    extra = {
        "static": base[:, :2],
        "drifting": base[:, [0, 1, 3, 4]],
        "scan": np.column_stack(
            [np.ones(len(points)), np.sin(2 * theta), np.cos(2 * theta), np.sin(3 * theta), np.cos(3 * theta)]
        ),
    }.get(model)
    observed = points.w.to_numpy()
    errors = points.err.to_numpy()[train]
    n_parameters = 13 + (1 if model == "moving" else 0) + (0 if extra is None else extra.shape[1])
    if len(train) <= n_parameters:
        raise ValueError("insufficient training rows")
    jitter_cap = max(float(np.std(observed[train])) * 10, float(errors.max()) * 10, 1.0)

    sin_th = np.sin(theta)
    cos_th = np.cos(theta)
    t_days = points.t.to_numpy() * DAYS_PER_YEAR
    extra_mod = extra * factor[:, None] if extra is not None else None

    base_tr = base[train]
    sin_tr = sin_th[train]
    cos_tr = cos_th[train]
    t_days_tr = t_days[train]
    flux_tr = flux[train]
    obs_tr = observed[train]
    extra_mod_tr = extra_mod[train] if extra_mod is not None else None

    def matrix(p: np.ndarray) -> np.ndarray:
        mat = design(points, p[0], p[1], p[0] * p[2], base=base, sin_th=sin_th, cos_th=cos_th, t_days=t_days)
        if model == "moving":
            mat[:, 5:] *= vim_multiplier(flux, p[4])[:, None]
        if extra_mod is not None:
            mat = np.column_stack([mat, extra_mod])
        return mat

    def matrix_train(p: np.ndarray) -> np.ndarray:
        mat = design(points, p[0], p[1], p[0] * p[2], base=base_tr, sin_th=sin_tr, cos_th=cos_tr, t_days=t_days_tr)
        if model == "moving":
            mat[:, 5:] *= vim_multiplier(flux_tr, p[4])[:, None]
        if extra_mod_tr is not None:
            mat = np.column_stack([mat, extra_mod_tr])
        return mat

    def solve(p: np.ndarray) -> tuple[np.ndarray, np.ndarray, int, np.ndarray]:
        sigma = np.sqrt(errors**2 + p[3] ** 2)
        mat_tr = matrix_train(p)
        coef, _, rank, singular = np.linalg.lstsq(mat_tr / sigma[:, None], obs_tr / sigma, rcond=None)
        return coef, (obs_tr - mat_tr @ coef) / sigma, rank, singular

    def objective(p: np.ndarray) -> np.ndarray:
        _, residual, _, _ = solve(p)
        return np.concatenate([residual, np.sqrt(np.log1p((p[3] / errors) ** 2))])

    lower = [period_bounds[0], 0.0, -1.0, 0.0] + ([0.0] if model == "moving" else [])
    upper = [period_bounds[1], 0.99, 1.0, jitter_cap] + ([10.0] if model == "moving" else [])
    solutions = []
    attempts = 0
    for period, eccentricity, phase in starts:
        for q in (0.2, 0.8, 1.2, 3.0) if model == "moving" else (0.0,):
            attempts += 1
            initial = [period, eccentricity, phase, float(np.median(errors))] + ([q] if model == "moving" else [])
            fitted = least_squares(
                objective,
                initial,
                bounds=(lower, upper),
                x_scale=[period, 0.3, 0.2, max(float(np.median(errors)), 0.01)] + ([1.0] if model == "moving" else []),
                max_nfev=max_nfev,
            )
            coef, _, rank, singular = solve(fitted.x)
            if fitted.success and rank == len(coef) and np.isfinite(fitted.cost):
                solutions.append((fitted, coef, singular))
    if not solutions:
        raise RuntimeError("no full-rank converged motion fit")
    fitted, coef, singular = min(solutions, key=lambda x: x[0].cost)
    p = fitted.x
    prediction = matrix(p) @ coef
    residual = observed[train] - prediction[train]
    variance = errors**2 + p[3] ** 2
    nll2 = float(np.sum(np.log(2 * np.pi * variance) + residual**2 / variance))
    names = ("period", "eccentricity", "phase", "jitter", "cms_over_reference_flux")
    return {
        "period_d": float(p[0]),
        "eccentricity": float(p[1]),
        "t_periastron_d": float((p[2] % 1) * p[0]),
        "jitter_mas": float(p[3]),
        "cms_over_reference_flux": float(p[4]) if model == "moving" else None,
        "linear": coef.tolist(),
        "k": n_parameters,
        "n_train": len(train),
        "neg2loglik": nll2,
        "bic": float(nll2 + n_parameters * np.log(len(train))),
        "train_rms_mas": float(np.sqrt(np.mean(residual**2))),
        "active_bounds": [name for name, active in zip(names, fitted.active_mask, strict=False) if active],
        "condition_number": float(singular[0] / singular[-1]),
        "training_inverse_flux_span": training_modulation,
        "starts_attempted": attempts,
        "starts_converged": len(solutions),
    }, prediction


def compare_eclipse_motion(
    points: pd.DataFrame,
    light_curve: EclipseLightCurve,
    *,
    starts: Sequence[tuple[float, float, float]],
    period_bounds: tuple[float, float] = (100.0, 10000.0),
    models: Sequence[str] = MOTION_MODELS,
    n_folds: int = 5,
    max_nfev: int = 300,
) -> dict[str, Any]:
    """Refit motion and noise on each training block at fixed external photometry.

    Starts must be frozen independently of held-out centroids. The result is
    conditional on that search budget and light curve, with no alert threshold.
    """
    columns = ["t", "theta", "f_al", "w", "err"]
    if not set(columns).issubset(points.columns) or not np.all(np.isfinite(points[columns].to_numpy(dtype=float))):
        raise ValueError("motion points require finite t, theta, f_al, w, err")
    if np.any(points.err.to_numpy() <= 0):
        raise ValueError("measurement errors must be positive")
    lo, hi = period_bounds
    if not np.isfinite([lo, hi]).all() or not 0 < lo < hi or not starts:
        raise ValueError("invalid period bounds or empty starts")
    if not models or len(set(models)) != len(models) or set(models) - set(MOTION_MODELS):
        raise ValueError("invalid motion models")
    for p, e, phase in starts:
        if not np.isfinite([p, e, phase]).all() or not lo < p < hi or not 0 <= e < 0.99 or not -1 < phase < 1:
            raise ValueError("initial orbit outside bounds")
    if max_nfev < 1:
        raise ValueError("max_nfev must be positive")
    data = points.sort_values("t", kind="stable").reset_index(drop=True)
    flux = light_curve.relative_flux((data.t.to_numpy() + REF_EPOCH_YEARS_AFTER_J2010) * 365.25)
    folds = chronological_folds(data.t.to_numpy(), n_folds)
    indices = np.arange(len(data))
    results: dict[str, Any] = {}
    for model in models:
        record: dict[str, Any] = {"status": "scored", "folds": []}
        results[model] = record
        try:
            record["all"], _ = _fit_motion(data, flux, model, indices, starts, period_bounds, max_nfev)
        except (ValueError, RuntimeError, ArithmeticError, np.linalg.LinAlgError) as exc:
            record.update(status="error", error_type=type(exc).__name__)
            continue
        residuals = np.full(len(data), np.nan)
        nll2 = 0.0
        for test in folds:
            train = np.setdiff1d(indices, test)
            try:
                fitted, prediction = _fit_motion(data, flux, model, train, starts, period_bounds, max_nfev)
                residual = data.w.to_numpy()[test] - prediction[test]
                residuals[test] = residual
                variance = data.err.to_numpy()[test] ** 2 + fitted["jitter_mas"] ** 2
                score = float(np.sum(np.log(2 * np.pi * variance) + residual**2 / variance))
                nll2 += score
                record["folds"].append(
                    {
                        "status": "scored",
                        "test_rows": test.tolist(),
                        "rms_mas": float(np.sqrt(np.mean(residual**2))),
                        "test_neg2loglik": score,
                        "fit": fitted,
                    }
                )
            except (ValueError, RuntimeError, ArithmeticError, np.linalg.LinAlgError) as exc:
                record["status"] = "error"
                record["folds"].append(
                    {"status": "error", "test_rows": test.tolist(), "error_type": type(exc).__name__}
                )
        if record["status"] == "scored":
            record.update(
                pooled_rms_mas=float(np.sqrt(np.mean(residuals**2))),
                test_neg2loglik=nll2,
                test_residuals_mas=residuals.tolist(),
            )
    return {
        "status": "scored" if all(r["status"] == "scored" for r in results.values()) else "error",
        "n_transits": len(data),
        "n_folds": n_folds,
        "light_curve_type": light_curve.model_type,
        "time_system": "BJD TCB; t in Julian years from J2017.5",
        "models": results,
        "search": {
            "starts": list(starts),
            "period_bounds_d": list(period_bounds),
            "max_nfev": max_nfev,
            "cms_ratio_bounds": [0.0, 10.0],
        },
        "assumptions": {
            "photometry": "fixed catalog model; uncertainties not propagated",
            "noise": "independent Gaussian; jitter refitted on training rows",
            "validation": "within-source chronological holdout; not unseen-source validation",
            "modes": "finite multistart search; no global mode probabilities",
            "calibration": "no calibrated promotion threshold",
            "geometry": "one variable component; no component identification",
            "exposure": "light curve evaluated at transit midpoint; no exposure integration",
        },
        "promoted": False,
    }
