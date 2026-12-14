"""Persistent SQLite discovery catalog with resumable harvesting, parallel screening, and NSS verification."""

from __future__ import annotations

import csv
import hashlib
import json
import re
import sqlite3
import time
from collections.abc import Callable, Iterator
from concurrent.futures import ProcessPoolExecutor, as_completed
from contextlib import contextmanager
from dataclasses import asdict
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from starnoodle import gaia
from starnoodle.evidence import bind_verification, check_file_identity, external_files, verification_snapshot
from starnoodle.gaia import DEFAULT_RAW_DIR, GaiaServiceError, load_epoch_astrometry, load_epoch_rv
from starnoodle.hunt import (
    SOLAR_TO_JUPITER_MASS,
    VettingCriteria,
    absolute_g_mag,
    assign_tier,
    classify_companion,
    estimate_host_mass,
    is_white_dwarf,
    vet_orbit,
)
from starnoodle.integrity import atomic_write, fingerprint, posterior_signature, sanitize_json, software_manifest
from starnoodle.orbit import (
    JointOrbitResult,
    OrbitResult,
    OrbitWithAccelResult,
    RVOrbitResult,
    fit_astrometry_for_sb1,
    fit_joint_orbit,
    fit_orbit,
    fit_orbit_with_acceleration,
    fit_rv_orbit,
    loto_stability,
    sample_orbit_posterior,
    screen_residual_orbit,
)
from starnoodle.plots import save_discovery_svg
from starnoodle.solvers.astrometry import transit_normal_points
from starnoodle.solvers.eclipse import EclipseLightCurve, compare_eclipse_motion
from starnoodle.solvers.rv_modes import search_rv_modes, validate_search_config
from starnoodle.sources.provenance import exact_source_id
from starnoodle.verify import check_original_scan_context, verify_discovery

_SCHEMA = """
CREATE TABLE IF NOT EXISTS targets (
    source_id INTEGER PRIMARY KEY,
    niche TEXT NOT NULL,
    ra REAL,
    dec REAL,
    parallax REAL,
    phot_g_mean_mag REAL,
    bp_rp REAL,
    ruwe REAL,
    astrometric_excess_noise REAL,
    ipd_gof_harmonic_amplitude REAL,
    m1 REAL,
    teff_gspphot REAL,
    astro_path TEXT,
    rv_path TEXT,
    astro_status TEXT NOT NULL DEFAULT 'pending',
    rv_status TEXT NOT NULL DEFAULT 'pending',
    fetch_attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    nss_verified INTEGER,
    priority_score REAL NOT NULL DEFAULT 0.0,
    next_retry_after TEXT,
    simbad_id TEXT,
    simbad_otype TEXT,
    simbad_sp_type TEXT,
    simbad_known_binary INTEGER,
    sb1_period REAL,
    sb1_eccentricity REAL,
    sb1_t_periastron REAL,
    sb1_k1 REAL,
    sb1_mass_function REAL,
    stellar_params_json TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fits (
    source_id INTEGER PRIMARY KEY REFERENCES targets(source_id),
    mode TEXT NOT NULL,
    passed INTEGER NOT NULL,
    tier TEXT NOT NULL,
    classification TEXT,
    rv_confirmed INTEGER NOT NULL DEFAULT 0,
    loto_max_sigma REAL,
    loto_max_dp_rel REAL,
    loto_max_de REAL,
    sb1_metadata_json TEXT,
    dilution_ratio REAL,
    m2_dyn_msun REAL,
    residual_2nd_dbic REAL,
    posterior_json TEXT,
    result_json TEXT,
    reasons_json TEXT NOT NULL,
    data_signature TEXT NOT NULL,
    fitted_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS eclipse_results (
    source_id INTEGER PRIMARY KEY REFERENCES targets(source_id),
    input_signature TEXT NOT NULL,
    result_json TEXT NOT NULL,
    scored_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rv_mode_results (
    source_id INTEGER PRIMARY KEY REFERENCES targets(source_id),
    input_signature TEXT NOT NULL,
    result_json TEXT NOT NULL,
    attempts INTEGER NOT NULL,
    scored_at TEXT NOT NULL
);
"""

_META_COLS = (
    "ra",
    "dec",
    "parallax",
    "phot_g_mean_mag",
    "bp_rp",
    "ruwe",
    "astrometric_excess_noise",
    "ipd_gof_harmonic_amplitude",
    "m1",
    "teff_gspphot",
    "sb1_period",
    "sb1_eccentricity",
    "sb1_t_periastron",
    "sb1_k1",
    "sb1_mass_function",
)

_TIER_ORDER = {"GOLD": 0, "VERIFIED": 1, "PROVISIONAL": 2, "REJECTED": 3}


def _utc_now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _utc_after(seconds: float) -> str:
    return (datetime.now(UTC) + timedelta(seconds=seconds)).strftime("%Y-%m-%dT%H:%M:%SZ")


def _result_from_dict(mode: str, data: dict[str, Any]) -> OrbitResult | RVOrbitResult:
    """Reconstruct OrbitResult / JointOrbitResult / OrbitWithAccelResult / RVOrbitResult from stored JSON."""
    cls: type[OrbitResult] | type[RVOrbitResult]
    if mode == "joint":
        cls = JointOrbitResult
    elif mode == "triple":
        cls = OrbitWithAccelResult
    elif mode == "rv_only":
        cls = RVOrbitResult
    elif mode == "astro":
        cls = OrbitResult
    else:
        raise ValueError(f"Unsupported fit mode: {mode!r}")
    valid_fields = set(cls.__dataclass_fields__)
    kwargs = {k: v for k, v in data.items() if k in valid_fields}
    return cls(**kwargs)


_SCREEN_MODEL_VERSION = 7
_MAX_FIT_ATTEMPTS = 3


def _fit_inputs(job: dict[str, Any]) -> dict[str, Any]:
    """Fingerprint the worker inputs independently of file locations and timestamps."""
    inputs = {
        **{
            k: v
            for k, v in job.items()
            if k not in {"data_signature", "fit_attempts", "input_error", "previous_result"}
        },
        "criteria": asdict(job["criteria"]),
        "model": _SCREEN_MODEL_VERSION,
        "software": software_manifest(),
    }
    for key in ("astro_path", "rv_path"):
        if inputs[key]:
            with Path(inputs[key]).open("rb") as stream:
                inputs[key] = hashlib.file_digest(stream, "sha256").hexdigest()
    inputs["source_id"] = str(inputs["source_id"])
    return inputs


def _data_signature(job: dict[str, Any]) -> str:
    return fingerprint(_fit_inputs(job))


def _public_catalog_value(value: Any, key: str = "") -> Any:
    """Keep public records portable and represent absent finite estimates as null."""
    if key == "external_files":
        if not isinstance(value, dict):
            return None
        return {
            name: {
                "name": Path(entry.get("path") or entry.get("name") or "unknown").name,
                "sha256": entry.get("sha256"),
            }
            if isinstance(entry, dict) and isinstance(entry.get("path", entry.get("name", "unknown")), str)
            else None
            for name, entry in value.items()
        }
    if key == "rv_modes" and isinstance(value, dict) and value.get("predictions"):
        # The page uses one follow-up comparison. Full grids remain in the branch archive.
        grid = value["predictions"]
        ranked = [p for p in grid if p["top_two_gap_kms"] is not None]
        value = {
            **value,
            "predictions": [max(ranked, key=lambda p: p["top_two_gap_kms"])] if ranked else [],
            "prediction_grid_summary": {"n_epochs": len(grid), "retained": "largest_top_two_gap_only"},
        }
    if isinstance(value, dict):
        return {k: _public_catalog_value(v, k) for k, v in value.items()}
    if isinstance(value, list):
        return [_public_catalog_value(v) for v in value]
    if key in {"astro_path", "rv_path"} and value:
        return Path(value).name
    if (key == "source_id" or key.endswith("_source_id")) and value is not None:
        return str(value)
    if isinstance(value, float) and not np.isfinite(value):
        return None
    return value


def _current_secondary(
    raw_result: str | None,
    rv_path: str | None,
    *,
    software: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Do not export branch evidence as current after its observations or code change."""
    if raw_result is None:
        return None
    saved = json.loads(raw_result)
    current_software = software if software is not None else software_manifest()
    if saved.get("software") != current_software:
        return {"status": "error", "reason": "implementation_changed_since_search", "stale": True, "promoted": False}
    raw_hash = None
    if rv_path is not None:
        try:
            raw_hash = hashlib.sha256(Path(rv_path).read_bytes()).hexdigest()
        except OSError:
            return {
                "status": "error",
                "reason": "observations_unavailable_since_search",
                "stale": True,
                "promoted": False,
            }
    if raw_hash != saved.get("raw_sha256"):
        return {"status": "error", "reason": "observations_changed_since_search", "stale": True, "promoted": False}
    return saved


def _screen_jobs(jobs: list[dict[str, Any]], workers: int) -> Iterator[dict[str, Any]]:
    if workers <= 1 or len(jobs) <= 1:
        yield from map(_fit_one_job, jobs)
        return
    with ProcessPoolExecutor(max_workers=min(workers, len(jobs))) as pool:
        pending = [pool.submit(_fit_one_job, job) for job in jobs]
        for future in as_completed(pending):
            yield future.result()


def _fill_catalog(
    cache: dict[str, dict[str, Any]],
    missing_ids: list[int],
    fetch: Callable[[], dict[int, dict[str, Any]]],
    **failure_fields: str,
) -> None:
    if not missing_ids:
        return
    try:
        results = fetch()
    except (OSError, ValueError, RuntimeError) as exc:
        # Public reports must not contain service response bodies or request URLs.
        for sid in missing_ids:
            cache[str(sid)] = {"error_type": type(exc).__name__, **failure_fields}
    else:
        for sid in missing_ids:
            if sid in results:
                cache[str(sid)] = results[sid]


def _float_or_none(val: Any) -> float | None:
    if val is None or isinstance(val, (bool, np.bool_)):
        return None
    try:
        f = float(val)
    except (TypeError, ValueError):
        return None
    return f if np.isfinite(f) else None


def _first_float(*vals: Any) -> float | None:
    for val in vals:
        parsed = _float_or_none(val)
        if parsed is not None:
            return parsed
    return None


def _fit_one_job_unchecked(job: dict[str, Any]) -> dict[str, Any]:
    """Pickleable worker function for parallel ProcessPoolExecutor screening."""
    sid = int(job["source_id"])
    astro_path = job["astro_path"]
    rv_path = job["rv_path"]
    use_rv = bool(job["use_rv"])
    check_triples = bool(job["check_triples"])
    run_loto = bool(job["run_loto"])
    m1_raw = job["m1"]
    phot_g = job.get("phot_g_mean_mag")
    plx_meta = job.get("parallax")
    bp_rp_meta = job.get("bp_rp")
    m1_est, _, _ = estimate_host_mass(
        phot_g_mean_mag=_float_or_none(phot_g),
        parallax=_float_or_none(plx_meta),
        bp_rp=_float_or_none(bp_rp_meta),
        mass_flame=_float_or_none(m1_raw),
    )
    m1 = m1_est if m1_est is not None else _float_or_none(m1_raw)
    is_wd_host = is_white_dwarf(
        absolute_g_mag(_float_or_none(phot_g), _float_or_none(plx_meta)), _float_or_none(bp_rp_meta)
    )
    ipd_harmonic = job["ipd_harmonic"]
    sb1_period = job.get("sb1_period")
    sb1_ecc = job.get("sb1_eccentricity")
    sb1_tp = job.get("sb1_t_periastron")
    sb1_k1 = job.get("sb1_k1")
    criteria: VettingCriteria = job["criteria"]
    sig = str(job["data_signature"])

    t0 = time.perf_counter()
    try:
        if job.get("input_error"):
            raise OSError(job["input_error"])
        has_astro = bool(astro_path) and Path(str(astro_path)).exists()
        df_rv = None
        if use_rv and rv_path and Path(str(rv_path)).exists():
            loaded_rv = load_epoch_rv(str(rv_path))
            if len(loaded_rv) > 0:
                df_rv = loaded_rv

        # Mode A: RV-only target (no epoch astrometry CSV yet) -> pure-RV Keplerian fit.
        if not has_astro and df_rv is not None:
            rv_res = fit_rv_orbit(df_rv)
            k1_sig = (
                rv_res.semi_amplitude_kms / rv_res.semi_amplitude_kms_error
                if rv_res.semi_amplitude_kms_error > 0.0
                else 0.0
            )
            reasons_rv: list[str] = []
            if rv_res.rv_dbic_vs_const < 20.0:
                reasons_rv.append(f"rv_dbic={rv_res.rv_dbic_vs_const:.1f}<20")
            if np.isfinite(rv_res.alias_dbic) and rv_res.alias_dbic < 10.0:
                reasons_rv.append(f"alias_dbic={rv_res.alias_dbic:.1f}<10")
            if k1_sig < 5.0:
                reasons_rv.append(f"K1/err={k1_sig:.1f}<5")
            if rv_res.eccentricity >= 0.95:
                reasons_rv.append(f"e={rv_res.eccentricity:.3f}>=0.95")
            passed_rv = len(reasons_rv) == 0
            tier_rv = "VERIFIED" if passed_rv else "REJECTED"
            res_dict: dict[str, Any] = rv_res.to_dict()
            res_dict["residual_status"] = "excluded"
            res_dict["residual_reason"] = "rv_only"
            res_dict["elapsed_s"] = time.perf_counter() - t0
            return {
                "source_id": sid,
                "mode": "rv_only",
                "passed": int(passed_rv),
                "tier": tier_rv,
                "classification": "rv_binary" if passed_rv else None,
                "rv_confirmed": int(passed_rv),
                "loto_max_sigma": None,
                "loto_max_dp_rel": None,
                "loto_max_de": None,
                "sb1_metadata_json": None,
                "dilution_ratio": None,
                "m2_dyn_msun": None,
                "residual_2nd_dbic": None,
                "result_json": json.dumps(res_dict),
                "reasons_json": json.dumps(reasons_rv),
                "data_signature": sig,
                "fit_attempts": job["fit_attempts"],
                "failed": False,
            }

        df_astro = load_epoch_astrometry(str(astro_path))

        # Mode B: Astro + optional RV (+ 14p triple fallback).
        if df_rv is not None:
            res: OrbitResult = fit_joint_orbit(df_astro, df_rv)
            mode = "joint"
        else:
            res = fit_orbit(df_astro)
            mode = "astro"

        passed, reasons = vet_orbit(res, criteria)

        branch_diagnostics: dict[str, Any] = {}
        if not passed and check_triples and res.n_transits > 14:
            try:
                res14 = fit_orbit_with_acceleration(df_astro, orbit12=res)
                passed14, _ = vet_orbit(res14, criteria)
                branch_diagnostics["acceleration"] = {"status": "scored", "passed": passed14}
                if passed14:
                    res = res14
                    mode = "triple"
                    passed = True
                    reasons = ()
            except (ValueError, RuntimeError, np.linalg.LinAlgError) as exc:
                branch_diagnostics["acceleration"] = {"status": "error", "error_type": type(exc).__name__}

        # Mode C: If known SB1 orbital elements are present, also run SB1-seeded linear astrometry.
        sb1_metadata_json = None
        dilution_ratio = None
        m2_dyn_msun = None
        if sb1_period is not None and sb1_ecc is not None and sb1_tp is not None:
            try:
                sb1_res = fit_astrometry_for_sb1(
                    df_astro,
                    float(sb1_period),
                    float(sb1_ecc),
                    float(sb1_tp),
                    sb1_k1=float(sb1_k1) if sb1_k1 is not None else None,
                    m1=float(m1) if m1 is not None else None,
                )
                sb1_metadata_json = json.dumps(sb1_res.to_dict())
                dilution_ratio = sb1_res.dilution_ratio
                m2_dyn_msun = sb1_res.m2_dyn_msun
                branch_diagnostics["sb1"] = {"status": "scored"}
            except (ValueError, RuntimeError, np.linalg.LinAlgError) as exc:
                branch_diagnostics["sb1"] = {"status": "error", "error_type": type(exc).__name__}

        rv_confirmed = isinstance(res, JointOrbitResult) and res.rv_dbic_vs_const >= criteria.rv_confirm_dbic
        m2 = None
        m2_err = None
        if m1 is not None and np.isfinite(res.mass_function) and res.mass_function >= 0.0:
            m2, m2_err = res.companion_mass(float(m1))

        if passed:
            classification = classify_companion(
                m1,
                m2,
                res.mass_function,
                ipd_harmonic=ipd_harmonic,
                is_wd_host=is_wd_host,
                is_hierarchical_triple=isinstance(res, OrbitWithAccelResult),
            )
        elif res.eccentricity >= criteria.max_eccentricity and res.dbic_vs_jerk >= 50.0 and res.tuwe_orbit <= 1.5:
            classification = "high_e_boundary_candidate"
        else:
            classification = None

        loto_max_sigma = None
        loto_max_dp_rel = None
        loto_max_de = None
        if passed and run_loto:
            loto = loto_stability(df_astro, res, df_rv=df_rv if isinstance(res, JointOrbitResult) else None)
            loto_max_sigma = loto["max_sigma"]
            loto_max_dp_rel = loto["max_dp_rel"]
            loto_max_de = loto["max_de"]

        tier = assign_tier(
            res,
            passed=passed,
            loto_max_sigma=loto_max_sigma,
            ipd_harmonic=ipd_harmonic,
            rv_confirmed=rv_confirmed,
        )

        # A second signal can cause the primary to fail single-orbit vetting.
        res_out: dict[str, Any] = dict(res.to_dict())
        res_out["branch_diagnostics"] = branch_diagnostics
        residual_2nd_dbic = None
        try:
            secondary, dbic_2nd = screen_residual_orbit(df_astro, res)
            if not np.isfinite(dbic_2nd) or not np.isfinite(secondary.period):
                raise ValueError("nonfinite residual score or period")
            residual_2nd_dbic = float(dbic_2nd)
            res_out.update(
                residual_status="scored",
                residual_period=float(secondary.period),
                residual_alias_dbic=float(secondary.alias_dbic),
                residual_distance_to_94_5d=float(abs(secondary.period - 94.5)),
                residual_scan_context=check_original_scan_context(df_astro, res),
            )
        except (ValueError, RuntimeError, ArithmeticError, np.linalg.LinAlgError) as exc:
            res_out.update(residual_status="error", residual_error=str(exc))

        if m1 is not None:
            res_out["m1"] = float(m1)
        if m2 is not None:
            res_out["m2"] = float(m2)
            res_out["m2_error"] = float(m2_err) if m2_err is not None else None
        res_out["elapsed_s"] = time.perf_counter() - t0

        return {
            "source_id": sid,
            "mode": mode,
            "passed": int(passed),
            "tier": tier,
            "classification": classification,
            "rv_confirmed": int(rv_confirmed),
            "loto_max_sigma": loto_max_sigma,
            "loto_max_dp_rel": loto_max_dp_rel,
            "loto_max_de": loto_max_de,
            "sb1_metadata_json": sb1_metadata_json,
            "dilution_ratio": dilution_ratio,
            "m2_dyn_msun": m2_dyn_msun,
            "residual_2nd_dbic": residual_2nd_dbic,
            "result_json": json.dumps(res_out),
            "reasons_json": json.dumps(list(reasons)),
            "data_signature": sig,
            "fit_attempts": job["fit_attempts"],
            "failed": False,
        }
    except Exception as exc:
        return {
            "source_id": sid,
            "mode": "error",
            "passed": 0,
            "tier": "REJECTED",
            "classification": None,
            "rv_confirmed": 0,
            "loto_max_sigma": None,
            "loto_max_dp_rel": None,
            "loto_max_de": None,
            "sb1_metadata_json": None,
            "dilution_ratio": None,
            "m2_dyn_msun": None,
            "residual_2nd_dbic": None,
            "result_json": json.dumps(
                {
                    "error": str(exc),
                    "elapsed_s": time.perf_counter() - t0,
                    "residual_status": "excluded",
                    "residual_reason": "fit_failed",
                }
            ),
            "reasons_json": json.dumps(["fit_failed"]),
            "data_signature": sig,
            "fit_attempts": job["fit_attempts"],
            "failed": True,
        }


def _fit_one_job(job: dict[str, Any]) -> dict[str, Any]:
    """Reject changed or misidentified observations before publishing a worker result."""
    checked = dict(job)
    try:
        if not job.get("input_error"):
            for key in ("astro_path", "rv_path"):
                if job.get(key):
                    check_file_identity(job[key], str(job["source_id"]))
            if _data_signature(job) != job["data_signature"]:
                raise ValueError("fit inputs changed before execution")
    except (OSError, ValueError, TypeError, KeyError) as exc:
        checked["input_error"] = type(exc).__name__
    output = _fit_one_job_unchecked(checked)
    if not output["failed"]:
        try:
            if _data_signature(job) != job["data_signature"]:
                raise ValueError("fit inputs changed during execution")
        except (OSError, ValueError, TypeError, KeyError) as exc:
            return _fit_one_job_unchecked({**job, "input_error": type(exc).__name__})
        result = json.loads(output["result_json"])
        result["fit_inputs"] = _fit_inputs(job)
        output["result_json"] = json.dumps(result)
    return output


def _posterior_job(row: dict[str, Any]) -> dict[str, Any]:
    fit = json.loads(row["result_json"])
    return {**row, "m1": fit.get("m1", row["m1"]), "fit_result_sha256": fingerprint(fit)}


def _sample_one_posterior(job: dict[str, Any]) -> tuple[int, str]:
    """Checkpoint each target's posterior, including explicit computation failures."""
    sid = int(job["source_id"])
    try:
        signature = posterior_signature(job)
        check_file_identity(job["astro_path"], str(sid))
        df_astro = load_epoch_astrometry(str(job["astro_path"]))
        df_rv = None
        if job["mode"] == "joint":
            check_file_identity(job["rv_path"], str(sid))
            df_rv = load_epoch_rv(str(job["rv_path"]))
        res_obj = _result_from_dict(str(job["mode"]), json.loads(str(job["result_json"])))
        if isinstance(res_obj, RVOrbitResult):
            raise ValueError("posterior sampling unsupported for rv_only")
        m1 = float(job["m1"]) if job["m1"] is not None else None
        summary = sample_orbit_posterior(df_astro, res_obj, df_rv=df_rv, m1=m1).to_dict()
        if signature != posterior_signature(job):
            raise ValueError("posterior inputs changed during evaluation")
        summary.update(status="COMPLETE", input_signature=signature)
        json.dumps(summary, allow_nan=False)
    except (OSError, ValueError, TypeError, KeyError, RuntimeError, ArithmeticError, np.linalg.LinAlgError) as exc:
        summary = {"status": "ERROR", "error_type": type(exc).__name__, "input_signature": None}
    return sid, json.dumps(summary, allow_nan=False)


class DiscoveryCatalog:
    """SQLite-backed discovery pipeline supporting ingest, harvest, parallel screen, NSS verification, and export."""

    def __init__(self, db_path: str | Path, data_dir: str | Path = DEFAULT_RAW_DIR) -> None:
        self.db_path = Path(db_path)
        self.data_dir = Path(data_dir)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as conn:
            conn.executescript(_SCHEMA)
            conn.execute("BEGIN IMMEDIATE")
            self._migrate_schema(conn)

    @staticmethod
    def _migrate_schema(conn: sqlite3.Connection) -> None:
        t_cols = {str(r["name"]) for r in conn.execute("PRAGMA table_info(targets)").fetchall()}
        for col, ddl in (
            ("priority_score", "REAL NOT NULL DEFAULT 0.0"),
            ("next_retry_after", "TEXT"),
            ("simbad_id", "TEXT"),
            ("simbad_otype", "TEXT"),
            ("simbad_sp_type", "TEXT"),
            ("simbad_known_binary", "INTEGER"),
            ("sb1_period", "REAL"),
            ("sb1_eccentricity", "REAL"),
            ("sb1_t_periastron", "REAL"),
            ("sb1_k1", "REAL"),
            ("sb1_mass_function", "REAL"),
            ("stellar_params_json", "TEXT"),
            ("designation", "TEXT"),
            ("custom_name", "TEXT"),
        ):
            if col not in t_cols:
                conn.execute(f"ALTER TABLE targets ADD COLUMN {col} {ddl}")

        f_cols = {str(r["name"]) for r in conn.execute("PRAGMA table_info(fits)").fetchall()}
        for col, ddl in (
            ("sb1_metadata_json", "TEXT"),
            ("dilution_ratio", "REAL"),
            ("m2_dyn_msun", "REAL"),
            ("residual_2nd_dbic", "REAL"),
            ("posterior_json", "TEXT"),
            ("verification_json", "TEXT"),
            ("previous_fit_json", "TEXT"),
            ("fit_attempts", "INTEGER NOT NULL DEFAULT 1"),
        ):
            if col not in f_cols:
                conn.execute(f"ALTER TABLE fits ADD COLUMN {col} {ddl}")

    def _refresh_priority(self, conn: sqlite3.Connection, source_id: int) -> None:
        row = conn.execute("SELECT * FROM targets WHERE source_id = ?", (source_id,)).fetchone()
        if row is None:
            return
        score = gaia.score_target_priority(
            row,
            has_astro=(row["astro_status"] == "ready"),
            has_rv=(row["rv_status"] == "ready"),
        )
        conn.execute("UPDATE targets SET priority_score = ? WHERE source_id = ?", (score, source_id))

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path, timeout=30.0, isolation_level="DEFERRED")
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    def enqueue(self, niche: str, df: pd.DataFrame) -> int:
        """Upsert targets from a manifest or TAP DataFrame into the catalog."""
        if df.empty or "source_id" not in df.columns:
            return 0
        now = _utc_now()
        count = 0
        with self._connect() as conn:
            for row in df.to_dict(orient="records"):
                sid_val = row.get("source_id")
                if pd.isna(sid_val):
                    continue
                sid = exact_source_id(sid_val)
                meta = {col: _float_or_none(row.get(col)) for col in _META_COLS}
                conn.execute(
                    """
                    INSERT INTO targets (
                        source_id, niche, ra, dec, parallax, phot_g_mean_mag, bp_rp, ruwe,
                        astrometric_excess_noise, ipd_gof_harmonic_amplitude, m1, teff_gspphot,
                        sb1_period, sb1_eccentricity, sb1_t_periastron, sb1_k1, sb1_mass_function,
                        updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(source_id) DO UPDATE SET
                        niche = excluded.niche,
                        ra = COALESCE(excluded.ra, targets.ra),
                        dec = COALESCE(excluded.dec, targets.dec),
                        parallax = COALESCE(excluded.parallax, targets.parallax),
                        phot_g_mean_mag = COALESCE(excluded.phot_g_mean_mag, targets.phot_g_mean_mag),
                        bp_rp = COALESCE(excluded.bp_rp, targets.bp_rp),
                        ruwe = COALESCE(excluded.ruwe, targets.ruwe),
                        astrometric_excess_noise = COALESCE(excluded.astrometric_excess_noise, targets.astrometric_excess_noise),
                        ipd_gof_harmonic_amplitude = COALESCE(excluded.ipd_gof_harmonic_amplitude, targets.ipd_gof_harmonic_amplitude),
                        m1 = COALESCE(excluded.m1, targets.m1),
                        teff_gspphot = COALESCE(excluded.teff_gspphot, targets.teff_gspphot),
                        sb1_period = COALESCE(excluded.sb1_period, targets.sb1_period),
                        sb1_eccentricity = COALESCE(excluded.sb1_eccentricity, targets.sb1_eccentricity),
                        sb1_t_periastron = COALESCE(excluded.sb1_t_periastron, targets.sb1_t_periastron),
                        sb1_k1 = COALESCE(excluded.sb1_k1, targets.sb1_k1),
                        sb1_mass_function = COALESCE(excluded.sb1_mass_function, targets.sb1_mass_function),
                        updated_at = excluded.updated_at
                    """,
                    (
                        sid,
                        niche,
                        *(meta[c] for c in _META_COLS),
                        now,
                    ),
                )
                self._refresh_priority(conn, sid)
                count += 1
        return count

    def ingest_directory(self, niche: str, directory: str | Path) -> int:
        """Ingest manifest.csv and any downloaded epoch astrometry/RV CSVs from a directory."""
        root = Path(directory)
        if not root.is_dir():
            raise FileNotFoundError(f"directory not found: {root}")

        manifest_path = root / "manifest.csv"
        if manifest_path.exists():
            self.enqueue(niche, pd.read_csv(manifest_path, dtype={"source_id": "string"}))

        astro_by_sid: dict[int, Path] = {}
        for p in sorted(root.glob("*.epoch_astrometry.csv")):
            stem = p.name.split(".")[0]
            if stem.isdigit():
                astro_by_sid[exact_source_id(stem)] = p

        rv_by_sid: dict[int, Path] = {}
        for p in sorted(root.glob("*.epoch_rv.csv")):
            stem = p.name.split(".")[0]
            if stem.isdigit():
                rv_by_sid[exact_source_id(stem)] = p

        all_sids = sorted(set(astro_by_sid) | set(rv_by_sid))
        now = _utc_now()
        with self._connect() as conn:
            for sid in all_sids:
                a_path = str(astro_by_sid[sid].resolve()) if sid in astro_by_sid else None
                r_path = str(rv_by_sid[sid].resolve()) if sid in rv_by_sid else None
                a_status = "ready" if a_path else "pending"
                r_status = "ready" if r_path else "pending"
                conn.execute(
                    """
                    INSERT INTO targets (source_id, niche, astro_path, rv_path, astro_status, rv_status, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(source_id) DO UPDATE SET
                        niche = excluded.niche,
                        astro_path = COALESCE(excluded.astro_path, targets.astro_path),
                        rv_path = COALESCE(excluded.rv_path, targets.rv_path),
                        astro_status = CASE WHEN excluded.astro_path IS NOT NULL THEN 'ready' ELSE targets.astro_status END,
                        rv_status = CASE WHEN excluded.rv_path IS NOT NULL THEN 'ready' ELSE targets.rv_status END,
                        updated_at = excluded.updated_at
                    """,
                    (sid, niche, a_path, r_path, a_status, r_status, now),
                )
                self._refresh_priority(conn, sid)

            # Return total targets now registered for this niche.
            row = conn.execute("SELECT COUNT(*) AS n FROM targets WHERE niche = ?", (niche,)).fetchone()
            return int(row["n"])

    def harvest(
        self,
        *,
        niche: str | None = None,
        limit: int | None = None,
        use_rv: bool = True,
        chunk_size: int = 1,
        pause: float = 1.0,
        datalink_urls: list[str] | tuple[str, ...] | None = None,
        max_consecutive_errors: int = 3,
        budget_seconds: float | None = None,
    ) -> dict[str, int | bool]:
        """Priority-ordered, backoff-aware harvest with permanent-error marking, time budget, and circuit breaker."""
        del chunk_size
        t_start = time.monotonic()
        now = _utc_now()
        where = "WHERE (next_retry_after IS NULL OR next_retry_after <= ?)"
        params: list[object] = [now]
        if niche is not None:
            where += " AND niche = ?"
            params.append(niche)
        if use_rv:
            where += " AND (astro_status = 'pending' OR (astro_status = 'ready' AND rv_status = 'pending'))"
        else:
            where += " AND astro_status = 'pending'"

        order = "priority_score DESC, fetch_attempts ASC, source_id ASC"
        if use_rv and (limit is not None or budget_seconds is not None):
            # RV retries can exhaust the budget before any new target gets astrometry.
            order = f"""
                (astro_status = 'pending' AND rv_status = 'pending' AND fetch_attempts = 0
                 AND ROW_NUMBER() OVER (
                     PARTITION BY astro_status, rv_status, fetch_attempts ORDER BY {order}
                 ) = 1) DESC,
                {order}
            """
        limit_sql = f" LIMIT {int(limit)}" if limit is not None else ""
        with self._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT source_id, niche, astro_status, rv_status, fetch_attempts
                FROM targets
                {where}
                ORDER BY {order}{limit_sql}
                """,
                params,
            ).fetchall()

        astro_fetched = 0
        rv_fetched = 0
        transient_errors = 0
        permanent_errors = 0
        consecutive_errors = 0
        circuit_broken = False

        for idx, r in enumerate(rows):
            if budget_seconds is not None and (time.monotonic() - t_start) >= budget_seconds:
                break
            if idx > 0 and pause > 0.0:
                time.sleep(pause)
            sid = int(r["source_id"])
            n_key = str(r["niche"])
            dest = self.data_dir / n_key
            dest.mkdir(parents=True, exist_ok=True)
            attempts = int(r["fetch_attempts"])

            need_astro = str(r["astro_status"]) == "pending"
            need_rv = use_rv and str(r["rv_status"]) == "pending"

            if need_astro:
                try:
                    path = gaia.fetch_epoch_astrometry(sid, dest_dir=dest, datalink_urls=datalink_urls)
                    astro_fetched += 1
                    consecutive_errors = 0
                    with self._connect() as conn:
                        conn.execute(
                            "UPDATE targets SET astro_path=?, astro_status='ready', fetch_attempts=fetch_attempts+1, last_error=NULL, next_retry_after=NULL, updated_at=? WHERE source_id=?",
                            (str(path.resolve()), _utc_now(), sid),
                        )
                        self._refresh_priority(conn, sid)
                except GaiaServiceError as exc:
                    attempts += 1
                    if exc.transient:
                        transient_errors += 1
                        consecutive_errors += 1
                        backoff_s = min(300.0 * (2.0 ** (attempts - 1)), 3600.0)
                        with self._connect() as conn:
                            conn.execute(
                                "UPDATE targets SET fetch_attempts=?, last_error=?, next_retry_after=?, updated_at=? WHERE source_id=?",
                                (attempts, str(exc), _utc_after(backoff_s), _utc_now(), sid),
                            )
                        if consecutive_errors >= max_consecutive_errors:
                            circuit_broken = True
                            break
                    else:
                        permanent_errors += 1
                        with self._connect() as conn:
                            conn.execute(
                                "UPDATE targets SET astro_status='unavailable', fetch_attempts=?, last_error=?, next_retry_after=NULL, updated_at=? WHERE source_id=?",
                                (attempts, str(exc), _utc_now(), sid),
                            )
                    continue

            if need_rv:
                try:
                    rv_path = gaia.fetch_epoch_rv(sid, dest_dir=dest, datalink_urls=datalink_urls)
                    rv_fetched += 1
                    consecutive_errors = 0
                    with self._connect() as conn:
                        conn.execute(
                            "UPDATE targets SET rv_path=?, rv_status='ready', last_error=NULL, next_retry_after=NULL, updated_at=? WHERE source_id=?",
                            (str(rv_path.resolve()), _utc_now(), sid),
                        )
                        self._refresh_priority(conn, sid)
                except GaiaServiceError as exc:
                    attempts += 1
                    if exc.transient:
                        transient_errors += 1
                        consecutive_errors += 1
                        backoff_s = min(300.0 * (2.0 ** (attempts - 1)), 3600.0)
                        with self._connect() as conn:
                            conn.execute(
                                "UPDATE targets SET fetch_attempts=?, last_error=?, next_retry_after=?, updated_at=? WHERE source_id=?",
                                (attempts, str(exc), _utc_after(backoff_s), _utc_now(), sid),
                            )
                        if consecutive_errors >= max_consecutive_errors:
                            circuit_broken = True
                            break
                    else:
                        permanent_errors += 1
                        with self._connect() as conn:
                            conn.execute(
                                "UPDATE targets SET rv_status='unavailable', fetch_attempts=?, last_error=?, next_retry_after=NULL, updated_at=? WHERE source_id=?",
                                (attempts, str(exc), _utc_now(), sid),
                            )

        return {
            "astro_fetched": astro_fetched,
            "rv_fetched": rv_fetched,
            "transient_errors": transient_errors,
            "permanent_errors": permanent_errors,
            "circuit_broken": circuit_broken,
        }

    def screen(
        self,
        *,
        niche: str | None = None,
        workers: int = 4,
        use_rv: bool = True,
        check_triples: bool = True,
        run_loto: bool = True,
        criteria: VettingCriteria | None = None,
    ) -> dict[str, int]:
        """Fit and vet all ready targets (astro, joint, SB1-seeded, or RV-only) whose data_signature changed."""
        crit = criteria or VettingCriteria()
        where = (
            "WHERE (t.astro_path IS NOT NULL OR t.rv_path IS NOT NULL)" if use_rv else "WHERE t.astro_path IS NOT NULL"
        )
        params: list[object] = []
        if niche is not None:
            where += " AND t.niche = ?"
            params.append(niche)

        jobs: list[dict[str, object]] = []
        skipped = 0
        now = _utc_now()

        with self._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT t.source_id, t.astro_path, t.rv_path, t.m1, t.phot_g_mean_mag, t.parallax, t.bp_rp,
                       t.ipd_gof_harmonic_amplitude,
                       t.sb1_period, t.sb1_eccentricity, t.sb1_t_periastron, t.sb1_k1,
                       f.data_signature AS prev_sig, f.mode AS prev_mode, f.fit_attempts, f.result_json AS previous_result
                FROM targets t
                LEFT JOIN fits f ON f.source_id = t.source_id
                {where}
                ORDER BY t.source_id ASC
                """,
                params,
            ).fetchall()

            for r in rows:
                astro_path = str(r["astro_path"]) if r["astro_path"] else None
                has_astro = astro_path is not None and Path(astro_path).exists()
                rv_path = str(r["rv_path"]) if r["rv_path"] else None
                if rv_path is None and has_astro and astro_path is not None:
                    sibling = Path(astro_path).parent / f"{int(r['source_id'])}.epoch_rv.csv"
                    if sibling.exists():
                        rv_path = str(sibling.resolve())
                        conn.execute(
                            "UPDATE targets SET rv_path=?, rv_status='ready', updated_at=? WHERE source_id=?",
                            (rv_path, now, int(r["source_id"])),
                        )
                has_rv = rv_path is not None and Path(rv_path).exists()
                if not has_astro and not (use_rv and has_rv):
                    continue

                job: dict[str, Any] = {
                    "source_id": int(r["source_id"]),
                    "astro_path": astro_path if has_astro else None,
                    "rv_path": rv_path if use_rv and has_rv else None,
                    "use_rv": use_rv,
                    "check_triples": check_triples,
                    "run_loto": run_loto,
                    "m1": r["m1"],
                    "phot_g_mean_mag": r["phot_g_mean_mag"],
                    "parallax": r["parallax"],
                    "bp_rp": r["bp_rp"],
                    "ipd_harmonic": r["ipd_gof_harmonic_amplitude"],
                    "sb1_period": r["sb1_period"],
                    "sb1_eccentricity": r["sb1_eccentricity"],
                    "sb1_t_periastron": r["sb1_t_periastron"],
                    "sb1_k1": r["sb1_k1"],
                    "criteria": crit,
                }
                try:
                    sig = _data_signature(job)
                except OSError as exc:
                    # A read failure belongs to this target, never the whole batch.
                    job["input_error"] = type(exc).__name__
                    sig = f"unreadable:{type(exc).__name__}"
                unchanged = r["prev_sig"] == sig
                attempts = int(r["fit_attempts"]) if unchanged else 0
                if unchanged and (r["prev_mode"] != "error" or attempts >= _MAX_FIT_ATTEMPTS):
                    skipped += 1
                    continue
                jobs.append(
                    {
                        **job,
                        "data_signature": sig,
                        "fit_attempts": attempts + 1,
                        "previous_result": r["previous_result"],
                    }
                )

        failed = 0
        superseded = 0
        by_id = {j["source_id"]: j for j in jobs}
        for o in _screen_jobs(jobs, workers):
            with self._connect() as conn:
                conn.execute("BEGIN IMMEDIATE")
                job = by_id[o["source_id"]]
                old = conn.execute("SELECT result_json FROM fits WHERE source_id=?", (o["source_id"],)).fetchone()
                target = conn.execute("SELECT * FROM targets WHERE source_id=?", (o["source_id"],)).fetchone()
                changed = target is None or (old[0] if old else None) != job["previous_result"]
                if target is not None:
                    for key in (
                        "m1",
                        "phot_g_mean_mag",
                        "parallax",
                        "bp_rp",
                        "sb1_period",
                        "sb1_eccentricity",
                        "sb1_t_periastron",
                        "sb1_k1",
                        "ipd_harmonic",
                    ):
                        column = "ipd_gof_harmonic_amplitude" if key == "ipd_harmonic" else key
                        changed |= job[key] != target[column]
                    changed |= job["astro_path"] != (
                        target["astro_path"] if target["astro_path"] and Path(target["astro_path"]).exists() else None
                    )
                    if job["use_rv"]:
                        changed |= job["rv_path"] != (
                            target["rv_path"] if target["rv_path"] and Path(target["rv_path"]).exists() else None
                        )
                if changed:
                    superseded += 1
                    conn.commit()
                    continue
                previous_fit = None
                if o["failed"]:
                    failed += 1
                    # Preserve prior evidence without serving it as a result of the new inputs.
                    old = conn.execute("SELECT * FROM fits WHERE source_id = ?", (o["source_id"],)).fetchone()
                    if old is not None:
                        previous_fit = old["previous_fit_json"] if old["mode"] == "error" else json.dumps(dict(old))
                conn.execute(
                    """
                    INSERT INTO fits (
                        source_id, mode, passed, tier, classification, rv_confirmed,
                        loto_max_sigma, loto_max_dp_rel, loto_max_de,
                        sb1_metadata_json, dilution_ratio, m2_dyn_msun, residual_2nd_dbic,
                        result_json, reasons_json, data_signature, fitted_at, previous_fit_json, fit_attempts
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(source_id) DO UPDATE SET
                        mode = excluded.mode,
                        passed = excluded.passed,
                        tier = excluded.tier,
                        classification = excluded.classification,
                        rv_confirmed = excluded.rv_confirmed,
                        loto_max_sigma = excluded.loto_max_sigma,
                        loto_max_dp_rel = excluded.loto_max_dp_rel,
                        loto_max_de = excluded.loto_max_de,
                        sb1_metadata_json = excluded.sb1_metadata_json,
                        dilution_ratio = excluded.dilution_ratio,
                        m2_dyn_msun = excluded.m2_dyn_msun,
                        residual_2nd_dbic = excluded.residual_2nd_dbic,
                        result_json = excluded.result_json,
                        reasons_json = excluded.reasons_json,
                        data_signature = excluded.data_signature,
                        posterior_json = NULL,
                        verification_json = NULL,
                        previous_fit_json = excluded.previous_fit_json,
                        fit_attempts = excluded.fit_attempts,
                        fitted_at = excluded.fitted_at
                    """,
                    (
                        o["source_id"],
                        o["mode"],
                        o["passed"],
                        o["tier"],
                        o["classification"],
                        o["rv_confirmed"],
                        o["loto_max_sigma"],
                        o["loto_max_dp_rel"],
                        o["loto_max_de"],
                        o["sb1_metadata_json"],
                        o["dilution_ratio"],
                        o["m2_dyn_msun"],
                        o["residual_2nd_dbic"],
                        o["result_json"],
                        o["reasons_json"],
                        o["data_signature"],
                        _utc_now(),
                        previous_fit,
                        o["fit_attempts"],
                    ),
                )
                conn.execute("DELETE FROM eclipse_results WHERE source_id = ?", (o["source_id"],))
                conn.commit()
        with self._connect() as conn:
            passed_row = conn.execute(
                f"SELECT COUNT(*) AS n FROM fits f JOIN targets t ON t.source_id=f.source_id {where} AND f.passed=1",
                params,
            ).fetchone()

        return {
            "fitted": len(jobs) - superseded,
            "skipped": skipped,
            "passed": int(passed_row["n"]),
            "failed": failed,
            "superseded": superseded,
        }

    def verify_unmodeled(self, source_ids: list[int] | None = None, *, timeout: float = 30.0) -> dict[int, bool]:
        """Batch-verify via ESA TAP that passed discoveries are absent from Gaia DR4 NSS/BH tables."""
        with self._connect() as conn:
            if source_ids is None:
                rows = conn.execute(
                    """
                    SELECT t.source_id FROM targets t
                    JOIN fits f ON f.source_id = t.source_id
                    WHERE f.passed = 1 AND t.nss_verified IS NULL
                    ORDER BY t.source_id ASC
                    """
                ).fetchall()
                sids = [int(r["source_id"]) for r in rows]
            else:
                sids = [int(s) for s in source_ids]

        if not sids:
            return {}

        status_map = gaia.verify_unmodeled_batch(sids, timeout=timeout)
        verified: dict[int, bool] = {}
        now = _utc_now()
        with self._connect() as conn:
            for sid in sids:
                flags = status_map.get(sid, {})
                if type(flags.get("unmodeled")) is not bool:
                    conn.execute("UPDATE targets SET nss_verified=NULL,updated_at=? WHERE source_id=?", (now, sid))
                    continue
                is_unmodeled = flags["unmodeled"]
                verified[sid] = is_unmodeled
                conn.execute(
                    "UPDATE targets SET nss_verified=?, updated_at=? WHERE source_id=?",
                    (1 if is_unmodeled else 0, now, sid),
                )
        return verified

    def crossmatch_simbad(
        self,
        source_ids: list[int] | None = None,
        *,
        radius_arcsec: float = 3.0,
        timeout: float = 30.0,
    ) -> dict[int, dict[str, object]]:
        """Cross-match passed discoveries (or explicit source_ids) against SIMBAD TAP."""
        with self._connect() as conn:
            if source_ids is None:
                rows = conn.execute(
                    """
                    SELECT t.source_id, t.ra, t.dec FROM targets t
                    JOIN fits f ON f.source_id = t.source_id
                    WHERE f.passed = 1
                    ORDER BY t.source_id ASC
                    """
                ).fetchall()
            else:
                placeholders = ",".join("?" for _ in source_ids)
                rows = conn.execute(
                    f"SELECT source_id, ra, dec FROM targets WHERE source_id IN ({placeholders}) ORDER BY source_id ASC",
                    [int(s) for s in source_ids],
                ).fetchall()

        if not rows:
            return {}

        targets = [{"source_id": int(r["source_id"]), "ra": r["ra"], "dec": r["dec"]} for r in rows]
        matched = gaia.crossmatch_simbad_batch(targets, radius_arcsec=radius_arcsec, timeout=timeout)
        now = _utc_now()
        with self._connect() as conn:
            for t in targets:
                sid = int(t["source_id"])
                info = matched.get(sid) or {}
                main_id = info.get("main_id")
                otype = info.get("otype")
                sp_type = info.get("sp_type")
                known_bin = 1 if info.get("known_binary") else 0
                conn.execute(
                    """
                    UPDATE targets
                    SET simbad_id=?, simbad_otype=?, simbad_sp_type=?, simbad_known_binary=?, updated_at=?
                    WHERE source_id=?
                    """,
                    (
                        str(main_id) if main_id else "",
                        str(otype) if otype else None,
                        str(sp_type) if sp_type else None,
                        known_bin,
                        now,
                        sid,
                    ),
                )
        return matched

    def attach_stellar_params(self, source: str | Path | dict[Any, dict[str, Any]]) -> int:
        """Attach host stellar parameters (from fetch_stellar_parameters or cached JSON) to targets."""
        if isinstance(source, (str, Path)):
            raw = json.loads(Path(source).read_text(encoding="utf-8"))
            mapping = raw.get("sources", raw) if isinstance(raw, dict) else {}
        else:
            mapping = source
        now = _utc_now()
        updated = 0
        with self._connect() as conn:
            for sid_key, params in mapping.items():
                if not isinstance(params, dict):
                    continue
                sid = int(sid_key)
                m1_est, m1_err_est, m1_src = estimate_host_mass(
                    phot_g_mean_mag=_float_or_none(params.get("phot_g_mean_mag")),
                    parallax=_float_or_none(params.get("parallax")),
                    bp_rp=_float_or_none(params.get("bp_rp")),
                    mass_flame=_first_float(params.get("mass_flame"), params.get("m1")),
                    mass_gspphot=_float_or_none(params.get("mass_gspphot")),
                    mh_gspphot=_float_or_none(params.get("mh_gspphot")),
                    logg_gspphot=_float_or_none(params.get("logg_gspphot")),
                )
                m1 = (
                    m1_est
                    if m1_est is not None
                    else _first_float(params.get("m1"), params.get("mass_flame"), params.get("mass_gspphot"))
                )
                if m1_est is not None:
                    params = dict(params)
                    params["m1"] = m1_est
                    if m1_err_est is not None and params.get("m1_err") is None:
                        params["m1_err"] = m1_err_est
                    params["m1_source"] = m1_src
                teff = _float_or_none(params.get("teff_gspphot"))
                cur = conn.execute(
                    """
                    UPDATE targets
                    SET stellar_params_json = ?,
                        m1 = COALESCE(?, m1),
                        teff_gspphot = COALESCE(?, teff_gspphot),
                        updated_at = ?
                    WHERE source_id = ?
                    """,
                    (json.dumps(sanitize_json(params), allow_nan=False), m1, teff, now, sid),
                )
                if cur.rowcount > 0:
                    updated += 1
        return updated

    def sample_posteriors(self, *, workers: int = 4, force: bool = False) -> dict[str, int]:
        """Compute and persist asymmetric posteriors + correlation matrices for passed discoveries."""
        if type(workers) is not int or workers < 1:
            raise ValueError("workers must be a positive integer")
        select = """SELECT t.source_id,t.astro_path,t.rv_path,t.m1,f.mode,f.result_json,f.posterior_json
                    FROM targets t JOIN fits f ON f.source_id=t.source_id
                    WHERE f.passed=1 AND f.mode NOT IN ('rv_only','error')"""
        with self._connect() as conn:
            rows = conn.execute(select + " ORDER BY t.source_id").fetchall()
        jobs = []
        cached = 0
        for r in rows:
            job = _posterior_job(dict(r))
            old = json.loads(r["posterior_json"]) if r["posterior_json"] else {}
            try:
                current = old.get("status") == "COMPLETE" and old.get("input_signature") == posterior_signature(job)
            except (OSError, ValueError, KeyError, TypeError):
                current = False
            if not force and current:
                cached += 1
            else:
                jobs.append(job)
        by_id = {j["source_id"]: j for j in jobs}
        counts = {"sampled": 0, "cached": cached, "failed": 0, "superseded": 0}

        def persist(output: tuple[int, str]) -> None:
            sid, payload = output
            with self._connect() as conn:
                conn.execute("BEGIN IMMEDIATE")
                current_row = conn.execute(select + " AND t.source_id=?", (sid,)).fetchone()
                if current_row is None or any(
                    current_row[k] != by_id[sid][k]
                    for k in ("result_json", "mode", "astro_path", "rv_path", "posterior_json")
                ):
                    counts["superseded"] += 1
                    return
                summary = json.loads(payload)
                if summary["status"] == "COMPLETE":
                    try:
                        if summary["input_signature"] != posterior_signature(_posterior_job(dict(current_row))):
                            counts["superseded"] += 1
                            return
                    except (OSError, ValueError, KeyError, TypeError):
                        counts["superseded"] += 1
                        return
                conn.execute(
                    "UPDATE fits SET posterior_json=?, verification_json=NULL WHERE source_id=?", (payload, sid)
                )
                counts["sampled"] += 1
                counts["failed"] += summary["status"] == "ERROR"

        if workers == 1 or len(jobs) < 2:
            for job in jobs:
                persist(_sample_one_posterior(job))
        else:
            with ProcessPoolExecutor(max_workers=min(workers, len(jobs))) as pool:
                for future in as_completed([pool.submit(_sample_one_posterior, job) for job in jobs]):
                    persist(future.result())
        return counts

    def verify_all(
        self,
        *,
        catalogs_path: str | Path | None = None,
        multiwavelength_path: str | Path | None = None,
        live: bool = False,
    ) -> dict[str, Any]:
        """Run verification on all passed discoveries and persist verification_json."""
        external = external_files({"catalogs": catalogs_path, "multiwavelength": multiwavelength_path})
        neighbor_map: dict[str, dict[str, Any]] = {}
        nss_map: dict[str, dict[str, Any]] = {}
        mw_map: dict[str, dict[str, Any]] = {}

        if catalogs_path is not None and Path(catalogs_path).exists():
            raw_cat = json.loads(Path(catalogs_path).read_text(encoding="utf-8"))
            if isinstance(raw_cat, dict):
                sources_block = raw_cat.get("sources")
                if isinstance(sources_block, dict):
                    for sid_k, entry in sources_block.items():
                        if isinstance(entry, dict):
                            if isinstance(entry.get("neighbors"), dict):
                                neighbor_map[str(sid_k)] = entry["neighbors"]
                            elif "blend_risk" in entry:
                                neighbor_map[str(sid_k)] = entry
                            if isinstance(entry.get("nss"), dict):
                                nss_map[str(sid_k)] = entry["nss"]
                            elif isinstance(entry.get("nss_status"), dict):
                                nss_map[str(sid_k)] = entry["nss_status"]
                if isinstance(raw_cat.get("neighbors"), dict):
                    for sid_k, entry in raw_cat["neighbors"].items():
                        if isinstance(entry, dict):
                            neighbor_map[str(sid_k)] = entry
                if isinstance(raw_cat.get("nss"), dict):
                    for sid_k, entry in raw_cat["nss"].items():
                        if isinstance(entry, dict):
                            nss_map[str(sid_k)] = entry
                elif isinstance(raw_cat.get("nss_status"), dict):
                    for sid_k, entry in raw_cat["nss_status"].items():
                        if isinstance(entry, dict):
                            nss_map[str(sid_k)] = entry

        if multiwavelength_path is not None and Path(multiwavelength_path).exists():
            raw_mw = json.loads(Path(multiwavelength_path).read_text(encoding="utf-8"))
            if isinstance(raw_mw, dict):
                mw_sources = raw_mw.get("sources", raw_mw)
                if isinstance(mw_sources, dict):
                    for sid_k, entry in mw_sources.items():
                        if isinstance(entry, dict):
                            mw_map[str(sid_k)] = entry

        rows = self.query_results(passed_only=True)
        if live and rows:
            from starnoodle.sources.multiwavelength import fetch_multiwavelength_batch
            from starnoodle.sources.verify_catalogs import fetch_full_nss_status, fetch_nearby_neighbors

            targets = []
            for row in rows:
                meta = row["metadata"]
                stellar = row.get("stellar_params") or {}
                target = {"source_id": int(row["source_id"])}
                for field in ("ra", "dec", "phot_g_mean_mag"):
                    target[field] = stellar[field] if stellar.get(field) is not None else meta.get(field)
                if target["ra"] is not None and target["dec"] is not None:
                    targets.append(target)

            missing_nb = [t for t in targets if str(t["source_id"]) not in neighbor_map]
            _fill_catalog(
                neighbor_map, [t["source_id"] for t in missing_nb], lambda: fetch_nearby_neighbors(missing_nb)
            )
            missing_nss = [int(r["source_id"]) for r in rows if str(r["source_id"]) not in nss_map]
            _fill_catalog(
                nss_map,
                missing_nss,
                lambda: fetch_full_nss_status(missing_nss),
                coverage_status="INCOMPLETE",
                publication_status="UNKNOWN",
            )
            missing_mw = [t for t in targets if str(t["source_id"]) not in mw_map]
            _fill_catalog(mw_map, [t["source_id"] for t in missing_mw], lambda: fetch_multiwavelength_batch(missing_mw))

        counts = {"PASS": 0, "WARN": 0, "FAIL": 0}
        per_source: dict[str, dict[str, object]] = {}
        fit_jsons: dict[int, str | None] = {}
        if rows:
            with self._connect() as conn:
                placeholders = ",".join("?" for _ in rows)
                fit_rows = conn.execute(
                    f"SELECT source_id, result_json FROM fits WHERE source_id IN ({placeholders})",
                    [int(r["source_id"]) for r in rows],
                ).fetchall()
                fit_jsons = {int(fr["source_id"]): fr["result_json"] for fr in fit_rows}

        for r in rows:
            sid = int(r["source_id"])
            try:
                before = verification_snapshot(r)
                astro_path = r.get("astro_path")
                if not astro_path or not Path(str(astro_path)).exists():
                    raise ValueError("missing verification input")
                raw_result_json = fit_jsons.get(sid)
                if not raw_result_json:
                    raise ValueError("missing verification input")
                res_obj = _result_from_dict(str(r["mode"]), json.loads(raw_result_json))
                if isinstance(res_obj, RVOrbitResult):
                    raise ValueError("astrometric verification unsupported for rv_only")
                df_astro = gaia.load_epoch_astrometry(str(astro_path))
                df_rv = None
                rv_path = r.get("rv_path")
                if isinstance(res_obj, JointOrbitResult) and rv_path and Path(str(rv_path)).exists():
                    df_rv = gaia.load_epoch_rv(str(rv_path))
                meta = r.get("metadata") or {}
                post = r.get("posterior") or {}
                sb1_meta = r.get("sb1_metadata") or {}
                sp = r.get("stellar_params") or {}
                rep = verify_discovery(
                    df_astro,
                    res_obj,
                    df_rv=df_rv,
                    ipd_harmonic=_float_or_none(meta.get("ipd_gof_harmonic_amplitude")),
                    rv_confirmed=bool(r.get("rv_confirmed")),
                    sb1_period=_first_float(meta.get("sb1_period"), sb1_meta.get("period")),
                    m1=_first_float(r.get("m1"), meta.get("m1")),
                    m2_dyn=_float_or_none(r.get("m2_dyn_msun")),
                    dilution_ratio=_float_or_none(r.get("dilution_ratio")),
                    loto_max_sigma=_float_or_none(r.get("loto_max_sigma")),
                    alias_dbic=_float_or_none(r.get("alias_dbic")),
                    ess=_float_or_none(post.get("ess")),
                    neighbor_data=neighbor_map.get(str(sid)),
                    nss_data=nss_map.get(str(sid)),
                    multiwavelength_data=mw_map.get(str(sid)),
                    bp_rp=_first_float(sp.get("bp_rp"), meta.get("bp_rp")),
                    logg=_float_or_none(sp.get("logg_gspphot")),
                    e_sb1=_first_float(meta.get("sb1_eccentricity"), sb1_meta.get("eccentricity")),
                    phot_g_mean_mag=_first_float(sp.get("phot_g_mean_mag"), meta.get("phot_g_mean_mag")),
                    parallax_gaia=_first_float(sp.get("parallax"), meta.get("parallax")),
                    parallax_error_gaia=_float_or_none(sp.get("parallax_error")),
                    ag_gspphot=_float_or_none(sp.get("ag_gspphot")),
                    ebpminrp_gspphot=_float_or_none(sp.get("ebpminrp_gspphot")),
                    posterior=post if isinstance(post, dict) and post else None,
                    include_multiwavelength=True,
                    include_extended_pillars=True,
                    base_classification=str(r.get("classification")) if r.get("classification") else None,
                )
                report = bind_verification(r, rep.to_dict(), before, external)
            except (
                OSError,
                ValueError,
                KeyError,
                TypeError,
                ArithmeticError,
                RuntimeError,
                np.linalg.LinAlgError,
            ) as exc:
                report = {
                    "overall_status": "ERROR",
                    "coverage_status": "INCOMPLETE",
                    "n_pass": 0,
                    "n_warn": 0,
                    "n_fail": 0,
                    "n_tested": 0,
                    "n_not_applicable": 0,
                    "n_unavailable": 0,
                    "n_error": 1,
                    "checks": [],
                    "error_type": type(exc).__name__,
                }
            with self._connect() as conn:
                conn.execute("BEGIN IMMEDIATE")
                cur_row = conn.execute(
                    """
                    SELECT t.*, f.classification, f.posterior_json, f.result_json
                    FROM targets t
                    JOIN fits f ON f.source_id = t.source_id
                    WHERE t.source_id = ?
                    """,
                    (sid,),
                ).fetchone()
                try:
                    if cur_row is None:
                        stale = True
                    else:
                        cur_res_data = json.loads(cur_row["result_json"]) if cur_row["result_json"] else {}
                        cur_posterior = json.loads(cur_row["posterior_json"]) if cur_row["posterior_json"] else None
                        cur_metadata = {c: cur_row[c] for c in _META_COLS if cur_row[c] is not None}
                        stale = (
                            fingerprint(cur_res_data) != r.get("fit_result_sha256")
                            or cur_row["classification"] != r.get("classification")
                            or cur_posterior != r.get("posterior")
                            or cur_metadata != r.get("metadata")
                        )
                except (KeyError, TypeError, ValueError):
                    stale = True
                if stale:
                    counts["SUPERSEDED"] = counts.get("SUPERSEDED", 0) + 1
                    conn.commit()
                    continue
                status = report["overall_status"]
                counts[status] = counts.get(status, 0) + 1
                per_source[str(sid)] = {
                    key: value
                    for key, value in report.items()
                    if key.startswith("n_") or key in {"overall_status", "coverage_status", "companion_class"}
                }
                companion_class = report.get("companion_class")
                if companion_class and companion_class != r.get("classification"):
                    conn.execute(
                        "UPDATE fits SET verification_json = ?, classification = ? WHERE source_id = ?",
                        (json.dumps(report), companion_class, sid),
                    )
                else:
                    conn.execute(
                        "UPDATE fits SET verification_json = ? WHERE source_id = ?",
                        (json.dumps(report), sid),
                    )
                conn.commit()
        return {"verified": len(per_source), "counts": counts, "sources": per_source}

    def assign_designations(self, prefix: str = "BH") -> dict[int, str]:
        """Assign stable sequential survey designations (e.g. BH-001) to undesignated vetted discoveries."""
        clean_prefix = prefix.strip().upper()
        if not clean_prefix or not re.fullmatch(r"[A-Z0-9]+", clean_prefix):
            raise ValueError(f"Invalid designation prefix: {prefix!r}")
        pat = re.compile(rf"^{re.escape(clean_prefix)}-(\d+)$")

        passed = self.query_results(passed_only=True)
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            existing_rows = conn.execute(
                "SELECT source_id, designation FROM targets WHERE designation IS NOT NULL AND designation != ''"
            ).fetchall()
            max_num = 0
            assigned: dict[int, str] = {}
            for er in existing_rows:
                des = str(er["designation"])
                assigned[int(er["source_id"])] = des
                m = pat.match(des)
                if m:
                    max_num = max(max_num, int(m.group(1)))

            v_order = {"PASS": 0, "WARN": 1, "FAIL": 2}
            undesignated = [r for r in passed if int(r["source_id"]) not in assigned]
            undesignated.sort(
                key=lambda r: (
                    _TIER_ORDER.get(str(r.get("tier") or ""), 9),
                    v_order.get(str((r.get("verification") or {}).get("overall_status") or ""), 3),
                    -float(r["dbic_vs_jerk"] if r.get("dbic_vs_jerk") is not None else (r.get("dbic") or -1e9)),
                    int(r["source_id"]),
                )
            )
            now = _utc_now()
            for r in undesignated:
                max_num += 1
                code = f"{clean_prefix}-{max_num:03d}"
                sid = int(r["source_id"])
                conn.execute(
                    "UPDATE targets SET designation = ?, updated_at = ? WHERE source_id = ? AND (designation IS NULL OR designation = '')",
                    (code, now, sid),
                )
                assigned[sid] = code

        passed_ids = {int(r["source_id"]) for r in passed}
        return {sid: code for sid, code in assigned.items() if sid in passed_ids}

    def set_custom_name(
        self,
        source_id: int,
        custom_name: str | None = None,
        *,
        designation: str | None = None,
        preserve_name: bool = False,
    ) -> dict[str, object]:
        """Set or clear a validated custom name (and optional designation) for a target in SQLite."""
        sid = int(source_id)

        def _validate_text(val: str | None, *, max_len: int, field_name: str) -> str | None:
            if val is None:
                return None
            if not isinstance(val, str):
                raise ValueError(f"{field_name} must be a string or None")
            cleaned = val.strip()
            if any(ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
                raise ValueError(f"{field_name} must not contain control characters")
            if not cleaned:
                return None
            if len(cleaned) > max_len:
                raise ValueError(f"{field_name} exceeds {max_len} characters")
            return cleaned

        clean_name = None if preserve_name else _validate_text(custom_name, max_len=64, field_name="custom_name")
        clean_des = (
            _validate_text(designation, max_len=32, field_name="designation") if designation is not None else None
        )
        now = _utc_now()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT source_id, designation, custom_name FROM targets WHERE source_id = ?",
                (sid,),
            ).fetchone()
            if row is None:
                raise KeyError(f"Unknown source_id: {sid}")
            if preserve_name:
                if designation is not None:
                    conn.execute(
                        "UPDATE targets SET designation = ?, updated_at = ? WHERE source_id = ?",
                        (clean_des, now, sid),
                    )
            elif designation is not None:
                conn.execute(
                    "UPDATE targets SET custom_name = ?, designation = ?, updated_at = ? WHERE source_id = ?",
                    (clean_name, clean_des, now, sid),
                )
            else:
                conn.execute(
                    "UPDATE targets SET custom_name = ?, updated_at = ? WHERE source_id = ?",
                    (clean_name, now, sid),
                )
            updated = conn.execute(
                "SELECT source_id, designation, custom_name FROM targets WHERE source_id = ?",
                (sid,),
            ).fetchone()
        return {
            "source_id": int(updated["source_id"]),
            "designation": updated["designation"],
            "custom_name": updated["custom_name"],
        }

    def summary(self) -> dict[str, Any]:
        """Return per-niche and total operational status counts from SQLite."""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT
                    t.niche AS niche,
                    COUNT(*) AS total,
                    SUM(CASE WHEN t.astro_status = 'ready' THEN 1 ELSE 0 END) AS astro,
                    SUM(CASE WHEN t.rv_status = 'ready' THEN 1 ELSE 0 END) AS rv,
                    SUM(CASE WHEN f.source_id IS NOT NULL THEN 1 ELSE 0 END) AS screened,
                    SUM(CASE WHEN f.tier = 'GOLD' THEN 1 ELSE 0 END) AS gold,
                    SUM(CASE WHEN f.tier = 'VERIFIED' THEN 1 ELSE 0 END) AS verified,
                    SUM(CASE WHEN f.tier = 'PROVISIONAL' THEN 1 ELSE 0 END) AS provisional,
                    SUM(CASE WHEN f.passed = 0 THEN 1 ELSE 0 END) AS rejected,
                    SUM(CASE WHEN t.astro_status = 'pending' THEN 1 ELSE 0 END) AS queued,
                    SUM(CASE WHEN t.astro_status = 'unavailable' THEN 1 ELSE 0 END) AS unavail
                FROM targets t
                LEFT JOIN fits f ON f.source_id = t.source_id
                GROUP BY t.niche
                ORDER BY t.niche ASC
                """
            ).fetchall()

        niches = []
        totals = {
            "total": 0,
            "astro": 0,
            "rv": 0,
            "screened": 0,
            "GOLD": 0,
            "VERIFIED": 0,
            "PROVISIONAL": 0,
            "REJECTED": 0,
            "queued": 0,
            "unavail": 0,
        }
        for r in rows:
            item: dict[str, Any] = {
                "niche": str(r["niche"]),
                "total": int(r["total"]),
                "astro": int(r["astro"]),
                "rv": int(r["rv"]),
                "screened": int(r["screened"]),
                "GOLD": int(r["gold"]),
                "VERIFIED": int(r["verified"]),
                "PROVISIONAL": int(r["provisional"]),
                "REJECTED": int(r["rejected"]),
                "queued": int(r["queued"]),
                "unavail": int(r["unavail"]),
            }
            niches.append(item)
            for k in totals:
                totals[k] += int(item[k])
        return {"db": str(self.db_path), "niches": niches, "totals": totals}

    def score_eclipses(self, models: dict[str, Any], *, force: bool = False) -> dict[str, int]:
        """Checkpoint conditional motion comparisons without changing primary tiers.

        Each target has a scored, excluded or error outcome. Model absence is
        a coverage limit, not evidence that no eclipse exists.
        """
        if not isinstance(models, dict) or any(
            not isinstance(key, str)
            or not key.isascii()
            or not key.isdecimal()
            or str(int(key)) != key
            or not 0 < int(key) < 2**63
            for key in models
        ):
            raise ValueError("eclipse cache keys must be exact decimal Gaia source IDs")
        summary = {"scored": 0, "excluded": 0, "error": 0, "cached": 0}
        software = software_manifest()
        with self._connect() as conn:
            targets = conn.execute("SELECT * FROM targets ORDER BY source_id").fetchall()
            for target in targets:
                sid = str(target["source_id"])
                photo = models.get(sid)
                path = Path(target["astro_path"]) if target["astro_path"] else None
                raw_hash = None
                input_error = None
                if path is not None:
                    try:
                        raw_hash = hashlib.sha256(path.read_bytes()).hexdigest()
                    except OSError as exc:
                        input_error = type(exc).__name__
                signature = hashlib.sha256(
                    json.dumps(
                        {
                            "model_version": 2,
                            "software": software,
                            "photometry": _public_catalog_value(photo),
                            "raw_sha256": raw_hash,
                            "input_error": input_error,
                            "sb1_period": target["sb1_period"],
                            "sb1_eccentricity": target["sb1_eccentricity"],
                            "sb1_tp": target["sb1_t_periastron"],
                        },
                        sort_keys=True,
                        allow_nan=False,
                    ).encode()
                ).hexdigest()
                old = conn.execute("SELECT * FROM eclipse_results WHERE source_id=?", (sid,)).fetchone()
                if not force and old is not None and old["input_signature"] == signature:
                    result = json.loads(old["result_json"])
                    summary["cached"] += 1
                else:
                    result = {"status": "excluded", "promoted": False}
                    if photo is None:
                        result["reason"] = "no_cached_eclipse_model"
                    elif path is None:
                        result["reason"] = "no_epoch_astrometry"
                    elif input_error:
                        result.update(status="error", error_type=input_error)
                    else:
                        try:
                            if not isinstance(photo, dict):
                                raise ValueError("eclipse model must be an object")
                            if "source_id" in photo and str(photo["source_id"]) != sid:
                                raise ValueError("eclipse source ID does not match target")
                            light = EclipseLightCurve.from_catalog(photo)
                            check_file_identity(path, sid)
                            points = transit_normal_points(load_epoch_astrometry(path), clip_sigma=None)
                            baseline = float(np.ptp(points.t.to_numpy()) * 365.25)
                            starts = [
                                (float(np.clip(baseline * f, 101, 9900)), 0.3, phase)
                                for f, phase in ((0.5, 0.1), (1.0, 0.4), (2.0, -0.2))
                            ]
                            sb1 = tuple(target[k] for k in ("sb1_period", "sb1_eccentricity", "sb1_t_periastron"))
                            if all(x is not None and np.isfinite(x) for x in sb1):
                                p, e, tp = map(float, sb1)
                                if 100 < p < 10000 and 0 <= e < 0.99:
                                    starts.append((p, e, tp / p % 1))
                            result = compare_eclipse_motion(points, light, starts=starts)
                            result["photometry_origin"] = "Gaia catalog; not independent confirmation"
                            result["start_origin"] = "cadence and catalog SB1; no fitted held-out centroids"
                        except (
                            ValueError,
                            TypeError,
                            KeyError,
                            RuntimeError,
                            OSError,
                            ArithmeticError,
                            np.linalg.LinAlgError,
                        ) as exc:
                            result.update(status="error", error_type=type(exc).__name__)
                    result.update(input_signature=signature, raw_sha256=raw_hash, software=software)
                    conn.execute(
                        "INSERT OR REPLACE INTO eclipse_results VALUES (?, ?, ?, ?)",
                        (sid, signature, json.dumps(result, allow_nan=False), _utc_now()),
                    )
                    conn.commit()
                summary[result["status"]] += 1
        return summary

    def score_rv_modes(self, *, force: bool = False, **options: Any) -> dict[str, int]:
        """Checkpoint fixed-row RV alternatives independently of primary screening.

        Failed refreshes retain the last successful result as historical evidence.
        The current outcome remains an error; historical fits never stand in for it.
        """
        config = validate_search_config(**options)
        summary = {"scored": 0, "excluded": 0, "error": 0, "cached": 0}
        software = software_manifest()
        with self._connect() as conn:
            targets = conn.execute("SELECT source_id, rv_path FROM targets ORDER BY source_id").fetchall()
            for target in targets:
                sid = str(target["source_id"])
                path = Path(target["rv_path"]) if target["rv_path"] else None
                raw_hash = None
                input_error = None
                if path is not None:
                    try:
                        raw_hash = hashlib.sha256(path.read_bytes()).hexdigest()
                    except OSError as exc:
                        input_error = type(exc).__name__
                signature = hashlib.sha256(
                    json.dumps(
                        {
                            "model_version": 1,
                            "config": config,
                            "raw_sha256": raw_hash,
                            "input_error": input_error,
                            "software": software,
                        },
                        sort_keys=True,
                        allow_nan=False,
                    ).encode()
                ).hexdigest()
                old = conn.execute("SELECT * FROM rv_mode_results WHERE source_id=?", (sid,)).fetchone()
                previous = json.loads(old["result_json"]) if old else None
                same = old is not None and old["input_signature"] == signature
                attempts = old["attempts"] if same else 0
                if (
                    not force
                    and same
                    and previous is not None
                    and (previous["status"] != "error" or attempts >= _MAX_FIT_ATTEMPTS)
                ):
                    result = previous
                    summary["cached"] += 1
                else:
                    result = {"status": "excluded", "reason": "no_epoch_rv", "promoted": False}
                    if input_error:
                        result = {"status": "error", "error_type": input_error, "promoted": False}
                    elif path is not None:
                        try:
                            # Exact string IDs prevent a neighboring target's file from supplying evidence.
                            with path.open(newline="") as stream:
                                reader = csv.DictReader(line for line in stream if not line.startswith("#"))
                                if "source_id" not in (reader.fieldnames or []):
                                    raise ValueError("epoch RV source IDs are required")
                                rows = list(reader)
                            if not rows:
                                raise ValueError("epoch RV file contains no data rows")
                            if any(row["source_id"] != sid for row in rows):
                                raise ValueError("epoch RV source ID does not match target")
                            points = load_epoch_rv(path)
                            if hashlib.sha256(path.read_bytes()).hexdigest() != raw_hash:
                                raise ValueError("epoch RV file changed during loading")
                            result = search_rv_modes(points, **config)
                            result.update(
                                n_raw_rows=len(rows),
                                n_removed_by_loader=len(rows) - len(points),
                                row_policy="Finite RVs, positive errors and Gaia validity flag; no blend or residual clipping",
                            )
                        except (
                            ValueError,
                            TypeError,
                            KeyError,
                            RuntimeError,
                            OSError,
                            ArithmeticError,
                            np.linalg.LinAlgError,
                        ) as exc:
                            result = {
                                "status": "error",
                                "error_type": type(exc).__name__,
                                "reason": type(exc).__name__ if isinstance(exc, OSError) else str(exc),
                                "promoted": False,
                            }
                    attempts += 1
                    result.update(
                        input_signature=signature,
                        raw_sha256=raw_hash,
                        requested_config=config,
                        attempts=attempts,
                        software=software,
                    )
                    if result["status"] == "error" and previous:
                        historical = previous if previous["status"] == "scored" else previous.get("previous_success")
                        if historical:
                            result["previous_success"] = historical
                    conn.execute(
                        "INSERT OR REPLACE INTO rv_mode_results VALUES (?, ?, ?, ?, ?)",
                        (sid, signature, json.dumps(result, allow_nan=False), attempts, _utc_now()),
                    )
                    conn.commit()
                summary[result["status"]] += 1
        return summary

    def query_results(
        self,
        *,
        niche: str | None = None,
        passed_only: bool = False,
        source_id: int | None = None,
    ) -> list[dict[str, Any]]:
        """Return joined target + fit rows from SQLite sorted by tier and significance."""
        clauses = ["1=1"]
        params: list[object] = []
        if niche is not None:
            clauses.append("t.niche = ?")
            params.append(niche)
        if passed_only:
            clauses.append("f.passed = 1")
        if source_id is not None:
            clauses.append("t.source_id = ?")
            params.append(int(source_id))
        where = " AND ".join(clauses)

        with self._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT t.*, f.mode, f.passed, f.tier, f.classification, f.rv_confirmed,
                       f.loto_max_sigma, f.loto_max_dp_rel, f.loto_max_de,
                       f.sb1_metadata_json, f.dilution_ratio, f.m2_dyn_msun, f.residual_2nd_dbic,
                       f.fit_attempts, f.posterior_json, f.verification_json, f.result_json, f.reasons_json, f.data_signature, f.fitted_at,
                       e.result_json AS eclipse_json, v.result_json AS rv_modes_json
                FROM targets t
                JOIN fits f ON f.source_id = t.source_id
                LEFT JOIN eclipse_results e ON e.source_id = t.source_id
                LEFT JOIN rv_mode_results v ON v.source_id = t.source_id
                WHERE {where}
                """,
                params,
            ).fetchall()

        software = (
            software_manifest()
            if any(r["eclipse_json"] is not None or r["rv_modes_json"] is not None for r in rows)
            else None
        )
        out: list[dict[str, Any]] = []
        for r in rows:
            res_data = json.loads(r["result_json"]) if r["result_json"] else {}
            entry: dict[str, Any] = {
                "source_id": int(r["source_id"]),
                "designation": r["designation"],
                "custom_name": r["custom_name"],
                "niche": str(r["niche"]),
                "mode": str(r["mode"]),
                "passed": bool(r["passed"]),
                "tier": str(r["tier"]),
                "classification": r["classification"],
                "rv_confirmed": bool(r["rv_confirmed"]),
                "nss_verified": None if r["nss_verified"] is None else bool(r["nss_verified"]),
                "simbad_id": r["simbad_id"],
                "simbad_otype": r["simbad_otype"],
                "simbad_sp_type": r["simbad_sp_type"],
                "simbad_known_binary": None if r["simbad_known_binary"] is None else bool(r["simbad_known_binary"]),
                "loto_max_sigma": r["loto_max_sigma"],
                "loto_max_dp_rel": r["loto_max_dp_rel"],
                "loto_max_de": r["loto_max_de"],
                "sb1_metadata": json.loads(r["sb1_metadata_json"]) if r["sb1_metadata_json"] else None,
                "dilution_ratio": r["dilution_ratio"],
                "m2_dyn_msun": r["m2_dyn_msun"],
                "residual_2nd_dbic": r["residual_2nd_dbic"],
                "posterior": json.loads(r["posterior_json"]) if r["posterior_json"] else None,
                "verification": json.loads(r["verification_json"]) if r["verification_json"] else None,
                "eclipse_motion": _current_secondary(r["eclipse_json"], r["astro_path"], software=software),
                "rv_modes": _current_secondary(r["rv_modes_json"], r["rv_path"], software=software),
                "stellar_params": json.loads(r["stellar_params_json"]) if r["stellar_params_json"] else None,
                "reasons": json.loads(r["reasons_json"]) if r["reasons_json"] else [],
                "metadata": {c: r[c] for c in _META_COLS if r[c] is not None},
                "astro_path": r["astro_path"],
                "rv_path": r["rv_path"],
                "fit_attempts": r["fit_attempts"],
                "data_signature": r["data_signature"],
                "fitted_at": str(r["fitted_at"]),
                **res_data,
                "fit_result_sha256": fingerprint(res_data),
            }
            out.append(entry)

        def _neg_dbic_sort_key(entry: dict[str, Any]) -> float:
            val = _float_or_none(entry.get("dbic_vs_jerk"))
            return -val if val is not None else 1e9

        out.sort(
            key=lambda e: (
                0 if e["passed"] else 1,
                _TIER_ORDER.get(str(e["tier"]), 9),
                0 if e["rv_confirmed"] else 1,
                _neg_dbic_sort_key(e),
            )
        )
        return out

    def export_report(
        self,
        md_path: str | Path | None = None,
        json_path: str | Path | None = None,
        *,
        plots_dir: str | Path | None = None,
        title: str = "Starnoodle Gaia DR4 Consolidated Discovery Dossier",
    ) -> dict[str, Any]:
        """Export ranked markdown and JSON discovery dossiers (and optional diagnostic SVGs) from SQLite."""
        all_rows = self.query_results()
        passed = [r for r in all_rows if r["passed"]]
        rejected = [r for r in all_rows if not r["passed"]]

        plot_paths: dict[int, Path] = {}
        if plots_dir is not None:
            pdir = Path(plots_dir)
            pdir.mkdir(parents=True, exist_ok=True)
            for r in passed:
                if r["mode"] == "rv_only":
                    continue
                sid = int(r["source_id"])
                a_path = r.get("astro_path")
                if not a_path or not Path(str(a_path)).exists():
                    continue
                df_astro = load_epoch_astrometry(str(a_path))
                r_path = r.get("rv_path")
                df_rv = None
                if r["mode"] == "joint" and r_path and Path(str(r_path)).exists():
                    loaded = load_epoch_rv(str(r_path))
                    if len(loaded) > 0:
                        df_rv = loaded
                res_obj = _result_from_dict(str(r["mode"]), r)
                if isinstance(res_obj, RVOrbitResult):
                    continue
                title_parts = []
                if r.get("designation"):
                    title_parts.append(str(r["designation"]))
                if r.get("custom_name"):
                    title_parts.append(str(r["custom_name"]))
                title_parts.append(f"Gaia DR4 {sid}")
                svg_title = f"{' · '.join(title_parts)} [{r['tier']} | {r.get('classification') or r['mode']}]"
                svg_path = save_discovery_svg(
                    df_astro,
                    res_obj,
                    pdir / f"{sid}.svg",
                    source_id=sid,
                    title=svg_title,
                    df_rv=df_rv,
                )
                plot_paths[sid] = svg_path
                r["plot_path"] = str(svg_path)

        with self._connect() as conn:
            queued_rows = conn.execute(
                """
                SELECT t.niche, COUNT(*) AS n
                FROM targets t
                LEFT JOIN fits f ON f.source_id = t.source_id
                WHERE t.astro_status = 'pending' AND f.source_id IS NULL
                GROUP BY t.niche
                ORDER BY t.niche
                """
            ).fetchall()
        queued = {str(r["niche"]): int(r["n"]) for r in queued_rows}

        payload: dict[str, Any] = {
            "summary": {
                "screened": len(all_rows),
                "passed": len(passed),
                "rejected": len(rejected),
                "tiers": {t: sum(1 for r in passed if r["tier"] == t) for t in ("GOLD", "VERIFIED", "PROVISIONAL")},
                "queued": queued,
            },
            "discoveries": passed,
            "rejected": rejected,
        }

        if json_path is not None:
            jp = Path(json_path)
            jp.parent.mkdir(parents=True, exist_ok=True)
            atomic_write(jp, json.dumps(_public_catalog_value(payload), indent=2, allow_nan=False))

        if md_path is not None:
            mp = Path(md_path)
            mp.parent.mkdir(parents=True, exist_ok=True)
            lines = [
                f"# {title}",
                "",
                f"- **Screened**: {len(all_rows)} ({len(passed)} passed, {len(rejected)} rejected)",
                f"- **Tiers**: GOLD={payload['summary']['tiers']['GOLD']}, "
                f"VERIFIED={payload['summary']['tiers']['VERIFIED']}, "
                f"PROVISIONAL={payload['summary']['tiers']['PROVISIONAL']}",
            ]
            if queued:
                q_str = ", ".join(f"`{k}`: {v}" for k, v in queued.items())
                lines.append(f"- **Queued (awaiting DataLink)**: {q_str}")
            lines.append("")

            if passed:
                has_plots = bool(plot_paths)
                has_simbad = any(r.get("simbad_id") is not None for r in passed)
                hdr = "| Desig | Tier | Source ID | Niche | Class | P (d) | e | a0 (mas) | K1 (km/s) | M2 | TUWE | dBIC_j | LOTO | NSS |"
                sep = "|---|---|---|---|---|---:|---:|---:|---:|---:|---|---:|---:|---|"
                if has_simbad:
                    hdr += " Literature |"
                    sep += "---|"
                if has_plots:
                    hdr += " Plot |"
                    sep += "---|"
                lines.extend(["## Primary screening passes", "", hdr, sep])
                for r in passed:
                    m2 = r.get("m2")
                    cls = r.get("classification")
                    if m2 is not None and np.isfinite(float(m2)):
                        m2_str = (
                            f"{float(m2) * SOLAR_TO_JUPITER_MASS:.2f} Mj"
                            if cls
                            in (
                                "exoplanet_candidate",
                                "brown_dwarf_candidate",
                                "wd_substellar_candidate",
                                "exoplanet",
                                "brown_dwarf",
                            )
                            else f"{float(m2):.3g} Ms"
                        )
                    else:
                        m2_str = "-"
                    k1 = r.get("semi_amplitude_kms")
                    k1_str = f"{float(k1):.1f}" if k1 is not None else "-"
                    loto_s = r.get("loto_max_sigma")
                    loto_str = f"{float(loto_s):.2f}σ" if loto_s is not None and np.isfinite(float(loto_s)) else "-"
                    nss = r.get("nss_verified")
                    nss_str = "0 rows" if nss is True else ("IN NSS" if nss is False else "unverified")
                    if r.get("tuwe_single") is not None and r.get("tuwe_orbit") is not None:
                        tuwe_str = f"{float(r['tuwe_single']):.1f} -> {float(r['tuwe_orbit']):.2f}"
                    else:
                        tuwe_str = "-"
                    a0_val = r.get("semi_major_axis")
                    a0_str = f"{float(a0_val):.3f}" if a0_val is not None else "-"
                    dbic_val = r.get("dbic_vs_jerk")
                    if dbic_val is None:
                        dbic_val = r.get("rv_dbic_vs_const")
                    dbic_str = f"{float(dbic_val):.1f}" if dbic_val is not None else "-"
                    des_parts = []
                    if r.get("designation"):
                        des_parts.append(f"`{r['designation']}`")
                    if r.get("custom_name"):
                        des_parts.append(str(r["custom_name"]))
                    des_str = " · ".join(des_parts) if des_parts else "-"
                    row_md = (
                        f"| {des_str} | **{r['tier']}** | `{r['source_id']}` | `{r['niche']}` | {cls or '-'} | "
                        f"{float(r['period']):.2f} ± {float(r['period_error']):.2f} | "
                        f"{float(r['eccentricity']):.3f} | {a0_str} | "
                        f"{k1_str} | {m2_str} | {tuwe_str} | {dbic_str} | "
                        f"{loto_str} | {nss_str} |"
                    )
                    if has_simbad:
                        s_id = r.get("simbad_id")
                        s_otype = r.get("simbad_otype")
                        if s_id is None:
                            lit_str = "-"
                        elif not str(s_id).strip():
                            lit_str = "No match in cache"
                        elif r.get("simbad_known_binary"):
                            lit_str = f"SIMBAD: {s_id} ({s_otype or 'binary'})"
                        else:
                            lit_str = f"SIMBAD: {s_id} ({s_otype or 'Star'})"
                        row_md += f" {lit_str} |"
                    if has_plots:
                        sid = int(r["source_id"])
                        if sid in plot_paths:
                            try:
                                rel = plot_paths[sid].resolve().relative_to(mp.parent.resolve())
                            except ValueError:
                                rel = plot_paths[sid]
                            row_md += f" [svg]({rel.as_posix()}) |"
                        else:
                            row_md += " - |"
                    lines.append(row_md)
                lines.append("")

            if rejected:
                lines.extend(
                    [
                        "## Rejected Candidates",
                        "",
                        "| Source ID | Niche | P (d) | a0/err | dBIC_s | dBIC_j | Reasons |",
                        "|---|---|---:|---:|---:|---:|---|",
                    ]
                )
                for r in rejected:
                    p_str = f"{float(r['period']):.2f}" if "period" in r else "-"
                    sig_str = f"{float(r['significance']):.1f}" if "significance" in r else "-"
                    ds_str = f"{float(r['dbic_vs_single']):.1f}" if "dbic_vs_single" in r else "-"
                    dj_str = f"{float(r['dbic_vs_jerk']):.1f}" if "dbic_vs_jerk" in r else "-"
                    lines.append(
                        f"| `{r['source_id']}` | `{r['niche']}` | {p_str} | {sig_str} | {ds_str} | {dj_str} | "
                        f"{', '.join(r['reasons'])} |"
                    )
                lines.append("")

            atomic_write(mp, "\n".join(lines))

        return payload

    def cycle(
        self,
        *,
        budget_seconds: float = 300.0,
        niche: str | None = None,
        limit: int | None = None,
        workers: int = 4,
        use_rv: bool = True,
        check_triples: bool = True,
        run_loto: bool = True,
        verify_nss: bool = True,
        crossmatch_simbad: bool = True,
        md_path: str | Path | None = None,
        json_path: str | Path | None = None,
        plots_dir: str | Path | None = None,
        max_consecutive_errors: int = 3,
    ) -> dict[str, object]:
        """Run one end-to-end discovery cycle: harvest -> screen -> verify_nss -> simbad -> export."""
        out: dict[str, object] = {}
        out["harvest"] = self.harvest(
            niche=niche,
            limit=limit,
            use_rv=use_rv,
            budget_seconds=budget_seconds,
            max_consecutive_errors=max_consecutive_errors,
        )
        out["screen"] = self.screen(
            niche=niche,
            workers=workers,
            use_rv=use_rv,
            check_triples=check_triples,
            run_loto=run_loto,
        )
        if verify_nss:
            out["verify_nss"] = {str(k): v for k, v in self.verify_unmodeled().items()}
        if crossmatch_simbad:
            out["crossmatch_simbad"] = {str(k): v for k, v in self.crossmatch_simbad().items()}
        if md_path is not None or json_path is not None or plots_dir is not None:
            exported = self.export_report(md_path=md_path, json_path=json_path, plots_dir=plots_dir)
            out["export"] = exported["summary"]
        return out


def format_catalog_status(summary: dict[str, Any]) -> str:
    """Format a crisp per-niche operator dashboard from DiscoveryCatalog.summary()."""
    lines = [
        f"Catalog: {summary['db']}",
        f"{'niche':16s} {'total':>5s} {'astro':>5s} {'rv':>4s} {'scrn':>5s} "
        f"{'GOLD':>4s} {'VER':>4s} {'PROV':>4s} {'REJ':>4s} {'queue':>5s} {'unavl':>5s}",
        "-" * 74,
    ]
    for item in summary["niches"]:
        lines.append(
            f"{item['niche']:16s} {item['total']:5d} {item['astro']:5d} {item['rv']:4d} {item['screened']:5d} "
            f"{item['GOLD']:4d} {item['VERIFIED']:4d} {item['PROVISIONAL']:4d} {item['REJECTED']:4d} "
            f"{item['queued']:5d} {item['unavail']:5d}"
        )
    tot = summary["totals"]
    lines.append("-" * 74)
    lines.append(
        f"{'TOTAL':16s} {tot['total']:5d} {tot['astro']:5d} {tot['rv']:4d} {tot['screened']:5d} "
        f"{tot['GOLD']:4d} {tot['VERIFIED']:4d} {tot['PROVISIONAL']:4d} {tot['REJECTED']:4d} "
        f"{tot['queued']:5d} {tot['unavail']:5d}"
    )
    return "\n".join(lines)
