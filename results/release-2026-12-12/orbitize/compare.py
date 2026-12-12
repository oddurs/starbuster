"""Optional Gaia BH3 forward-model comparison. See README for the reference source and input."""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import orbitize
import pandas as pd
from astropy import constants as c
from astropy import units as u
from astropy.table import Table
from orbitize.gaia import DR4LogProb
from orbitize.kepler import calc_orbit
from orbitize.read_input import combine_transits

from starnoodle.solvers.astrometry import _restore_observations, design, fit_orbit, linear_fit, transit_normal_points
from starnoodle.sources.datalink import load_epoch_astrometry

SOURCE_ID = 4318465066420528000
EPOCH = 57936.375
COMMIT = "f569658d603405fe86e1bc4875a336772fdc43f3"
FILES = ("__init__", "basis", "gaia", "kepler", "lnlike", "priors", "read_input")
MODULES_HASH = "3e51e483cf998b294c54d73db7b231aae959fca9a38cf17e4e5650f6a5b91d6d"
INPUT_HASH = "03f02e835655984ef97e84043c6e9f5006a98413498e776b52e473456e4bb604"


def to_table(df: pd.DataFrame) -> Table:
    return Table(
        {
            "transit_id": df.transit_id.values,
            "source_id": np.full(len(df), SOURCE_ID),
            "obs_time_tcb": EPOCH + 365.25 * df.t.values,
            "centroid_pos_al": df.w.values,
            "centroid_pos_error_al": df.err.values,
            "parallax_factor_al": df.f_al.values,
            "scan_pos_angle": df.theta.values,
            # The reference table schema requires this unused column.
            "field_of_view": np.zeros(len(df), dtype=int),
        },
        meta={"time_format": "mjd"},
    )


def reduction_comparison(obs: pd.DataFrame, dt: pd.DataFrame) -> dict[str, float]:
    ccd = to_table(obs)
    ccd["ipd_error_al"] = obs.ipd_error_al.values
    reduced = combine_transits(ccd, rng=0, n_boot=500)
    ordered = dt.sort_values("transit_id")
    np.testing.assert_array_equal(reduced["transit_id"], ordered.transit_id.values)
    np.testing.assert_array_equal(reduced["n_ccd"], ordered.n_ccd.values)
    diff = abs(np.asarray(reduced["centroid_pos_al"]) - ordered.w.values)
    ratio = np.asarray(reduced["centroid_pos_error_al"]) / ordered.err.values
    return {
        "median_absolute_shift_mas": float(np.median(diff)),
        "max_absolute_shift_mas": float(max(diff)),
        "median_reference_over_fit_error": float(np.median(ratio)),
    }


def compare(path: Path) -> dict[str, object]:
    modules = Path(orbitize.__file__).parent
    if hashlib.sha256(b"".join((modules / f"{name}.py").read_bytes() for name in FILES)).hexdigest() != MODULES_HASH:
        raise ValueError("Use the pinned orbitize! Python source")
    if hashlib.sha256(path.read_bytes()).hexdigest() != INPUT_HASH:
        raise ValueError("Expected the recorded BH3 input")
    raw = load_epoch_astrometry(path, include_flags=True)
    fit = fit_orbit(raw, max_period=6000.0)
    if fit.astrometry_mask is None:
        raise ValueError("Fit needs a recorded mask")
    obs = _restore_observations(raw, fit.astrometry_mask, rv=False)
    dt = transit_normal_points(obs, clip_sigma=None)
    ref = DR4LogProb(SOURCE_ID, to_table(dt), jitter=fit.jitter, ref_epoch_mjd=EPOCH)
    matrix = design(dt, fit.period, fit.eccentricity, fit.t_periastron)
    coef, _ = linear_fit(matrix, dt.w.values, dt.err.values, fit.jitter)
    sma = fit.semi_major_axis / fit.parallax
    # Use the primary's projected orbit scale. This is a Kepler clock, not a total mass measurement.
    clock_mass = (4 * np.pi**2 * (sma * u.au) ** 3 / (c.G * (fit.period * u.day) ** 2)).to_value(u.Msun)
    idx = {"alpha0": 0, "delta0": 1, "plx": 2, "pm_ra": 3, "pm_dec": 4}
    var = dt.err.values**2 + fit.jitter**2
    cases = []
    for e in [fit.eccentricity, 0.0, 0.92]:
        pred = design(dt, fit.period, e, fit.t_periastron) @ coef
        ll = -0.5 * np.sum((dt.w.values - pred) ** 2 / var + np.log(2 * np.pi * var))
        for shift in (0.0, 180.0):
            ra, dec, *_ = calc_orbit(
                ref.epochs_mjd,
                sma,
                e,
                np.radians(fit.inclination),
                np.radians(fit.arg_periastron + shift),
                np.radians(fit.pos_ascending_node + shift),
                (fit.t_periastron / fit.period) % 1,
                fit.parallax,
                clock_mass,
                tau_ref_epoch=EPOCH,
                use_c=False,
                tolerance=1e-12,
                max_iter=100,
            )

            def likelihood(w: np.ndarray, ra: np.ndarray = ra, dec: np.ndarray = dec) -> float:
                ref.centroid_pos_al = w
                return ref.compute_lnlike(ra[:, None], dec[:, None], coef, idx)

            delta_ll = likelihood(dt.w.values) - ll
            # A centered difference of the quadratic log likelihood gives each model offset exactly.
            diff = np.array(
                [
                    (likelihood(pred + row) - likelihood(pred - row)) * v / 2
                    for row, v in zip(np.eye(len(dt)), var, strict=True)
                ]
            )
            cases.append(
                {
                    "eccentricity": e,
                    "node_and_omega_shift_deg": shift,
                    "max_delta_mas": float(max(abs(diff))),
                    "max_delta_formal_sigma": float(max(abs(diff / dt.err.values))),
                    "reference_minus_fit_loglike": float(delta_ll),
                }
            )
            if not (np.all(abs(diff) < 0.001) and np.all(abs(diff) < 0.01 * dt.err.values) and abs(delta_ll) < 1e-6):
                raise ValueError(f"Forward-model comparison failed: {cases[-1]}")
    return {
        "source_id": str(SOURCE_ID),
        "input_sha256": INPUT_HASH,
        "orbitize_commit": COMMIT,
        "orbitize_version": orbitize.__version__,
        "orbitize_modules_sha256": MODULES_HASH,
        "n_input": len(raw),
        "n_retained": len(obs),
        "n_transits": len(dt),
        "retained_sha256": fit.astrometry_mask["retained_sha256"],
        "period_days": fit.period,
        "tp_days": fit.t_periastron,
        "jitter_mas": fit.jitter,
        "axis_mas": fit.semi_major_axis,
        "parallax_mas": fit.parallax,
        "inclination_deg": fit.inclination,
        "omega_deg": fit.arg_periastron,
        "node_deg": fit.pos_ascending_node,
        "linear_coefficients": coef.tolist(),
        "cases": cases,
        "separate_reduction": reduction_comparison(obs, dt),
    }


if __name__ == "__main__":
    print(json.dumps(compare(Path(sys.argv[1])), indent=2, allow_nan=False))
