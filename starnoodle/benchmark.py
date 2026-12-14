"""Empirical false-alarm rate (FAR), injection-recovery completeness, and NSS benchmark calibration."""

from __future__ import annotations

import json
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from scipy.stats import beta

from starnoodle.hunt import VettingCriteria, vet_orbit
from starnoodle.integrity import atomic_write, sanitize_json
from starnoodle.solvers.astrometry import (
    acceleration_columns,
    compare_with_published,
    design,
    fit_orbit,
    fit_orbit_with_acceleration,
    jerk_columns,
    single_star_columns,
    transit_normal_points,
)
from starnoodle.solvers.kepler import thiele_innes
from starnoodle.solvers.loto import loto_stability
from starnoodle.solvers.posterior import sample_orbit_posterior
from starnoodle.sources.datalink import DEFAULT_RAW_DIR, load_epoch_astrometry
from starnoodle.sources.gaia_tap import BENCHMARKS, fetch_published_orbit
from starnoodle.sources.http import GaiaServiceError
from starnoodle.sources.provenance import utc_now_iso
from starnoodle.verify import run_adversarial_stress_test, verify_discovery

SYSTEMATICS_SUMMARY: dict[str, Any] = {
    "parallax_zero_point_mas": None,
    "parallax_sys_sigma_mas": 0.017,
    "parallax_zero_point_ref": "Lindegren et al. (2021, A&A 649, A4), EDR3 sensitivity scale only. No DR4 correction or uncertainty floor applied.",
    "perspective_accel_max_displacement_uas_benchmarks": None,
    "perspective_accel_max_displacement_uas_discoveries": None,
    "perspective_accel_note": "Unmodeled. No source-by-source upper bound has been established.",
}


def simulate_null(df_cadence: pd.DataFrame, null_class: str, seed: int) -> pd.DataFrame:
    """Replace measured displacements with synthetic nulls on a fixed CCD cadence."""
    rng = np.random.default_rng(seed)
    df = df_cadence.copy()
    base = single_star_columns(df)
    coef5 = np.array([0.2, -0.15, 5.0, -12.0, 8.0], dtype=float)
    signal = base @ coef5

    if null_class == "single_low_jitter":
        jit = 0.025
    elif null_class == "single_high_jitter":
        jit = 0.25
    elif null_class == "pure_accel":
        jit = 0.025
        amp = float(rng.uniform(0.5, 1.5))
        ang = float(rng.uniform(0.0, 2.0 * np.pi))
        acc_cols = acceleration_columns(df, base=base)[:, 5:7]
        signal = signal + acc_cols @ np.array([amp * np.cos(ang), amp * np.sin(ang)])
    elif null_class == "pure_jerk":
        jit = 0.025
        amp_a = float(rng.uniform(0.3, 1.0))
        amp_j = float(rng.uniform(0.5, 2.0))
        j_cols = jerk_columns(df)[:, 5:9]
        signal = signal + j_cols @ np.array([amp_a, -0.6 * amp_a, amp_j, -0.5 * amp_j])
    else:
        raise ValueError(f"unknown null_class: {null_class}")

    tr_ids, inv = np.unique(df["transit_id"].values, return_inverse=True)
    tr_jit = rng.normal(0.0, jit, size=len(tr_ids))[inv]
    df["w"] = signal + tr_jit + rng.normal(0.0, df["err"].values)

    return df


def _run_null_trial(job: dict[str, Any]) -> dict[str, Any]:
    null_class = job["null_class"]
    seed = int(job["seed"])
    criteria = job["criteria"]
    df = simulate_null(job["df"], null_class, seed)
    stage = "orbit"
    try:
        res = fit_orbit(df)
        passed, reasons = vet_orbit(res, criteria)
        if not passed and res.n_transits > 14:
            stage = "acceleration"
            res14 = fit_orbit_with_acceleration(df, orbit12=res)
            passed14, _ = vet_orbit(res14, criteria)
            if passed14:
                passed = True
                reasons = ()
        return {"null_class": null_class, "passed": bool(passed), "stage": stage, "reasons": list(reasons)}
    except (ValueError, RuntimeError, ArithmeticError, np.linalg.LinAlgError) as exc:
        return {
            "null_class": null_class,
            "passed": False,
            "stage": stage,
            "reasons": ["fit_failed"],
            "failure": {"seed": seed, "stage": stage, "error": type(exc).__name__},
        }


def matches_injection(period: float, a0: float, true_period: float, true_a0: float) -> bool:
    """Use the same period and photocentre tolerances for all vetted injections."""
    return bool(abs(period - true_period) / true_period < 0.15 and abs(a0 - true_a0) / max(true_a0, 1e-6) < 0.30)


def _run_injection_trial(job: dict[str, Any]) -> dict[str, Any]:
    df_cadence: pd.DataFrame = job["df"]
    period: float = float(job["period"])
    ecc: float = float(job["ecc"])
    snr: float = float(job["snr"])
    sigma_al: float = float(job["sigma_al"])
    seed: int = int(job["seed"])
    criteria: VettingCriteria = job["criteria"]

    rng = np.random.default_rng(seed)
    a0_true = snr * sigma_al
    inc_true = float(np.degrees(np.arccos(rng.uniform(-0.85, 0.85))))
    omega_true = float(rng.uniform(0.0, 360.0))
    node_true = float(rng.uniform(0.0, 180.0))
    tp_true = float(rng.uniform(0.0, period))

    df = df_cadence.copy()
    ti = thiele_innes(a0_true, inc_true, omega_true, node_true)
    coef = np.array([0.2, -0.15, 5.0, -12.0, 8.0, *ti], dtype=float)
    mat = design(df, period, ecc, tp_true)
    tr_ids, inv = np.unique(df["transit_id"].values, return_inverse=True)
    tr_jit = rng.normal(0.0, 0.02, size=len(tr_ids))[inv]
    df["w"] = mat @ coef + tr_jit + rng.normal(0.0, df["err"].values)

    try:
        res = fit_orbit(df)
        passed, _ = vet_orbit(res, criteria)
        recovered = bool(passed and matches_injection(res.period, res.semi_major_axis, period, a0_true))
    except (ValueError, RuntimeError, ArithmeticError, np.linalg.LinAlgError) as exc:
        return {
            "period": period,
            "ecc": ecc,
            "snr": snr,
            "recovered": False,
            "failure": {"seed": seed, "stage": "orbit", "error": type(exc).__name__},
        }

    return {"period": period, "ecc": ecc, "snr": snr, "recovered": recovered}


def _outcomes(results: list[dict[str, Any]]) -> dict[str, Any]:
    failures = [r["failure"] for r in results if "failure" in r]
    return {
        "n_eligible": len(results),
        "n_completed": len(results) - len(failures),
        "n_failed": len(failures),
        "failures": failures,
    }


def binomial_upper_95(alerts: int, n: int) -> float | None:
    """One-sided Clopper-Pearson limit under the binomial trial model."""
    if not n:
        return None
    return 1.0 if alerts == n else float(beta.ppf(0.95, alerts + 1, n - alerts))


def _null_summary(results: list[dict[str, Any]]) -> dict[str, Any]:
    """A failed eligible fallback leaves the whole trial unresolved."""
    counts = _outcomes(results)
    n = len(results)
    completed = counts["n_completed"]
    alerts = sum(1 for r in results if r["passed"])
    possible = alerts + counts["n_failed"]
    fallback = [r for r in results if r.get("stage") == "acceleration"]
    return {
        **counts,
        "n_false_positives": alerts,
        "n_possible_alerts": possible,
        "empirical_far": alerts / completed if completed else None,
        "far_upper_95cl": binomial_upper_95(possible, n),
        "acceleration_fallback": {
            "n_eligible": len(fallback),
            "n_completed": sum(1 for r in fallback if "failure" not in r),
            "n_false_positives": sum(1 for r in fallback if r["passed"]),
        },
    }


def _load_nss_cache(nss_cache_path: str | Path) -> dict[str, list[dict[str, Any]]]:
    """Load cached published Gaia NSS orbital rows from JSON or CSV, preserving exact 64-bit IDs."""
    path = Path(nss_cache_path)
    by_sid: dict[str, list[dict[str, Any]]] = {}
    if path.suffix.lower() == ".csv":
        df = pd.read_csv(path, dtype={"source_id": str})
        if "source_id" not in df.columns:
            raise ValueError("NSS cache CSV must include a source_id column")
        for rec in df.to_dict(orient="records"):
            sid = str(rec["source_id"]).strip()
            by_sid.setdefault(sid, []).append(dict(rec))
        return by_sid

    payload = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(payload, dict):
        if isinstance(payload.get("rows"), list):
            items = payload["rows"]
        elif isinstance(payload.get("benchmarks"), list):
            items = payload["benchmarks"]
        else:
            for key, val in payload.items():
                if isinstance(val, dict):
                    sid = str(val.get("source_id", key)).strip()
                    by_sid.setdefault(sid, []).append(dict(val))
                elif isinstance(val, list):
                    for row in val:
                        if isinstance(row, dict):
                            sid = str(row.get("source_id", key)).strip()
                            by_sid.setdefault(sid, []).append(dict(row))
            return by_sid
    elif isinstance(payload, list):
        items = payload
    else:
        raise ValueError("Unsupported NSS cache JSON structure")

    for row in items:
        if isinstance(row, dict) and "source_id" in row:
            sid = str(row["source_id"]).strip()
            by_sid.setdefault(sid, []).append(dict(row))
    return by_sid


def _lookup_nss_cache(
    cache: dict[str, list[dict[str, Any]]],
    source_id: int,
    where: str,
) -> pd.Series | None:
    rows = cache.get(str(source_id))
    if not rows:
        return None
    if "solution_type='Orbital'" in where:
        for row in rows:
            if row.get("solution_type") == "Orbital":
                return pd.Series(row)
    return pd.Series(rows[0])


def run_benchmark_validation(
    *,
    raw_dir: str | Path = DEFAULT_RAW_DIR,
    run_nss_tap: bool = True,
    nss_cache_path: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Run all 7 local Gaia DR4 benchmarks and compare against published gaiadr4.nss_two_body_orbit."""
    keys = ("gaia4", "bh3", "bh1", "bh16", "bh17", "bh21", "exo2748")
    nss_cache = _load_nss_cache(nss_cache_path) if nss_cache_path is not None else None
    out: list[dict[str, Any]] = []
    for key in keys:
        b = BENCHMARKS[key]
        csv_path = Path(raw_dir) / f"{b.source_id}.epoch_astrometry.csv"
        if not csv_path.exists():
            continue
        df = load_epoch_astrometry(csv_path)
        t0 = time.perf_counter()
        res = fit_orbit(df, max_period=b.max_period)
        elapsed_s = time.perf_counter() - t0
        loto_max_sigma: float | None = None
        try:
            loto_out = loto_stability(df, res, top_k_folds=6)
            loto_max_sigma = float(loto_out["max_sigma"])
        except (ValueError, RuntimeError, ArithmeticError, np.linalg.LinAlgError):
            loto_max_sigma = None
        post_dict: dict[str, Any] | None = None
        post_ess: float | None = None
        try:
            post = sample_orbit_posterior(
                df,
                res,
                m1=b.m1,
                max_period=max(b.max_period * 3.0, res.period * 2.0, 20000.0),
                n_samples=2000,
                n_steps=400,
                burn=100,
                seed=0,
            )
            post_dict = post.to_dict()
            post_ess = float(post.ess)
        except (ValueError, RuntimeError, ArithmeticError, np.linalg.LinAlgError):
            post_dict = None
            post_ess = None
        vrep = verify_discovery(
            df,
            res,
            loto_max_sigma=loto_max_sigma,
            alias_dbic=res.alias_dbic if res.alias_search_complete else None,
            ess=post_ess,
            posterior=post_dict,
            include_extended_pillars=True,
        )
        report = vrep.to_dict()
        entry: dict[str, Any] = {
            "key": key,
            "name": b.name,
            "source_id": str(b.source_id),
            "period": res.period,
            "period_error": res.period_error,
            "eccentricity": res.eccentricity,
            "eccentricity_error": res.eccentricity_error,
            "semi_major_axis": res.semi_major_axis,
            "semi_major_axis_error": res.semi_major_axis_error,
            "jitter": res.jitter,
            "rms_mas": res.rms_mas,
            "tuwe_single": res.tuwe_single,
            "tuwe_orbit": res.tuwe_orbit,
            "dbic_vs_jerk": res.dbic_vs_jerk,
            "mass_function": res.mass_function,
            "mass_function_error": res.mass_function_error,
            "loto_max_sigma": round(loto_max_sigma, 4) if loto_max_sigma is not None else None,
            "posterior_ess": round(post_ess, 1) if post_ess is not None else None,
            "elapsed_s": round(elapsed_s, 3),
            "max_pull_sigma": None,
            "pulls": None,
            "comparison_status": "NOT_REQUESTED",
            "verification_coverage": report["coverage_status"],
            "verification_n_unavailable": report["n_unavailable"],
            "verification_n_error": report["n_error"],
            "verification_status": vrep.overall_status,
            "verification_n_pass": vrep.n_pass,
            "verification_n_warn": vrep.n_warn,
            "verification_n_fail": vrep.n_fail,
        }
        pub: pd.Series | None = None
        comparison_source: str | None = None
        if run_nss_tap:
            try:
                pub = fetch_published_orbit(b.source_id, table=b.table, where=b.where)
                comparison_source = "tap"
            except (GaiaServiceError, LookupError, OSError, ValueError, TypeError, ArithmeticError) as exc:
                if nss_cache is not None:
                    pub = _lookup_nss_cache(nss_cache, b.source_id, b.where)
                    if pub is not None:
                        comparison_source = "nss_cache"
                if pub is None:
                    entry.update(comparison_status="ERROR", comparison_error=type(exc).__name__)
        elif nss_cache is not None:
            pub = _lookup_nss_cache(nss_cache, b.source_id, b.where)
            if pub is not None:
                comparison_source = "nss_cache"
            else:
                entry["comparison_status"] = "UNAVAILABLE"

        if pub is not None:
            try:
                rows, worst = compare_with_published(res, pub)
                complete = bool(rows) and all(np.isfinite(v["pull"]) for v in rows.values())
                entry["comparison_status"] = "COMPLETE" if complete else "INCOMPLETE"
                entry["comparison_source"] = comparison_source
                if complete:
                    entry["max_pull_sigma"] = round(float(worst), 3)
                entry["pulls"] = {
                    k: round(float(v["pull"]), 3) if np.isfinite(v["pull"]) else None for k, v in rows.items()
                }
            except (KeyError, ValueError, TypeError, ArithmeticError) as exc:
                entry.update(comparison_status="ERROR", comparison_error=type(exc).__name__)
        out.append(entry)
    return out


def run_calibration(
    *,
    raw_dir: str | Path = DEFAULT_RAW_DIR,
    n_null_per_class: int = 10,
    n_inj_seeds: int = 2,
    periods: tuple[float, ...] = (30.0, 180.0, 600.0, 1800.0, 3200.0),
    eccs: tuple[float, ...] = (0.05, 0.50, 0.85),
    snrs: tuple[float, ...] = (3.0, 6.0, 12.0),
    workers: int = 4,
    run_nss_tap: bool = True,
    nss_cache_path: str | Path | None = None,
    seed: int = 42,
    out_path: str | Path | None = None,
) -> dict[str, Any]:
    """Run empirical FAR calibration, injection-recovery completeness grid, and 7-benchmark validation."""
    if any(type(n) is not int or n < 0 for n in (n_null_per_class, n_inj_seeds)):
        raise ValueError("trial counts must be nonnegative integers")
    for values, name in ((periods, "period"), (eccs, "eccentricity"), (snrs, "snr")):
        if len(set(values)) != len(values) or not np.isfinite(values).all():
            raise ValueError(f"expected distinct finite {name} values")
    if any(v <= 0 for v in (*periods, *snrs)) or any(not 0 <= e < 1 for e in eccs):
        raise ValueError("injections require positive period and SNR, and eccentricity in [0,1)")
    t_start = time.perf_counter()
    criteria = VettingCriteria()

    cadence_dfs: list[pd.DataFrame] = []
    cadence_ids: list[str] = []
    for sid in (1457486023639239296, 4318465066420528000):
        p = Path(raw_dir) / f"{sid}.epoch_astrometry.csv"
        if p.exists():
            cadence_dfs.append(load_epoch_astrometry(p))
            cadence_ids.append(str(sid))
    if not cadence_dfs:
        raise FileNotFoundError(f"no Gaia DR4 cadence CSVs found in {raw_dir}")

    # 1. Empirical FAR under 4 null classes
    null_classes = ("single_low_jitter", "single_high_jitter", "pure_accel", "pure_jerk")
    null_jobs: list[dict[str, Any]] = []
    idx = 0
    for cls in null_classes:
        for i in range(n_null_per_class):
            null_jobs.append(
                {
                    "df": cadence_dfs[i % len(cadence_dfs)],
                    "null_class": cls,
                    "seed": seed + 1000 + idx,
                    "criteria": criteria,
                }
            )
            idx += 1

    # 2. Injection-recovery completeness grid on gaia4 cadence
    df_inj = cadence_dfs[0]
    # The original centroid values are not part of the injection experiment.
    template = transit_normal_points(df_inj, clip_sigma=None)
    sigma_al = float(np.median(template["err"].values))
    inj_jobs: list[dict[str, Any]] = []
    j_idx = 0
    for per in periods:
        for ecc in eccs:
            for snr in snrs:
                for _ in range(n_inj_seeds):
                    inj_jobs.append(
                        {
                            "df": df_inj,
                            "period": per,
                            "ecc": ecc,
                            "snr": snr,
                            "sigma_al": sigma_al,
                            "seed": seed + 5000 + j_idx,
                            "criteria": criteria,
                        }
                    )
                    j_idx += 1

    if workers <= 1:
        null_results = [_run_null_trial(j) for j in null_jobs]
        inj_results = [_run_injection_trial(j) for j in inj_jobs]
    else:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            null_results = list(pool.map(_run_null_trial, null_jobs))
            inj_results = list(pool.map(_run_injection_trial, inj_jobs))

    by_class: dict[str, dict[str, Any]] = {}
    for cls in null_classes:
        sub = [r for r in null_results if r["null_class"] == cls]
        by_class[cls] = {"n_trials": len(sub), **_null_summary(sub)}

    far_summary = {
        "n_null": len(null_results),
        **_null_summary(null_results),
        "by_class": by_class,
        "cadence_source_ids": cadence_ids[:n_null_per_class],
        "scope": "Synthetic trials with orbit vetting and eligible acceleration fallback on repeated cadences. "
        "Empirical FAR uses completed trials. The one-sided 95% binomial upper bound counts failures as alerts. "
        "This is a simulation diagnostic, not a survey false-alert bound.",
    }

    # Aggregate completeness by (period, ecc, snr) cell and marginal summaries.
    cell_map: dict[tuple[float, float, float], list[dict[str, Any]]] = {}
    for r in inj_results:
        key = (float(r["period"]), float(r["ecc"]), float(r["snr"]))
        cell_map.setdefault(key, []).append(r)

    cells = []
    for (period, eccentricity, snr), trials in sorted(cell_map.items()):
        recovered = sum(1 for trial in trials if trial["recovered"])
        cells.append(
            {
                "period_d": period,
                "eccentricity": eccentricity,
                "snr": snr,
                "n_trials": len(trials),
                **_outcomes(trials),
                "n_recovered": recovered,
                "completeness": round(recovered / len(trials), 4),
            }
        )
    by_snr = {
        str(snr): round(
            sum(1 for r in inj_results if r["snr"] == snr and r["recovered"])
            / max(sum(1 for r in inj_results if r["snr"] == snr), 1),
            4,
        )
        for snr in snrs
        if inj_results
    }
    by_period = {
        (str(int(per)) if float(per).is_integer() else str(per)): round(
            sum(1 for r in inj_results if r["period"] == per and r["recovered"])
            / max(sum(1 for r in inj_results if r["period"] == per), 1),
            4,
        )
        for per in periods
        if inj_results
    }

    benchmarks = run_benchmark_validation(raw_dir=raw_dir, run_nss_tap=run_nss_tap, nss_cache_path=nss_cache_path)
    adv = run_adversarial_stress_test(template, seed=seed)
    n_bench = len(benchmarks)
    n_bench_pass = sum(
        b.get("verification_status") == "PASS" and b.get("verification_coverage") == "COMPLETE" for b in benchmarks
    )
    adv["n_real_benchmarks_without_failures"] = sum(b.get("verification_n_fail") == 0 for b in benchmarks)
    adv["n_real_benchmarks"] = n_bench
    adv["n_real_benchmarks_passed"] = n_bench_pass
    adv["real_benchmark_pass_rate"] = round(n_bench_pass / n_bench, 4) if n_bench else None

    n_recovered = sum(1 for r in inj_results if r["recovered"])
    payload: dict[str, Any] = {
        "generated_at_utc": utc_now_iso(),
        "seed": seed,
        "elapsed_s": round(time.perf_counter() - t_start, 2),
        "sigma_al_mas": round(sigma_al, 4),
        "far": far_summary,
        "completeness": {
            "n_injections": len(inj_results),
            **_outcomes(inj_results),
            "cadence_source_id": cadence_ids[0],
            "scope": "Orbit vetting only on one cadence. Failed fits count as missed recoveries. Inclination is sampled uniformly in cos(i) from -0.85 to 0.85. SNR sets the axis in units of the median unclipped formal transit error.",
            "n_recovered": n_recovered,
            "overall": round(n_recovered / len(inj_results), 4) if inj_results else None,
            "by_snr": by_snr,
            "by_period_d": by_period,
            "cells": cells,
        },
        "benchmarks": benchmarks,
        "adversarial": adv,
        "systematics": SYSTEMATICS_SUMMARY,
    }

    if out_path is not None:
        atomic_write(out_path, json.dumps(sanitize_json(payload), indent=2, allow_nan=False))

    return payload
