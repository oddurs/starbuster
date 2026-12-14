"""Repeat a frozen RV mode search on paired injections and a blend-sensitive development target."""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from starnoodle.integrity import atomic_write, atomic_write_bytes
from starnoodle.solvers import rv_modes
from starnoodle.solvers.kepler import AU_PER_DAY_TO_KM_S, DAYS_PER_YEAR
from starnoodle.solvers.radial_velocity import radial_velocity_model
from starnoodle.sources.datalink import load_epoch_rv

CONTROL = "2077494755035436416"
CASES = ("constant", "signal", "jitter", "outlier", "sparse")
Row = dict[str, Any]


def _load(path: Path, source_id: str) -> tuple[pd.DataFrame, dict[int, dict[str, str]]]:
    with path.open(encoding="utf-8") as stream:
        rows = list(csv.DictReader(line for line in stream if not line.startswith("#")))
    if {r["source_id"] for r in rows} != {source_id}:
        raise ValueError(f"source identity mismatch in {path.name}")
    raw = {int(r["transit_id"]): r for r in rows}
    df = load_epoch_rv(path)
    if len(raw) != len(rows) or {int(t) for t in df.transit_id} - raw.keys():
        raise ValueError(f"ambiguous transit identities in {path.name}")
    return df, raw


def _control_subsets(df: pd.DataFrame, raw: dict[int, dict[str, str]]) -> dict[str, pd.DataFrame]:
    rows = [raw[int(t)] for t in df.transit_id]
    flags = np.array([int(r["radial_velocity_status"]) for r in rows], dtype=np.int64)
    clear = (flags & (3 << 55)) == 0
    return {
        "valid": df,
        "exclude_56": df.loc[(flags & (1 << 56)) == 0],
        "exclude_55_56": df.loc[clear],
        "strict": df.loc[clear & np.array([int(r["outlier_status"]) == 0 for r in rows])],
    }


def freeze_plan(root: Path) -> Row:
    """Fix the eligible cadence files, draw parameters and scoring rules before searching."""
    cadences: list[Row] = []
    for path in sorted(root.rglob("*.epoch_rv.csv"), key=lambda p: p.name):
        sid = path.name.split(".")[0]
        df, raw = _load(path, sid)
        cadences.append(
            {
                "source_id": sid,
                "file": str(path.relative_to(root)),
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "n_raw": len(raw),
                "n_valid": len(df),
            }
        )
    ids = [c["source_id"] for c in cadences]
    if CONTROL not in ids or len(set(ids)) != len(ids) or any(c["n_valid"] < 9 for c in cadences):
        raise ValueError("expected unique cadences with at least nine visits including the development control")

    for i, c in enumerate(sorted(cadences, key=lambda r: r["n_valid"])):
        # Cycle period by cadence size and eccentricity by group to avoid a single dense stratum.
        c.update(
            seed=20261212 + i,
            period_days=(8.044, 93.640, 365.25, 1500.0, 2400.0, 31.5)[i % 6],
            eccentricity=(0.05, 0.4, 0.75)[i // 6 % 3],
        )
    return {
        "cadences": cadences,
        "cases": list(CASES),
        "search": {"min_period": 1.5, "max_period": None, "top_k": 12, "max_nfev": 300},
        "K_median_error": 6.0,
        "jitter_median_error": 2.0,
        "outlier_local_error": 12.0,
        "sparse_n": 9,
        "match": {"max_relative_period_error": 0.15, "max_cycle_drift": 0.5, "max_relative_K_error": 0.30},
        "control_source_id": CONTROL,
    }


def _simulate(df: pd.DataFrame, c: Row, plan: Row) -> tuple[Row, dict[str, pd.DataFrame]]:
    """Share phases, measurement noise and input histories across the perturbations."""
    rng = np.random.default_rng(c["seed"])
    period, ecc = c["period_days"], c["eccentricity"]
    times = df.t.values * DAYS_PER_YEAR
    errors = df.rv_err.values
    median = float(np.median(errors))
    k = plan["K_median_error"] * median
    peri = float(rng.uniform(0, period))
    omega = float(rng.uniform(0, 360))
    # At unit parallax and 90 degrees inclination this axis gives exactly the requested K.
    axis = k * period * np.sqrt(1 - ecc**2) / (2 * np.pi * AU_PER_DAY_TO_KM_S)
    noise = rng.normal(0, errors)
    signal = radial_velocity_model(times, period, ecc, peri, 1.0, axis, 90.0, omega, -20.0) + noise
    jitter = plan["jitter_median_error"] * median
    corrupted = signal.copy()
    i = int(rng.integers(0, len(df)))
    corrupted[i] += plan["outlier_local_error"] * errors[i]
    base = df.copy()
    base["rv"] = signal
    frames = {"signal": base}
    for key, v in (
        ("constant", -20.0 + noise),
        ("outlier", corrupted),
        ("jitter", signal + rng.normal(0, jitter, size=len(df))),
    ):
        frame = df.copy()
        frame["rv"] = v
        frames[key] = frame
    frames["sparse"] = base.iloc[sorted(rng.permutation(len(df))[: plan["sparse_n"]])]
    return {
        "period_days": period,
        "eccentricity": ecc,
        "semi_amplitude_kms": k,
        "t_peri_days": peri,
        "omega_deg": omega,
        "gamma_kms": -20.0,
        "added_jitter_kms": jitter,
        "outlier_transit_id": str(int(df.transit_id.iloc[i])),
    }, frames


def _trial(job: tuple[str, str, pd.DataFrame, Row, Row]) -> Row:
    sid, case, df, truth, plan = job
    injected = dict(truth)
    if case != "jitter":
        del injected["added_jitter_kms"]
    if case != "outlier":
        del injected["outlier_transit_id"]
    row: Row = {"source_id": sid, "case": case, "truth": injected if case != "constant" else {"gamma_kms": -20.0}}
    try:
        fit = rv_modes.search_rv_modes(df, **plan["search"])
    except (ValueError, RuntimeError, ArithmeticError, np.linalg.LinAlgError) as exc:
        return dict(row, status="error", reason=str(exc), n_rv=len(df), trials=[])
    row.update(fit)
    if case == "constant" or fit["status"] != "scored":
        return row
    match = plan["match"]
    p = truth["period_days"]
    k = truth["semi_amplitude_kms"]
    span = fit["config"]["baseline_days"]
    row["truth_in_search_bounds"] = fit["config"]["min_period"] <= p <= fit["config"]["max_period"]
    for rank, mode in enumerate(fit["modes"], 1):
        if (
            abs(mode["period_days"] / p - 1) < match["max_relative_period_error"]
            and abs(1 / mode["period_days"] - 1 / p) * span < match["max_cycle_drift"]
        ):
            row.setdefault("period_rank", rank)
            if abs(mode["semi_amplitude_kms"] / k - 1) < match["max_relative_K_error"]:
                row.setdefault("joint_rank", rank)
    return row


def summarize(rows: list[Row], plan: Row) -> Row:
    expected = {(c["source_id"], case) for c in plan["cadences"] for case in plan["cases"]}
    if len(expected) != len(plan["cadences"]) * len(plan["cases"]) or not expected:
        raise ValueError("expected unique RV cadence and case entries")
    if any(r["status"] not in {"scored", "error", "excluded"} for r in rows):
        raise ValueError("unexpected RV fit status")
    if len(rows) != len(expected) or {(r["source_id"], r["case"]) for r in rows} != expected:
        raise ValueError("incomplete or duplicate RV cohort")
    summary: Row = {}
    for case in plan["cases"]:
        sub = [r for r in rows if r["case"] == case]
        scored = [r for r in sub if r["status"] == "scored"]
        trials = [t for r in sub for t in r["trials"]]
        counts = {
            "n_attempted": len(sub),
            "n_scored": len(scored),
            "n_error": sum(r["status"] == "error" for r in sub),
            "n_excluded": sum(r["status"] == "excluded" for r in sub),
            "n_local_starts": len(trials),
            "n_failed_starts": sum(t["status"] == "error" for t in trials),
            "n_scored_with_failed_starts": sum(any(t["status"] == "error" for t in r["trials"]) for r in scored),
            "n_orbit_lower_bic": sum(r["modes"][0]["dbic_vs_const"] > 0 for r in scored),
            "n_gain_ge_20": sum(r["modes"][0]["dbic_vs_const"] >= 20 for r in scored),
        }
        if case != "constant":
            counts["n_outside_bounds"] = sum(not r["truth_in_search_bounds"] for r in scored)
            for label in ("period", "joint"):
                counts[f"n_best_{label}"] = sum(r.get(f"{label}_rank") == 1 for r in scored)
                counts[f"n_any_{label}"] = sum(f"{label}_rank" in r for r in scored)
        summary[case] = counts
    return summary


def run(root: Path, plan: Row, workers: int) -> tuple[list[Row], Row]:
    if type(workers) is not int or workers < 1:
        raise ValueError("workers must be a positive integer")
    jobs: list[tuple[str, str, pd.DataFrame, Row, Row]] = []
    real: Row = {}
    for c in plan["cadences"]:
        path = root / c["file"]
        if hashlib.sha256(path.read_bytes()).hexdigest() != c["sha256"]:
            raise ValueError(f"cadence hash changed for {path.name}")
        sid = c["source_id"]
        df, raw = _load(path, sid)
        if len(df) != c["n_valid"] or len(raw) != c["n_raw"]:
            raise ValueError(f"measurement selection changed for {sid}")
        truth, variants = _simulate(df, c, plan)
        jobs.extend((sid, case, variants[case], truth, plan) for case in plan["cases"])
        if sid == plan["control_source_id"]:
            real = {
                "source_id": sid,
                "sha256": c["sha256"],
                "visits": [
                    {
                        "transit_id": str(t),
                        "bit55": bool(int(raw[t]["radial_velocity_status"]) & (1 << 55)),
                        "bit56": bool(int(raw[t]["radial_velocity_status"]) & (1 << 56)),
                        "outlier_status": int(raw[t]["outlier_status"]),
                    }
                    for t in df.transit_id
                ],
                "fits": {
                    key: rv_modes.search_rv_modes(frame, **plan["search"])
                    for key, frame in _control_subsets(df, raw).items()
                },
            }
    if not real:
        raise ValueError("development control absent from RV plan")
    if workers == 1:
        rows = [_trial(job) for job in jobs]
    else:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            rows = list(pool.map(_trial, jobs))
    return rows, real


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("raw_dir", type=Path)
    parser.add_argument("plan", type=Path)
    parser.add_argument("out_dir", type=Path)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    plan_bytes = args.plan.read_bytes()
    plan = json.loads(plan_bytes)
    solver_sha256 = hashlib.sha256(Path(rv_modes.__file__).read_bytes()).hexdigest()
    rows, real = run(args.raw_dir, plan, args.workers)
    summary = {
        "plan_sha256": hashlib.sha256(plan_bytes).hexdigest(),
        "solver_sha256": solver_sha256,
        "by_case": summarize(rows, plan),
    }
    for file, data in (("tyc3143.json", real), ("calibration-summary.json", summary)):
        atomic_write(args.out_dir / file, json.dumps(data, indent=2, allow_nan=False) + "\n")
    archive = json.dumps({"summary": summary, "trials": rows}, allow_nan=False).encode()
    atomic_write_bytes(args.out_dir / "calibration.json.gz", gzip.compress(archive, mtime=0))


if __name__ == "__main__":
    main()
