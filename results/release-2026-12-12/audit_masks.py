"""Compare historical clipping with exact fit membership on a screened SQLite snapshot.

From the repository root run
PYTHONPATH=. .venv/bin/python results/release-2026-12-12/audit_masks.py /path/to/engine.db
The read-only snapshot must point to the same epoch CSVs used for screening.
"""

import json
import sqlite3
import sys
from contextlib import closing
from dataclasses import replace
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from starnoodle.catalog import _result_from_dict
from starnoodle.solvers.astrometry import (
    OrbitResult,
    OrbitWithAccelResult,
    _observation_mask,
    _restore_observations,
    _transit_points_and_rows,
    acceleration_columns,
    design,
    linear_fit,
    single_star_columns,
)
from starnoodle.solvers.posterior import sample_orbit_posterior
from starnoodle.solvers.radial_velocity import JointOrbitResult, radial_velocity_model
from starnoodle.sources.datalink import load_epoch_astrometry, load_epoch_rv

SETTINGS = {
    "seed": 0,
    "n_samples": 4000,
    "n_walkers": 32,
    "n_steps": 300,
    "burn": 100,
    "max_period": 20000.0,
    "clip_sigma": 3.0,
    "transit_clip_sigma": 3.0,
    "rv_clip_sigma": 4.0,
}


def legacy_astro(df: pd.DataFrame, fit: OrbitResult) -> np.ndarray:
    """Recover row indices from the one-pass residual cut in the legacy posterior."""
    dt, rows = _transit_points_and_rows(df, SETTINGS["clip_sigma"])
    if len(dt) > fit.n_transits:
        base = acceleration_columns(dt) if isinstance(fit, OrbitWithAccelResult) else single_star_columns(dt)
        matrix = design(dt, fit.period, fit.eccentricity, fit.t_periastron % fit.period, base=base)
        w, err = dt.w.values, dt.err.values
        coef, _ = linear_fit(matrix, w, err, fit.jitter)
        keep = abs(w - matrix @ coef) <= SETTINGS["transit_clip_sigma"] * np.hypot(err, fit.jitter)
        if sum(keep) > base.shape[1] + 7:
            rows = rows[df.iloc[rows].transit_id.isin(dt.loc[keep].transit_id).to_numpy()]
    return rows


def legacy_rv(df: pd.DataFrame, fit: JointOrbitResult) -> np.ndarray:
    rows = np.arange(len(df))
    if len(df) > fit.n_rv:
        model = radial_velocity_model(
            df.t.values * 365.25,
            fit.period,
            fit.eccentricity,
            fit.t_periastron % fit.period,
            fit.parallax,
            fit.semi_major_axis,
            fit.inclination,
            fit.arg_periastron % 360,
            fit.gamma_kms,
        )
        res = df.rv.values - model
        mad = 1.4826 * np.median(abs(res - np.median(res)))
        keep = abs(res) <= SETTINGS["rv_clip_sigma"] * np.hypot(df.rv_err.values, mad)
        if sum(keep) >= 4:
            rows = rows[keep]
    return rows


def audit(row: sqlite3.Row) -> dict[str, Any]:
    fit = _result_from_dict(row["mode"], json.loads(row["result_json"]))
    post = json.loads(row["posterior_json"])
    astro = load_epoch_astrometry(row["astro_path"])
    rv = None
    if fit.astrometry_mask is None:
        raise ValueError("Missing fit mask")
    exposures = [("astrometry", astro, fit.astrometry_mask, legacy_astro(astro, fit))]
    legacy = replace(fit, astrometry_mask=None)
    if isinstance(fit, JointOrbitResult):
        if fit.rv_mask is None:
            raise ValueError("Missing joint RV mask")
        rv = load_epoch_rv(row["rv_path"])
        exposures.append(("rv", rv, fit.rv_mask, legacy_rv(rv, fit)))
        legacy = replace(fit, astrometry_mask=None, rv_mask=None)
    record: dict[str, Any] = {"source_id": str(row["source_id"]), "mode": row["mode"], "changed": False}
    for name, df, exact, old_rows in exposures:
        retained = _restore_observations(df, exact, rv=name == "rv")
        if (
            len(retained) != (fit.n_rv if name == "rv" else fit.n_ccd_kept)
            or exact["retained_sha256"] != post["assumptions"][name + "_sha256"]
        ):
            raise ValueError("Fit mask differs from cached posterior")
        old = _observation_mask(df, old_rows, rv=name == "rv")
        record[name] = {
            "input_sha256": exact["input_sha256"],
            "exact_sha256": exact["retained_sha256"],
            "legacy_sha256": old["retained_sha256"],
            "exact_rows": len(retained),
            "legacy_rows": len(old_rows),
            "exact_transits": len(exact["transit_ids"]),
            "legacy_transits": len(old["transit_ids"]),
        }
        if sorted(old["retained_rows"]) != sorted(exact["retained_rows"]):
            record["changed"] = True
            record[name]["legacy_only_ids"] = sorted(set(old["transit_ids"]) - set(exact["transit_ids"]))
            record[name]["exact_only_ids"] = sorted(set(exact["transit_ids"]) - set(old["transit_ids"]))
    if record["changed"]:
        for key, result in (("legacy", legacy), ("exact", fit)):
            summary = sample_orbit_posterior(astro, result, df_rv=rv, m1=row["m1"], **SETTINGS)
            if summary.assumptions["n_transits"] != record["astrometry"][key + "_transits"]:
                raise ValueError("Reconstructed count differs from sampler")
            if key == "exact":
                np.testing.assert_allclose(
                    summary.quantiles["period"]["p50"], post["quantiles"]["period"]["p50"], rtol=1e-8
                )
            record[key] = {
                "method": summary.method,
                "ess": summary.ess,
                "draws": summary.n_draws,
                "period_days": summary.quantiles["period"],
                "mask": summary.assumptions["mask"],
            }
    return record


def main(db: Path) -> None:
    with closing(sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True)) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute("""SELECT source_id, mode, result_json, posterior_json, astro_path, rv_path, m1
                           FROM fits JOIN targets USING (source_id)
                           WHERE passed=1 AND mode IN ('astro','joint','triple') ORDER BY source_id""")
        records = [audit(row) for row in rows]
    print(
        json.dumps(
            {
                "scope": "Observation-selection correction only. Fixed fit jitter and local posterior. No refit or new discovery.",
                "sample": "All passing astrometric and joint fits in the release snapshot. Only changed masks trigger posterior replay.",
                "hashes": "SHA-256 of numeric solver input rows with string transit IDs. Input order canonical, retained order as sampled.",
                "settings": SETTINGS,
                "n_sources": len(records),
                "changed": sum(r["changed"] for r in records),
                "records": records,
            },
            allow_nan=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
