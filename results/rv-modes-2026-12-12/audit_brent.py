"""Replay fixed RV curves and Gaussian scores. Supply the results directory and raw archive root."""

import gzip
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
from scipy.optimize import brentq

from starnoodle.solvers.astrometry import _restore_observations
from starnoodle.sources.datalink import load_epoch_rv


def velocity(mode: dict[str, Any], epochs: np.ndarray) -> np.ndarray:
    """Use bracketed roots and half-angle true anomaly, independent of the fit's RV implementation."""
    e = mode["eccentricity"]
    w = np.radians(mode["arg_periastron_deg"])
    mean = 2 * np.pi * ((epochs - mode["t_periastron_days"]) / mode["period_days"] % 1)
    anomaly = np.array([brentq(lambda x, m=m: x - e * np.sin(x) - m, -1, 7, xtol=1e-14) for m in mean])
    f = 2 * np.arctan2(np.sqrt(1 + e) * np.sin(anomaly / 2), np.sqrt(1 - e) * np.cos(anomaly / 2))
    return mode["gamma_kms"] + mode["semi_amplitude_kms"] * (np.cos(w + f) + e * np.cos(w))


def audit(folder: Path, archive: Path) -> dict[str, Any]:
    payload = (folder / "catalog-rv-modes.json.gz").read_bytes()
    catalog = json.loads(gzip.decompress(payload))
    manifest = (folder / "catalog-inputs.json").read_bytes()
    entries = json.loads(manifest)
    scored = {sid for sid, r in catalog.items() if r["status"] == "scored"}
    if len(entries) != len(scored) or {row["source_id"] for row in entries} != scored:
        raise ValueError("Incomplete or duplicate RV input manifest")
    grid = json.loads((folder / "search-config.json").read_text())["prediction_days"]
    nll_errors = []
    bic_errors = []
    prediction_errors = []
    count = 0
    for entry in entries:
        sid = entry["source_id"]
        row = catalog[sid]
        path = archive / entry["file"]
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if digest != entry["sha256"] or digest != row["raw_sha256"]:
            raise ValueError(f"RV input digest mismatch for {sid}")
        raw = load_epoch_rv(path)
        df = _restore_observations(raw, row["rv_mask"], rv=True)
        if len(df) != row["n_rv"] or len(df) != len(raw):
            raise ValueError(f"RV count mismatch for {sid}")
        count += len(df)
        days = np.array([p["t_days"] for p in row["predictions"]])
        np.testing.assert_array_equal(days, grid)
        curves = np.array([p["rv_kms"] for p in row["predictions"]])
        if curves.shape != (len(grid), len(row["modes"])):
            raise ValueError(f"Prediction dimension mismatch for {sid}")
        for i, m in enumerate([*row["modes"], row["constant"]]):
            k = 7 if i < len(row["modes"]) else 2
            if m["k"] != k:
                raise ValueError(f"BIC count mismatch for {sid}")
            if k == 7:
                v = velocity(m, df.t.values * 365.25)
                prediction_errors.extend(abs(velocity(m, days) - curves[:, i]))
            else:
                v = m["gamma_kms"]
            var = df.rv_err.values**2 + m["jitter_kms"] ** 2
            nll = sum((df.rv.values - v) ** 2 / var + np.log(2 * np.pi * var))
            nll_errors.append(abs(nll - m["neg2loglik"]))
            bic_errors.append(abs(m["bic"] - nll - k * np.log(len(df))))
    for errors, tolerance in [(nll_errors, 1e-7), (bic_errors, 1e-7), (prediction_errors, 1e-6)]:
        np.testing.assert_allclose(errors, 0.0, rtol=0.0, atol=tolerance)
    return {
        "scope": "Fixed models with bracketed Kepler roots. Shared input loader and mask verification. No refitting.",
        "catalog_gzip_sha256": hashlib.sha256(payload).hexdigest(),
        "input_manifest_sha256": hashlib.sha256(manifest).hexdigest(),
        "sources": len(entries),
        "observations": count,
        "constant_fits": len(entries),
        "orbital_fits": len(bic_errors) - len(entries),
        "predictions": len(prediction_errors),
        "max_abs_neg2loglik_error": float(max(nll_errors)),
        "max_abs_bic_error": float(max(bic_errors)),
        "max_abs_rv_error_kms": float(max(prediction_errors)),
        "absolute_tolerances": {"neg2loglik": 1e-7, "bic": 1e-7, "rv_kms": 1e-6},
    }


if __name__ == "__main__":
    print(json.dumps(audit(Path(sys.argv[1]), Path(sys.argv[2])), allow_nan=False, indent=2))
