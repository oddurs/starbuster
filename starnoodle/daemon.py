"""Continuous, signal-safe, unattended Gaia DR4 discovery daemon."""

from __future__ import annotations

import fcntl
import json
import math
import signal
import threading
import time
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from starnoodle import gaia
from starnoodle.catalog import DiscoveryCatalog
from starnoodle.export import export_paper_bundle
from starnoodle.integrity import atomic_write
from starnoodle.pipeline import dispatch_writer, evaluate_candidates, write_pipeline_report
from starnoodle.scholarly import run_scholarly_review
from starnoodle.sources.provenance import utc_now_iso


@dataclass
class DaemonConfig:
    """Configuration for the unattended discovery daemon."""

    db_path: Path = Path("data/discoveries.db")
    raw_dir: Path = Path("data/raw")
    results_dir: Path = Path("results")
    budget_seconds: float = 300.0
    max_cycles: int | None = None
    sleep_seconds: float = 60.0
    workers: int = 4
    fetch_live_metadata: bool = True
    status_path: Path | None = None
    writer_enabled: bool = True
    search_literature: bool = False
    literature_cache: Path | None = None
    assessments_path: Path | None = None
    catalog_priors_path: Path | None = None

    @property
    def resolved_status_path(self) -> Path:
        return self.status_path if self.status_path is not None else (self.results_dir / "daemon_status.json")


def _write_heartbeat(path: Path, payload: dict[str, Any]) -> None:
    """Atomically write daemon heartbeat JSON so readers never see a truncated file."""
    atomic_write(path, json.dumps(payload, indent=2, allow_nan=False))


def run_daemon_cycle(
    catalog: DiscoveryCatalog,
    cfg: DaemonConfig,
    *,
    cycle_index: int = 1,
) -> dict[str, Any]:
    """Execute one full harvest -> screen -> metadata -> posterior -> verify -> designate -> export cycle."""
    t0 = time.perf_counter()
    cycle_summary: dict[str, Any] = {
        "cycle": cycle_index,
        "started_at_utc": utc_now_iso(),
    }

    if cfg.budget_seconds > 0.0:
        cycle_summary["harvest"] = catalog.harvest(budget_seconds=cfg.budget_seconds, use_rv=True)
    else:
        cycle_summary["harvest"] = {"skipped": True}

    cycle_summary["screen"] = catalog.screen(workers=cfg.workers, use_rv=True, check_triples=True, run_loto=True)

    passed = catalog.query_results(passed_only=True)
    if cfg.fetch_live_metadata and passed:
        missing_sp = [int(r["source_id"]) for r in passed if not r.get("stellar_params")]
        if missing_sp:
            try:
                sp_map = gaia.fetch_stellar_parameters(missing_sp)
                cycle_summary["attach_stellar"] = catalog.attach_stellar_params(sp_map)
            except Exception as exc:
                cycle_summary["attach_stellar_error"] = type(exc).__name__
            if cycle_summary.get("attach_stellar"):
                # New masses must reach the primary fit before posterior sampling.
                cycle_summary["screen_after_metadata"] = catalog.screen(
                    workers=cfg.workers, use_rv=True, check_triples=True, run_loto=True
                )
                passed = catalog.query_results(passed_only=True)

        missing_nss = [int(r["source_id"]) for r in passed if r.get("nss_verified") is None]
        if missing_nss:
            try:
                cycle_summary["verify_nss"] = len(catalog.verify_unmodeled())
            except Exception as exc:
                cycle_summary["verify_nss_error"] = type(exc).__name__

        missing_simbad = [int(r["source_id"]) for r in passed if r.get("simbad_id") is None]
        if missing_simbad:
            try:
                cycle_summary["crossmatch_simbad"] = len(catalog.crossmatch_simbad())
            except Exception as exc:
                cycle_summary["crossmatch_simbad_error"] = type(exc).__name__

    cycle_summary["posteriors"] = catalog.sample_posteriors(workers=cfg.workers)

    vc_path = cfg.raw_dir / "verification_catalogs.json"
    mw_path = cfg.raw_dir / "multiwavelength.json"
    v_res = catalog.verify_all(
        catalogs_path=vc_path if vc_path.exists() else None,
        multiwavelength_path=mw_path if mw_path.exists() else None,
        live=cfg.fetch_live_metadata,
    )
    cycle_summary["verify_all"] = {"verified": v_res["verified"], "counts": v_res["counts"]}

    assigned = catalog.assign_designations()
    cycle_summary["designations"] = len(assigned)

    if cfg.writer_enabled:
        cycle_summary["qualification"] = evaluate_candidates(catalog, workers=cfg.workers)
        cycle_summary["writer"] = dispatch_writer(catalog, cfg.results_dir / "writer")
        write_pipeline_report(catalog, cfg.results_dir / "verification-pipeline.json")

    plots_dir = cfg.results_dir / "plots"
    paper_dir = cfg.results_dir / "paper"
    exported = catalog.export_report(
        md_path=cfg.results_dir / "discoveries.md",
        json_path=cfg.results_dir / "discoveries.json",
        plots_dir=plots_dir,
    )
    cycle_summary["export"] = exported["summary"]

    cal_path = paper_dir / "calibration.json"
    cycle_summary["paper_bundle"] = export_paper_bundle(
        catalog,
        paper_dir,
        calibration_path=cal_path if cal_path.exists() else None,
    )

    if cfg.writer_enabled:
        review = run_scholarly_review(
            catalog,
            cfg.results_dir / "scholarly-review.json",
            cache_dir=cfg.literature_cache,
            live=cfg.search_literature,
            assessments_path=cfg.assessments_path,
            catalog_priors_path=cfg.catalog_priors_path,
        )
        cycle_summary["scholarly"] = review["summary"]

    cycle_summary["elapsed_s"] = round(time.perf_counter() - t0, 3)
    cycle_summary["finished_at_utc"] = utc_now_iso()
    return cycle_summary


_MAX_HISTORY = 200


def _run_daemon(cfg: DaemonConfig) -> list[dict[str, Any]]:
    """Run polite, resumable, signal-safe continuous discovery cycles with live JSON heartbeat."""
    stop_event = threading.Event()
    started_at = utc_now_iso()
    status_path = cfg.resolved_status_path
    catalog = DiscoveryCatalog(cfg.db_path, data_dir=cfg.raw_dir)
    history: deque[dict[str, Any]] = deque(maxlen=_MAX_HISTORY)

    prev_sigint = None
    prev_sigterm = None
    in_main_thread = threading.current_thread() is threading.main_thread()

    def _handle_signal(_signum: int, _frame: Any) -> None:
        stop_event.set()

    if in_main_thread:
        prev_sigint = signal.getsignal(signal.SIGINT)
        prev_sigterm = signal.getsignal(signal.SIGTERM)
        signal.signal(signal.SIGINT, _handle_signal)
        signal.signal(signal.SIGTERM, _handle_signal)

    cycle = 0
    last_error: str | None = None
    try:
        while not stop_event.is_set():
            if cfg.max_cycles is not None and cycle >= cfg.max_cycles:
                break
            cycle += 1
            _write_heartbeat(
                status_path,
                {
                    "state": "running",
                    "cycle": cycle,
                    "max_cycles": cfg.max_cycles,
                    "started_at_utc": started_at,
                    "updated_at_utc": utc_now_iso(),
                    "db_path": str(cfg.db_path),
                    "totals": catalog.summary()["totals"],
                    "last_cycle_summary": history[-1] if history else None,
                    "last_error": last_error,
                },
            )
            try:
                summary = run_daemon_cycle(catalog, cfg, cycle_index=cycle)
                history.append(summary)
                last_error = None
            except Exception as exc:
                last_error = f"{type(exc).__name__}: {exc}"
                _write_heartbeat(
                    status_path,
                    {
                        "state": "error",
                        "cycle": cycle,
                        "max_cycles": cfg.max_cycles,
                        "started_at_utc": started_at,
                        "updated_at_utc": utc_now_iso(),
                        "db_path": str(cfg.db_path),
                        "totals": catalog.summary()["totals"],
                        "last_cycle_summary": history[-1] if history else None,
                        "last_error": last_error,
                    },
                )

            if cfg.max_cycles is not None and cycle >= cfg.max_cycles:
                break
            if stop_event.is_set():
                break

            _write_heartbeat(
                status_path,
                {
                    "state": "sleeping",
                    "cycle": cycle,
                    "max_cycles": cfg.max_cycles,
                    "started_at_utc": started_at,
                    "updated_at_utc": utc_now_iso(),
                    "sleep_seconds": cfg.sleep_seconds,
                    "db_path": str(cfg.db_path),
                    "totals": catalog.summary()["totals"],
                    "last_cycle_summary": history[-1] if history else None,
                    "last_error": last_error,
                },
            )
            stop_event.wait(timeout=max(cfg.sleep_seconds, 0.0))
    finally:
        if in_main_thread:
            if prev_sigint is not None:
                signal.signal(signal.SIGINT, prev_sigint)
            if prev_sigterm is not None:
                signal.signal(signal.SIGTERM, prev_sigterm)
        _write_heartbeat(
            status_path,
            {
                "state": "stopped",
                "cycle": cycle,
                "max_cycles": cfg.max_cycles,
                "started_at_utc": started_at,
                "updated_at_utc": utc_now_iso(),
                "stop_requested": stop_event.is_set(),
                "db_path": str(cfg.db_path),
                "totals": catalog.summary()["totals"],
                "last_cycle_summary": history[-1] if history else None,
                "last_error": last_error,
            },
        )
    return list(history)


def run_daemon(cfg: DaemonConfig) -> list[dict[str, Any]]:
    """One daemon may own a database at a time; processes release the lock on exit."""
    if type(cfg.workers) is not int or cfg.workers < 1:
        raise ValueError("workers must be a positive integer")
    if any(not math.isfinite(value) or value < 0 for value in (cfg.budget_seconds, cfg.sleep_seconds)):
        raise ValueError("budgets and sleep intervals must be finite and nonnegative")
    if cfg.max_cycles is not None and (type(cfg.max_cycles) is not int or cfg.max_cycles < 1):
        raise ValueError("max_cycles must be a positive integer")
    lock = cfg.db_path.resolve().with_suffix(cfg.db_path.suffix + ".daemon.lock")
    lock.parent.mkdir(parents=True, exist_ok=True)
    with lock.open("a") as stream:
        try:
            fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise RuntimeError("a daemon already owns this catalog") from exc
        try:
            return _run_daemon(cfg)
        finally:
            fcntl.flock(stream.fileno(), fcntl.LOCK_UN)
