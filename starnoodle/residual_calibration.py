"""Paired tests of astrometric orbit vetting and exploratory residual alerts on real cadences."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import time
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from starnoodle.benchmark import binomial_upper_95, matches_injection, simulate_null
from starnoodle.hunt import VettingCriteria, vet_orbit
from starnoodle.solvers.astrometry import (
    OrbitResult,
    design,
    fit_orbit,
    fit_orbit_with_acceleration,
    screen_residual_orbit,
)
from starnoodle.solvers.kepler import thiele_innes
from starnoodle.sources.datalink import load_epoch_astrometry
from starnoodle.sources.provenance import utc_now_iso
from starnoodle.verify import check_scan_law_alias

NULLS = ("single_low_jitter", "single_high_jitter", "pure_accel", "pure_jerk", "scan_bias")
# Reuse the two-orbit integration regression, varying only the inner period for the scan-pattern test.
INNER_DAYS = {"primary_only": None, "pair_115": 115.0, "pair_94_5": 94.5}
FIT_ERRORS = (ValueError, RuntimeError, ArithmeticError, np.linalg.LinAlgError)
Row = dict[str, Any]
SCOPE = (
    "Astrometric orbit vetting, eligible acceleration fallback and exploratory residual vetting. "
    "Each case reuses the same cadences. The per-case binomial diagnostic counts incomplete trials as possible alerts. "
    "No survey false-alarm inference, joint RV, eclipse, verification or publication calibration."
)


def _simulate(cadence: pd.DataFrame, case: str, seed: int) -> pd.DataFrame:
    if case in NULLS[:-1]:
        return simulate_null(cadence, case, seed)
    df = simulate_null(cadence, "single_low_jitter", seed)
    if case == "scan_bias":
        # Same scan-angle harmonics as the verification stress test, retaining actual CCD errors.
        df["w"] += 0.45 * np.cos(2 * df.theta.values) + 0.25 * np.sin(2 * df.theta.values)
        return df
    df["w"] += design(df, 620.0, 0.25, 120.0)[:, 5:] @ np.array(thiele_innes(1.2, 55.0, 90.0, 40.0))
    period = INNER_DAYS[case]
    if period is not None:
        df["w"] += design(df, period, 0.10, 30.0)[:, 5:] @ np.array(thiele_innes(0.22, 65.0, 200.0, 110.0))
    return df


def _score(fit: OrbitResult) -> Row:
    if not all(math.isfinite(v) for v in (fit.period, fit.semi_major_axis, fit.dbic_vs_single)):
        raise ValueError("nonfinite period, amplitude or score")
    passed, reasons = vet_orbit(fit, VettingCriteria())
    return {
        "status": "pass" if passed else "reject",
        "reasons": list(reasons),
        "period_days": float(fit.period),
        "a0_mas": float(fit.semi_major_axis),
        "dbic_vs_single": float(fit.dbic_vs_single),
        "alias_dbic": float(fit.alias_dbic) if math.isfinite(fit.alias_dbic) else None,
        "scan_alias": check_scan_law_alias(fit.period, fit.max_phase_gap).status,
        "distance_to_94_5_days": abs(float(fit.period) - 94.5),
    }


def _failure(exc: Exception) -> Row:
    return {"status": "error", "error": type(exc).__name__, "message": str(exc)}


def _search(df: pd.DataFrame) -> Row:
    """Mirror catalog selection, preserving errors even when another branch succeeds."""
    result: Row = {"acceleration": {"status": "blocked"}, "residual": {"status": "blocked"}}
    try:
        primary = fit_orbit(df)
        result["orbit"] = _score(primary)
    except FIT_ERRORS as exc:
        result["orbit"] = _failure(exc)
        return result

    result["acceleration"] = {"status": "ineligible"}
    if result["orbit"]["status"] == "reject" and primary.n_transits > 14:
        try:
            alternative = fit_orbit_with_acceleration(df, orbit12=primary)
            result["acceleration"] = _score(alternative)
            if result["acceleration"]["status"] == "pass":
                primary = alternative
        except FIT_ERRORS as exc:
            result["acceleration"] = _failure(exc)
    try:
        secondary, gain = screen_residual_orbit(df, primary)
        if not math.isfinite(gain):
            raise ValueError("nonfinite residual score")
        result["residual"] = _score(secondary)
    except FIT_ERRORS as exc:
        result["residual"] = _failure(exc)
    return result


def _trial(job: tuple[pd.DataFrame, str, str, int]) -> Row:
    cadence, sid, case, seed = job
    return {"source_id": sid, "case": case, "seed": seed, **_search(_simulate(cadence, case, seed))}


def run_trials(raw_dir: Path, workers: int, seed: int = 42) -> Row:
    """Use one CCD history per source and common noise across the three signal cases."""
    paths = sorted(raw_dir.rglob("*.epoch_astrometry.csv"), key=lambda p: p.name)
    if not paths or len({p.name for p in paths}) != len(paths):
        raise ValueError("expected exactly one cadence file per source and at least one source")
    start = time.perf_counter()
    manifest = []
    jobs: list[tuple[pd.DataFrame, str, str, int]] = []
    for index, path in enumerate(paths):
        sid = path.name.split(".")[0]
        df = load_epoch_astrometry(path)
        manifest.append(
            {
                "source_id": sid,
                "file": str(path.relative_to(raw_dir)),
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "n_transits": int(df["transit_id"].nunique()),
            }
        )
        offset = seed + index * (len(NULLS) + 1)
        jobs.extend((df, sid, case, offset + j) for j, case in enumerate(NULLS))
        jobs.extend((df, sid, case, offset + len(NULLS)) for case in INNER_DAYS)
    if workers == 1:
        trials = [_trial(job) for job in jobs]
    else:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            trials = list(pool.map(_trial, jobs))
    return {
        "generated_at_utc": utc_now_iso(),
        "elapsed_s": round(time.perf_counter() - start, 2),
        "seed": seed,
        "workers": workers,
        "criteria": asdict(VettingCriteria()),
        "cadences": manifest,
        "trials": trials,
    }


def _recovered(fit: Row, period: float, amplitude: float) -> bool:
    """Apply the existing injection tolerances only to vetted signals."""
    return fit["status"] == "pass" and matches_injection(fit["period_days"], fit["a0_mas"], period, amplitude)


def _stage_counts(trials: list[Row], stage: str) -> Row:
    statuses = [r[stage]["status"] for r in trials]
    if set(statuses) - {"pass", "reject", "error", "blocked", "ineligible"}:
        raise ValueError(f"unknown {stage} status")
    complete = statuses.count("pass") + statuses.count("reject")
    return {
        "n_eligible": complete + statuses.count("error"),
        "n_completed": complete,
        "n_passed": statuses.count("pass"),
        "n_failed": statuses.count("error"),
        "n_blocked": statuses.count("blocked"),
        "n_ineligible": statuses.count("ineligible"),
    }


def _summarize_case(case: str, trials: list[Row]) -> Row:
    stages = ("orbit", "acceleration", "residual")
    # One trial per source within each case. Failures cannot erase an observed alert.
    primary = {
        r["source_id"] for r in trials if r["orbit"]["status"] == "pass" or r["acceleration"]["status"] == "pass"
    }
    residual = {r["source_id"] for r in trials if r["residual"]["status"] == "pass"}
    incomplete = {r["source_id"] for r in trials if any(r[s]["status"] in {"blocked", "error"} for s in stages)}
    alerts = primary | residual
    n = len(trials)
    summary: Row = {
        "n_trials": n,
        "n_completed": n - len(incomplete),
        "n_incomplete": len(incomplete),
        "n_primary_alert": len(primary),
        "n_residual_alert": len(residual),
        "n_both_alert": len(primary & residual),
        "n_any_alert": len(alerts),
        "n_residual_only_complete": len(residual - primary - incomplete),
        "n_incomplete_no_alert": len(incomplete - alerts),
        "stages": {s: _stage_counts(trials, s) for s in stages},
    }
    if case in NULLS:
        possible = len(alerts | incomplete)
        summary.update(n_possible_alerts=possible, binomial_upper_95=binomial_upper_95(possible, n))
        return summary

    selected = [
        (r["acceleration"] if r["acceleration"]["status"] == "pass" else r["orbit"], r["residual"]) for r in trials
    ]
    summary["n_primary_620_recovered"] = sum(_recovered(p, 620.0, 1.2) for p, _ in selected)
    period = INNER_DAYS[case]
    if period is not None:
        summary["n_residual_inner_recovered"] = sum(_recovered(s, period, 0.22) for _, s in selected)
        summary["n_both_recovered"] = sum(
            (_recovered(p, 620.0, 1.2) and _recovered(s, period, 0.22))
            or (_recovered(p, period, 0.22) and _recovered(s, 620.0, 1.2))
            for p, s in selected
        )
        summary["n_inner_after_rejection"] = sum(
            _recovered(r["residual"], period, 0.22) and r["source_id"] not in primary | incomplete for r in trials
        )
    return summary


def summarize(payload: Row) -> Row:
    """Validate the paired cohort and report each case without pooling repeated cadences."""
    ids = {row["source_id"] for row in payload["cadences"]}
    trials = payload["trials"]
    cases = (*NULLS, *INNER_DAYS)
    expected = {(sid, case) for sid in ids for case in cases}
    if (
        not ids
        or len(ids) != len(payload["cadences"])
        or len(trials) != len(expected)
        or {(r["source_id"], r["case"]) for r in trials} != expected
    ):
        raise ValueError("missing or duplicate trial or cadence")
    injections = {(r["source_id"], r["seed"]) for r in trials if r["case"] in INNER_DAYS}
    if len(injections) != len(ids):
        raise ValueError("unpaired injection seeds")
    summaries = {case: _summarize_case(case, [r for r in trials if r["case"] == case]) for case in cases}
    # A cadence occurs in every null class. This union is descriptive, without a pooled confidence limit.
    nulls = [r for r in trials if r["case"] in NULLS]
    stages = ("orbit", "acceleration", "residual")
    alerts = {r["source_id"] for r in nulls if any(r[s]["status"] == "pass" for s in stages)}
    incomplete = {r["source_id"] for r in nulls if any(r[s]["status"] in {"blocked", "error"} for s in stages)}
    summaries["across_null_classes"] = {
        "n_cadences": len(ids),
        "n_any_alert": len(alerts),
        "n_incomplete": len(incomplete),
        "n_possible_alerts": len(alerts | incomplete),
    }
    return summaries


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("raw_dir", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    payload = run_trials(args.raw_dir, args.workers, args.seed)
    payload["summary"] = summarize(payload)
    payload["scope"] = SCOPE
    args.output.parent.mkdir(parents=True, exist_ok=True)
    tmp = args.output.with_suffix(args.output.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, indent=2, allow_nan=False), encoding="utf-8")
    tmp.replace(args.output)


if __name__ == "__main__":
    main()
