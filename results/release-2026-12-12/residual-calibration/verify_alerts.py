"""Reproduce the frozen scan-bias alerts and apply both existing scan checks."""

import hashlib
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from starnoodle.residual_calibration import _score, _simulate
from starnoodle.solvers.astrometry import (
    design,
    fit_orbit,
    fit_orbit_with_acceleration,
    linear_fit,
    screen_residual_orbit,
    transit_normal_points,
)
from starnoodle.sources.datalink import load_epoch_astrometry
from starnoodle.verify import _max_phase_gap, check_scan_angle_psf, check_scan_law_alias


def replay(job):
    path, expected_hash, trial, stage = job
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected_hash:
        raise ValueError(f"cadence hash changed for {path.name}")
    df = _simulate(load_epoch_astrometry(path), "scan_bias", trial["seed"])
    dt = transit_normal_points(df)
    fit = fit_orbit(df)
    if _score(fit) != trial["orbit"]:
        raise ValueError(f"primary replay mismatch for {path.name}")
    if trial["acceleration"]["status"] in {"pass", "reject"}:
        alternate = fit_orbit_with_acceleration(df, orbit12=fit)
        if _score(alternate) != trial["acceleration"]:
            raise ValueError(f"acceleration replay mismatch for {path.name}")
        if stage == "acceleration":
            fit = alternate
    original_angle = check_scan_angle_psf(dt, fit)
    if stage == "residual":
        # All frozen residual alerts followed a rejected 12-parameter primary.
        if trial["orbit"]["status"] != "reject" or trial["acceleration"]["status"] == "pass":
            raise ValueError("unexpected subtraction model")
        matrix = design(dt, fit.period, fit.eccentricity, fit.t_periastron)
        coef, _ = linear_fit(matrix, dt.w.values, dt.err.values, fit.jitter)
        dt["w"] = dt.w.values - matrix[:, 5:] @ coef[5:]
        fit, _ = screen_residual_orbit(df, fit)
    if _score(fit) != trial[stage]:
        raise ValueError(f"alert replay mismatch for {path.name}")
    # Use the same full transit sequence and phase gap as verify_discovery.
    alias = check_scan_law_alias(fit.period, _max_phase_gap(dt.t.values, fit.period))
    angle = check_scan_angle_psf(dt, fit)
    return {
        "source_id": trial["source_id"],
        "stage": stage,
        "period_days": fit.period,
        "alias": alias.status,
        "angle": angle.status,
        "before_subtraction": original_angle.status,
        "original_dbic_vs_scan2": original_angle.metrics["dbic_vs_scan2"],
        "alias_metrics": alias.metrics,
        "angle_metrics": angle.metrics,
    }


def main(raw_dir):
    data = json.load(sys.stdin)
    cadences = {c["source_id"]: c for c in data["cadences"]}
    jobs = []
    for r in data["trials"]:
        if r["case"] == "scan_bias":
            c = cadences[r["source_id"]]
            for stage in ("orbit", "acceleration", "residual"):
                if r[stage]["status"] == "pass":
                    jobs.append((raw_dir / c["file"], c["sha256"], r, stage))
    with ProcessPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(replay, jobs))
    print(json.dumps(results, indent=2, allow_nan=False))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
