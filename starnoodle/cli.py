"""Command-line interface for fitting Keplerian orbits to Gaia DR4 epoch astrometry."""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

import pandas as pd

from starnoodle.benchmark import run_calibration
from starnoodle.catalog import DiscoveryCatalog, format_catalog_status
from starnoodle.daemon import DaemonConfig, run_daemon
from starnoodle.export import export_paper_bundle, export_submission_bundle
from starnoodle.gaia import (
    BENCHMARKS,
    DEFAULT_RAW_DIR,
    NICHE_REGISTRY,
    GaiaServiceError,
    fetch_published_orbit,
    list_local_sources,
    load_epoch_astrometry,
    load_epoch_rv,
)
from starnoodle.hunt import fetch_and_hunt, format_hunt_markdown, format_hunt_report, hunt_directory
from starnoodle.integrity import atomic_write, sanitize_json
from starnoodle.orbit import (
    ELEMENTS,
    JointOrbitResult,
    OrbitResult,
    compare_with_published,
    fit_joint_orbit,
    fit_orbit,
    fit_rv_orbit,
    published_orbit_residual,
    screen_residual_orbit,
)
from starnoodle.pipeline import run_verification_pipeline
from starnoodle.scholarly import run_scholarly_review
from starnoodle.verify import check_original_scan_context

DEFAULT_TARGETS = ("gaia4", "bh3")
_BENCHMARK_BY_SID = {b.source_id: b for b in BENCHMARKS.values() if b.key != "bh3-combined"}


def _dump_json(payload: object) -> str:
    return json.dumps(sanitize_json(payload), indent=2, allow_nan=False)


def _resolve_target(spec: str) -> dict[str, Any]:
    if spec in BENCHMARKS:
        b = BENCHMARKS[spec]
        return {
            "name": b.name,
            "source_id": b.source_id,
            "table": b.table,
            "where": b.where,
            "max_period": b.max_period,
            "m1": b.m1,
        }
    path = Path(spec)
    if path.exists():
        stem = path.name.split(".")[0]
        sid = int(stem) if stem.isdigit() else None
        bench = _BENCHMARK_BY_SID.get(sid) if sid is not None else None
        return {
            "name": bench.name if bench else path.name,
            "path": path,
            "source_id": sid,
            "table": bench.table if bench else "nss_two_body_orbit",
            "where": bench.where if bench else "",
            "max_period": bench.max_period if bench else None,
            "m1": bench.m1 if bench else None,
        }
    if spec.isdigit():
        sid = int(spec)
        bench = _BENCHMARK_BY_SID.get(sid)
        return {
            "name": bench.name if bench else f"Gaia DR4 {sid}",
            "source_id": sid,
            "table": bench.table if bench else "nss_two_body_orbit",
            "where": bench.where if bench else "",
            "max_period": bench.max_period if bench else None,
            "m1": bench.m1 if bench else None,
        }
    raise ValueError(f"unknown target or missing file: {spec}")


def _print_result(
    label: str,
    res: OrbitResult,
    elapsed_s: float,
    *,
    m1: float | None = None,
    m1_err: float = 0.0,
    pub: pd.Series | None = None,
    pub_rms: float | None = None,
    table: str | None = None,
) -> float | None:
    ref_str = f", reference: gaiadr4.{table}" if pub is not None and table else ""
    print(f"\n=== {label}{ref_str} ===")
    print(
        f"single-star fit: {res.n_transits} transits ({res.n_ccd_kept}/{res.n_ccd_total} CCDs), "
        f"residual RMS {res.single_star_rms_mas:.3f} mas, TUWE {res.tuwe_single:.2f}"
    )
    print(
        f"orbit fit: {res.n_transits} transits, residual RMS {res.rms_mas:.3f} mas, "
        f"transit jitter {res.jitter:.3f} mas ({elapsed_s:.2f} s)"
    )
    if isinstance(res, JointOrbitResult):
        print(
            f"joint RV fit: {res.n_rv} RVs, K1 {res.semi_amplitude_kms:.2f} km/s, "
            f"gamma {res.gamma_kms:.2f} +- {res.gamma_kms_error:.2f} km/s, "
            f"RV RMS {res.rv_rms_kms:.2f} km/s, RV jitter {res.rv_jitter_kms:.2f} km/s, "
            f"rv_dBIC {res.rv_dbic_vs_const:+.1f}"
        )
    print(
        f"diagnostics: a0/err {res.significance:.1f}, TUWE {res.tuwe_single:.2f} -> {res.tuwe_orbit:.2f}, "
        f"dBIC(s/a/j) {res.dbic_vs_single:.1f}/{res.dbic_vs_accel:.1f}/{res.dbic_vs_jerk:.1f}, "
        f"cyc {res.n_cycles:.2f}, gap {res.max_phase_gap:.2f}, "
        f"f_M {res.mass_function:.4g} +- {res.mass_function_error:.2g} M_sun"
    )
    if m1 is not None:
        m2, m2_err = res.companion_mass(m1, m1_err=m1_err)
        m1_desc = f"{m1:.3g} +- {m1_err:.2g}" if m1_err > 0 else f"{m1:.3g}"
        print(f"companion mass (M1={m1_desc} M_sun): M2 = {m2:.4g} +- {m2_err:.2g} M_sun")

    if pub is None:
        print(f"{'element':20s} {'ours':>12s} {'+-':>9s}")
        for key in ELEMENTS:
            val, err = res.element(key)
            print(f"{key:20s} {val:12.4f} {err:9.4f}")
        return None

    if pub_rms is not None:
        print(f"published orbit held fixed: residual RMS {pub_rms:.3f} mas")
    rows, worst = compare_with_published(res, pub)
    print(f"{'element':20s} {'ours':>12s} {'+-':>9s} {'published':>12s} {'+-':>9s} {'diff/sigma':>10s}")
    for key in ELEMENTS:
        r = rows[key]
        print(f"{key:20s} {r['val']:12.4f} {r['err']:9.4f} {r['ref']:12.4f} {r['ref_err']:9.4f} {r['pull']:10.2f}")
    print(f"largest difference: {worst:.2f} sigma")
    return worst


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Fit Keplerian orbits to Gaia DR4 epoch astrometry.")
    parser.add_argument(
        "targets",
        nargs="*",
        help=f"Benchmark keys ({', '.join(BENCHMARKS)}), Gaia source_ids, or CSV paths (default: gaia4, bh3)",
    )
    parser.add_argument("--all", action="store_true", help="Fit all local epoch astrometry CSVs in --raw-dir")
    parser.add_argument(
        "--hunt", type=Path, default=None, help="Screen and vet all epoch astrometry CSVs in a directory"
    )
    parser.add_argument(
        "--fetch-hunt",
        choices=tuple(NICHE_REGISTRY),
        default=None,
        help="Query TAP for a niche, fetch epoch CSVs into --out-dir, and run a vetted hunt",
    )
    parser.add_argument("--rv-only", type=str, default=None, help="Fit a pure-RV orbit to a source_id or .epoch_rv.csv")
    parser.add_argument(
        "--screen-residuals",
        type=str,
        default=None,
        help="Fit primary orbit and screen astrometric residuals for a 2nd periodic companion",
    )
    parser.add_argument("--out-dir", type=Path, default=None, help="Output directory for --fetch-hunt downloads")
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Maximum candidates to query or harvest (default: 10 for --fetch-hunt/--harvest, unlimited for --cycle)",
    )
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR, help="Directory containing CSVs")
    parser.add_argument("--max-period", type=float, default=None, help="Maximum search period in days")
    parser.add_argument(
        "--min-period",
        type=float,
        default=None,
        help="Minimum search period in days (default: 10.0 for astrometry, 1.5 for --rv-only)",
    )
    parser.add_argument("--clip-sigma", type=float, default=3.0, help="Within-transit CCD clipping threshold")
    parser.add_argument(
        "--transit-clip-sigma", type=float, default=3.0, help="Iterative transit-level outlier clipping threshold"
    )
    parser.add_argument("--m1", type=float, default=None, help="Host star mass M1 in M_sun for companion mass solve")
    parser.add_argument("--m1-err", type=float, default=0.0, help="Host star mass uncertainty in M_sun")
    parser.add_argument("--no-tap", action="store_true", help="Skip Gaia DR4 TAP comparison")
    parser.add_argument(
        "--rv", action="store_true", help="Jointly fit matching <source_id>.epoch_rv.csv when present in --raw-dir"
    )
    parser.add_argument("--report", type=Path, default=None, help="Write markdown discovery dossier")
    parser.add_argument("--json-out", type=Path, default=None, help="Write JSON discovery dossier (used with --db)")
    parser.add_argument(
        "--plots-dir", type=Path, default=None, help="Directory to write diagnostic SVGs (used with --db)"
    )
    parser.add_argument("--db", type=Path, default=None, help="Path to persistent SQLite DiscoveryCatalog database")
    parser.add_argument(
        "--ingest",
        action="append",
        default=[],
        metavar="NICHE:DIR",
        help="Ingest a niche directory into --db (repeatable, e.g. --ingest hunt_v2:data/raw/hunt_v2)",
    )
    parser.add_argument("--harvest", action="store_true", help="Fetch pending targets in --db via DataLink")
    parser.add_argument("--screen", action="store_true", help="Run parallel orbit screening on ready targets in --db")
    parser.add_argument("--workers", type=int, default=4, help="Parallel worker processes for --screen")
    parser.add_argument(
        "--verify-nss", action="store_true", help="Batch-verify passed discoveries against Gaia DR4 NSS"
    )
    parser.add_argument(
        "--crossmatch-simbad", action="store_true", help="Cross-match passed discoveries against SIMBAD TAP"
    )
    parser.add_argument(
        "--cycle", action="store_true", help="Run full harvest->screen->verify->simbad->export cycle on --db"
    )
    parser.add_argument("--budget", type=float, default=300.0, help="Harvest time budget in seconds for --cycle")
    parser.add_argument("--attach-stellar", type=Path, default=None, help="Attach cached stellar_params.json to --db")
    parser.add_argument(
        "--score-eclipses",
        type=Path,
        default=None,
        help="Compare eclipse motion using cached Gaia light models keyed by source ID; requires --db",
    )
    parser.add_argument(
        "--sample-posteriors", action="store_true", help="Sample asymmetric posteriors for passed discoveries in --db"
    )
    parser.add_argument(
        "--score-rv-modes", action="store_true", help="Retain competing RV periods on fixed observations; requires --db"
    )
    parser.add_argument(
        "--rv-mode-config",
        type=Path,
        help="JSON search bounds, budgets and optional prediction_days for --score-rv-modes",
    )
    parser.add_argument(
        "--refresh-rv-modes", action="store_true", help="Repeat cached RV searches, including exhausted retries"
    )
    parser.add_argument(
        "--verify-all",
        action="store_true",
        help="Run 10-pillar verification engine on all passed discoveries in --db",
    )
    parser.add_argument(
        "--verify-catalogs",
        type=Path,
        default=None,
        help="Optional cached verification_catalogs.json path for --verify-all",
    )
    parser.add_argument(
        "--multiwavelength",
        type=Path,
        default=None,
        help="Optional cached multiwavelength.json path for --verify-all",
    )
    parser.add_argument(
        "--assign-designations",
        action="store_true",
        help="Assign stable sequential survey designations (BH-001, BH-002, ...) to vetted discoveries in --db",
    )
    parser.add_argument(
        "--daemon",
        action="store_true",
        help="Run continuous signal-safe discovery daemon on --db",
    )
    parser.add_argument(
        "--budget-seconds",
        type=float,
        default=300.0,
        help="Per-cycle DataLink harvest time budget in seconds for --daemon (0 skips harvest)",
    )
    parser.add_argument(
        "--max-cycles",
        type=int,
        default=None,
        help="Maximum cycles for --daemon (default: run until SIGINT/SIGTERM)",
    )
    parser.add_argument(
        "--sleep-seconds",
        type=float,
        default=60.0,
        help="Sleep interval between --daemon cycles in seconds",
    )
    parser.add_argument(
        "--no-live-metadata",
        action="store_true",
        help="Skip live TAP/VizieR metadata fetches during --daemon, --verify-all, or --verify-and-write",
    )
    parser.add_argument(
        "--name",
        nargs=2,
        metavar=("SOURCE_ID", "NAME"),
        default=None,
        help="Set or clear (empty string) a custom name for SOURCE_ID in --db",
    )
    parser.add_argument(
        "--designation",
        nargs=2,
        metavar=("SOURCE_ID", "CODE"),
        default=None,
        help="Set a custom survey designation CODE for SOURCE_ID in --db",
    )
    parser.add_argument(
        "--calibrate",
        type=Path,
        default=None,
        help="Run FAR + injection-recovery + benchmark calibration and write JSON",
    )
    parser.add_argument(
        "--export-paper",
        nargs="?",
        const=Path("results/paper"),
        type=Path,
        default=None,
        help="Export AASTeX/BibTeX/ECSV/VOTable/provenance bundle for --db (default: results/paper)",
    )
    parser.add_argument(
        "--export-submission",
        nargs="?",
        const=Path("results/submission"),
        type=Path,
        default=None,
        help="Export an unsubmitted RNAAS and Zenodo draft bundle (default: results/submission)",
    )
    parser.add_argument("--status", action="store_true", help="Print per-niche operator status dashboard for --db")
    parser.add_argument(
        "--verify-and-write",
        nargs="?",
        const=Path("results/writer"),
        type=Path,
        help="Refresh verification, qualify candidates and write local research drafts; requires --db",
    )
    parser.add_argument(
        "--scholarly-review", type=Path, help="Write novelty and release-readiness preflight JSON; requires --db"
    )
    parser.add_argument(
        "--search-literature",
        action="store_true",
        help="Refresh bounded public literature searches during Scholarly Review",
    )
    parser.add_argument("--literature-cache", type=Path, help="Private literature response cache")
    parser.add_argument("--scholarly-assessments", type=Path, help="Curated claim comparisons and references")
    parser.add_argument("--catalog-priors", type=Path, help="Recorded release-crossmatched prior catalog orbits")
    parser.add_argument("--no-writer", action="store_true", help="Disable the automatic draft handoff in --daemon")
    parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON summary")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.no_writer and not args.daemon:
        parser.error("--no-writer requires --daemon")
    if args.workers < 1:
        parser.error("workers must be positive")
    if args.min_period is not None and args.min_period <= 0:
        parser.error("--min-period must be positive")
    astro_min_period = args.min_period if args.min_period is not None else 10.0
    rv_min_period = args.min_period if args.min_period is not None else 1.5
    db_only_flags = [
        flag
        for flag, active in (
            ("--status", args.status),
            ("--verify-all", args.verify_all),
            ("--verify-catalogs", args.verify_catalogs is not None),
            ("--multiwavelength", args.multiwavelength is not None),
            ("--export-paper", args.export_paper is not None),
            ("--export-submission", args.export_submission is not None),
            ("--ingest", bool(args.ingest)),
            ("--harvest", args.harvest),
            ("--screen", args.screen),
            ("--verify-nss", args.verify_nss),
            ("--crossmatch-simbad", args.crossmatch_simbad),
            ("--cycle", args.cycle),
            ("--attach-stellar", args.attach_stellar is not None),
            ("--sample-posteriors", args.sample_posteriors),
            ("--assign-designations", args.assign_designations),
            ("--name", args.name is not None),
            ("--designation", args.designation is not None),
            ("--daemon", args.daemon),
            ("--json-out", args.json_out is not None),
            ("--plots-dir", args.plots_dir is not None),
        )
        if active
    ]
    if db_only_flags and args.db is None:
        parser.error(f"{', '.join(db_only_flags)} requires --db (e.g. --db data/discoveries.db)")
    scholarly_mode = (
        args.scholarly_review is not None or args.verify_and_write is not None or (args.daemon and not args.no_writer)
    )
    if (
        any((args.search_literature, args.literature_cache, args.scholarly_assessments, args.catalog_priors))
        and not scholarly_mode
    ):
        parser.error(
            "Scholarly Review options require --scholarly-review, --verify-and-write, or a writer-enabled --daemon"
        )
    if scholarly_mode and args.db is None:
        parser.error("Scholarly Review requires --db")
    if args.scholarly_review is not None:
        if args.db is None:
            parser.error("--scholarly-review requires --db")
        if (
            args.verify_and_write is not None
            or args.daemon
            or args.cycle
            or args.calibrate is not None
            or args.rv_only is not None
            or args.screen_residuals is not None
            or args.all
            or args.hunt is not None
            or args.fetch_hunt is not None
            or args.targets
        ):
            parser.error("run --scholarly-review separately from other command modes")
    if args.verify_and_write is not None:
        if args.db is None:
            parser.error("--verify-and-write requires --db")
        if (
            args.cycle
            or args.daemon
            or args.calibrate is not None
            or args.rv_only is not None
            or args.screen_residuals is not None
            or args.all
            or args.hunt is not None
            or args.fetch_hunt is not None
            or args.targets
        ):
            parser.error("run --verify-and-write separately from cycle, daemon, calibration, hunts and target fits")
    if args.score_eclipses is not None and args.db is None:
        parser.error("--score-eclipses requires --db")
    if args.score_eclipses is not None and (args.cycle or args.daemon):
        parser.error("run --score-eclipses separately from --cycle or --daemon")
    if (args.rv_mode_config is not None or args.refresh_rv_modes) and not args.score_rv_modes:
        parser.error("RV search options require --score-rv-modes")
    rv_options: dict[str, Any] = {}
    if args.score_rv_modes:
        if args.db is None:
            parser.error("--score-rv-modes requires --db")
        if (
            args.cycle
            or args.daemon
            or args.calibrate is not None
            or args.rv_only is not None
            or args.screen_residuals is not None
        ):
            parser.error("run --score-rv-modes separately from cycle, daemon, calibration and single-target actions")
        if args.rv_mode_config is not None:
            rv_options = json.loads(args.rv_mode_config.read_text())
            if not isinstance(rv_options, dict):
                parser.error("RV mode config must be a JSON object")
        # Validate before ingest, metadata attachment or another requested mutation.
        from starnoodle.solvers.rv_modes import validate_search_config

        try:
            rv_options = validate_search_config(**rv_options)
        except (TypeError, ValueError) as exc:
            parser.error(str(exc))

    if args.calibrate is not None:
        cal = run_calibration(
            raw_dir=args.raw_dir,
            workers=args.workers,
            run_nss_tap=not args.no_tap,
            out_path=args.calibrate,
        )
        print(
            _dump_json(
                {
                    "out_path": str(args.calibrate),
                    "elapsed_s": cal["elapsed_s"],
                    "far": cal["far"],
                    "completeness_overall": cal["completeness"]["overall"],
                    "benchmarks": len(cal["benchmarks"]),
                }
            )
        )
        return 0

    if args.rv_only is not None:
        spec = args.rv_only
        rv_source: str | int | Path = (
            int(BENCHMARKS[spec].source_id) if spec in BENCHMARKS else (int(spec) if spec.isdigit() else Path(spec))
        )
        df_rv = load_epoch_rv(rv_source, raw_dir=args.raw_dir)
        t0 = time.perf_counter()
        rv_res = fit_rv_orbit(df_rv, min_period=rv_min_period, max_period=args.max_period)
        elapsed_s = time.perf_counter() - t0
        if args.json:
            print(_dump_json({"target": spec, "elapsed_s": elapsed_s, **rv_res.to_dict()}))
        else:
            print(f"\n=== Pure-RV Orbit Fit: {spec} ({rv_res.n_rv}/{rv_res.n_rv_total} RVs, {elapsed_s:.2f} s) ===")
            print(
                f"P = {rv_res.period:.3f} +- {rv_res.period_error:.3f} d, "
                f"e = {rv_res.eccentricity:.4f} +- {rv_res.eccentricity_error:.4f}, "
                f"K1 = {rv_res.semi_amplitude_kms:.2f} +- {rv_res.semi_amplitude_kms_error:.2f} km/s, "
                f"gamma = {rv_res.gamma_kms:.2f} +- {rv_res.gamma_kms_error:.2f} km/s"
            )
            print(
                f"f_M_spec = {rv_res.mass_function_spec:.4g} +- {rv_res.mass_function_spec_error:.2g} M_sun, "
                f"RV RMS = {rv_res.rv_rms_kms:.2f} km/s, jitter = {rv_res.rv_jitter_kms:.2f} km/s, "
                f"rv_dBIC = {rv_res.rv_dbic_vs_const:+.1f}, alias_dBIC = {rv_res.alias_dbic:.1f}"
            )
        return 0

    if args.screen_residuals is not None:
        info = _resolve_target(args.screen_residuals)
        source_or_path = info.get("path") or info["source_id"]
        df = load_epoch_astrometry(source_or_path, raw_dir=args.raw_dir)
        max_period = args.max_period if args.max_period is not None else info["max_period"]
        orb1 = fit_orbit(
            df,
            max_period=max_period,
            min_period=astro_min_period,
            clip_sigma=args.clip_sigma,
            transit_clip_sigma=args.transit_clip_sigma,
        )
        orb2, dbic_2nd = screen_residual_orbit(
            df,
            orb1,
            min_period=astro_min_period,
            clip_sigma=args.clip_sigma,
            transit_clip_sigma=args.transit_clip_sigma,
        )
        detected = dbic_2nd >= 25.0 and orb2.eccentricity < 0.95 and orb2.significance >= 5.0
        scan_context = check_original_scan_context(df, orb1, clip_sigma=args.clip_sigma)
        if args.json:
            print(
                _dump_json(
                    {
                        "target": args.screen_residuals,
                        "candidate_2nd_orbit": detected,
                        "original_scan_context": scan_context,
                        "dbic_2nd_vs_1st": dbic_2nd,
                        "orbit1": orb1.to_dict(),
                        "orbit2": orb2.to_dict(),
                    }
                )
            )
        else:
            print(f"\n=== Residual 2nd-Orbit Screen: {info['name']} ===")
            print(
                f"orbit1: P={orb1.period:.2f} d, e={orb1.eccentricity:.3f}, a0={orb1.semi_major_axis:.3f} mas, TUWE={orb1.tuwe_orbit:.2f}"
            )
            print(
                f"orbit2: P={orb2.period:.2f} d, e={orb2.eccentricity:.3f}, a0={orb2.semi_major_axis:.3f} mas "
                f"(a0/err={orb2.significance:.1f}), dBIC_2nd={dbic_2nd:+.1f} -> {'candidate' if detected else 'none'}"
            )
            print(
                f"Original-position scan check: {scan_context['status']}; residual scores do not confirm a second orbit."
            )
        return 0

    if args.db is not None:
        cat = DiscoveryCatalog(args.db, data_dir=args.raw_dir)
        summary: dict[str, object] = {"db": str(args.db)}
        if args.ingest:
            ingested: dict[str, int] = {}
            for spec in args.ingest:
                if ":" not in spec:
                    raise ValueError(f"--ingest expects NICHE:DIR, got {spec!r}")
                niche, dir_str = spec.split(":", 1)
                ingested[niche] = cat.ingest_directory(niche, dir_str)
            summary["ingested"] = ingested
        if args.daemon:
            cfg = DaemonConfig(
                db_path=args.db,
                raw_dir=args.raw_dir,
                results_dir=args.out_dir or Path("results"),
                budget_seconds=args.budget_seconds,
                max_cycles=args.max_cycles,
                sleep_seconds=args.sleep_seconds,
                workers=args.workers,
                fetch_live_metadata=not args.no_live_metadata,
                writer_enabled=not args.no_writer,
                search_literature=args.search_literature,
                literature_cache=args.literature_cache,
                assessments_path=args.scholarly_assessments,
                catalog_priors_path=args.catalog_priors,
            )
            history = run_daemon(cfg)
            print(
                _dump_json(
                    {"daemon_cycles": len(history), "status_path": str(cfg.resolved_status_path), "history": history}
                )
            )
            return 0
        if args.cycle:
            summary["cycle"] = cat.cycle(
                budget_seconds=args.budget,
                limit=args.limit,
                workers=args.workers,
                md_path=args.report,
                json_path=args.json_out,
                plots_dir=args.plots_dir,
            )
            if args.status:
                cat_sum = cat.summary()
                if args.json:
                    summary["status"] = cat_sum
                    print(_dump_json(summary))
                else:
                    print(format_catalog_status(cat_sum))
            else:
                print(_dump_json(summary))
            return 0
        if args.harvest:
            summary["harvest"] = cat.harvest(limit=args.limit if args.limit is not None else 10, use_rv=True)
        if args.attach_stellar is not None:
            summary["attach_stellar"] = cat.attach_stellar_params(args.attach_stellar)
        if args.screen:
            t0 = time.perf_counter()
            screen_res: dict[str, Any] = dict(
                cat.screen(workers=args.workers, use_rv=True, check_triples=True, run_loto=True)
            )
            screen_res["elapsed_s"] = round(time.perf_counter() - t0, 3)
            summary["screen"] = screen_res
        if args.verify_nss:
            verified = cat.verify_unmodeled()
            summary["verify_nss"] = {str(k): v for k, v in verified.items()}
        if args.crossmatch_simbad:
            matched = cat.crossmatch_simbad()
            summary["crossmatch_simbad"] = {str(k): v for k, v in matched.items()}
        if args.score_eclipses is not None:
            models = json.loads(args.score_eclipses.read_text())
            if not isinstance(models, dict):
                raise ValueError("eclipse cache must be an object keyed by source ID")
            summary["eclipses"] = cat.score_eclipses(models)
        if args.sample_posteriors:
            summary["posteriors"] = cat.sample_posteriors(workers=args.workers)
        if args.score_rv_modes:
            summary["rv_modes"] = cat.score_rv_modes(force=args.refresh_rv_modes, **rv_options)
        if args.verify_all:
            cat_path = args.verify_catalogs
            if cat_path is None:
                default_cat = args.raw_dir / "verification_catalogs.json"
                if default_cat.exists():
                    cat_path = default_cat
            mw_path = args.multiwavelength
            if mw_path is None:
                default_mw = args.raw_dir / "multiwavelength.json"
                if default_mw.exists():
                    mw_path = default_mw
            summary["verify_all"] = cat.verify_all(
                catalogs_path=cat_path,
                multiwavelength_path=mw_path,
                live=(not args.no_live_metadata) and (cat_path is None or mw_path is None),
            )
        if args.assign_designations:
            assigned = cat.assign_designations()
            summary["designations"] = {str(k): v for k, v in assigned.items()}
        if args.name is not None:
            sid_str, custom_name = args.name
            summary["named"] = cat.set_custom_name(int(sid_str), custom_name)
        if args.designation is not None:
            sid_str, des_code = args.designation
            summary["designated"] = cat.set_custom_name(int(sid_str), designation=des_code, preserve_name=True)
        if args.verify_and_write is not None:
            cat_path = args.verify_catalogs or args.raw_dir / "verification_catalogs.json"
            mw_path = args.multiwavelength or args.raw_dir / "multiwavelength.json"
            summary["verification_pipeline"] = run_verification_pipeline(
                cat,
                args.verify_and_write,
                workers=args.workers,
                catalogs_path=cat_path if cat_path.is_file() else None,
                multiwavelength_path=mw_path if mw_path.is_file() else None,
                live=not args.no_live_metadata,
                search_literature=args.search_literature,
                literature_cache=args.literature_cache,
                assessments_path=args.scholarly_assessments,
                catalog_priors_path=args.catalog_priors,
            )
        if args.scholarly_review is not None:
            review = run_scholarly_review(
                cat,
                args.scholarly_review,
                cache_dir=args.literature_cache,
                live=args.search_literature,
                assessments_path=args.scholarly_assessments,
                catalog_priors_path=args.catalog_priors,
            )
            summary["scholarly"] = {"report": str(args.scholarly_review), "summary": review["summary"]}
        if args.report is not None or args.json_out is not None or args.plots_dir is not None:
            exported = cat.export_report(md_path=args.report, json_path=args.json_out, plots_dir=args.plots_dir)
            summary["export"] = exported["summary"]
        if args.export_paper is not None:
            cal_path = args.export_paper / "calibration.json"
            summary["paper_bundle"] = export_paper_bundle(
                cat,
                args.export_paper,
                calibration_path=cal_path if cal_path.exists() else None,
            )
        if args.export_submission is not None:
            cal_path = (
                (args.export_paper / "calibration.json")
                if args.export_paper is not None
                else Path("results/paper/calibration.json")
            )
            fu_path = args.raw_dir / "followup_audit.json"
            summary["submission_bundle"] = export_submission_bundle(
                cat,
                args.export_submission,
                calibration_path=cal_path if cal_path.exists() else None,
                followup_path=fu_path if fu_path.exists() else None,
            )
        if args.status:
            cat_sum = cat.summary()
            if args.json:
                summary["status"] = cat_sum
                print(_dump_json(summary))
            else:
                print(format_catalog_status(cat_sum))
        else:
            print(_dump_json(summary))
        return 0

    if args.fetch_hunt is not None:
        out_dir = args.out_dir or (args.raw_dir / f"hunt_{args.fetch_hunt}")
        candidates = fetch_and_hunt(
            args.fetch_hunt,
            out_dir,
            limit=args.limit if args.limit is not None else 10,
            max_period=args.max_period,
            min_period=astro_min_period,
            clip_sigma=args.clip_sigma,
            transit_clip_sigma=args.transit_clip_sigma,
        )
        if args.report is not None:
            atomic_write(
                args.report,
                format_hunt_markdown(candidates, title=f"Gaia DR4 Orbit Hunt ({args.fetch_hunt}): {out_dir}"),
            )
        if args.json:
            print(_dump_json([c.to_dict() for c in candidates]))
        else:
            print(format_hunt_report(candidates))
        return 0

    if args.hunt is not None:
        candidates = hunt_directory(
            args.hunt,
            use_rv=args.rv,
            m1_default=args.m1,
            max_period=args.max_period,
            min_period=astro_min_period,
            clip_sigma=args.clip_sigma,
            transit_clip_sigma=args.transit_clip_sigma,
        )
        if args.report is not None:
            atomic_write(
                args.report,
                format_hunt_markdown(candidates, title=f"Gaia DR4 Orbit Hunt: {args.hunt}"),
            )
        if args.json:
            print(_dump_json([c.to_dict() for c in candidates]))
        else:
            print(format_hunt_report(candidates))
        return 0

    if args.all:
        specs = [str(sid) for sid in list_local_sources(args.raw_dir)]
    else:
        specs = args.targets or list(DEFAULT_TARGETS)

    summaries = []
    for spec in specs:
        info = _resolve_target(spec)
        source_or_path = info.get("path") or info["source_id"]
        df = load_epoch_astrometry(source_or_path, raw_dir=args.raw_dir)

        max_period = args.max_period if args.max_period is not None else info["max_period"]
        df_rv = None
        if args.rv and info["source_id"] is not None:
            rv_path = args.raw_dir / f"{info['source_id']}.epoch_rv.csv"
            if rv_path.exists():
                df_rv = load_epoch_rv(rv_path)

        t0 = time.perf_counter()
        if df_rv is not None and len(df_rv) > 0:
            res: OrbitResult = fit_joint_orbit(
                df,
                df_rv,
                max_period=max_period,
                min_period=astro_min_period,
                clip_sigma=args.clip_sigma,
                transit_clip_sigma=args.transit_clip_sigma,
            )
        else:
            res = fit_orbit(
                df,
                max_period=max_period,
                min_period=astro_min_period,
                clip_sigma=args.clip_sigma,
                transit_clip_sigma=args.transit_clip_sigma,
            )
        elapsed_s = time.perf_counter() - t0

        m1 = args.m1 if args.m1 is not None else info["m1"]
        m1_err = args.m1_err if args.m1 is not None else 0.0

        pub = None
        pub_rms = None
        if not args.no_tap and info["source_id"] is not None:
            try:
                pub = fetch_published_orbit(int(info["source_id"]), table=str(info["table"]), where=str(info["where"]))
                pub_rms = published_orbit_residual(df, pub, clip_sigma=args.clip_sigma)
            except (GaiaServiceError, LookupError, OSError) as exc:
                if not args.json:
                    print(f"note: TAP lookup skipped ({exc})", file=sys.stderr)

        name = str(info["name"])
        sid = info["source_id"]
        label = f"{name} (Gaia DR4 {sid})" if sid is not None and str(sid) not in name else name
        if args.json:
            entry: dict[str, object] = {"target": spec, "label": label, "elapsed_s": elapsed_s, **res.to_dict()}
            if m1 is not None:
                m2, m2_err = res.companion_mass(float(m1), m1_err=m1_err)
                entry["companion_mass"] = m2
                entry["companion_mass_error"] = m2_err
            if pub is not None:
                _, max_pull = compare_with_published(res, pub)
                entry["max_pull_sigma"] = max_pull
                entry["published_rms_mas"] = pub_rms
            summaries.append(entry)
        else:
            _print_result(
                label,
                res,
                elapsed_s,
                m1=float(m1) if m1 is not None else None,
                m1_err=m1_err,
                pub=pub,
                pub_rms=pub_rms,
                table=str(info["table"]),
            )

    if args.json:
        print(_dump_json(summaries))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
