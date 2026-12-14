"""Regression unit tests for engine hardening, concurrency, atomicity, verification, and CLI guards."""

from __future__ import annotations

import contextlib
import gzip
import io
import json
import math
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest import mock

import numpy as np
import pandas as pd
from astropy.io.votable import parse as parse_votable
from astropy.table import Table

from starnoodle import (
    DiscoveryCatalog,
    RVOrbitResult,
    benchmark,
    catalog,
    cli,
    daemon,
    evidence,
    export,
    hunt,
    integrity,
    literature,
    pipeline,
    plots,
    residual_calibration,
    rv_calibration,
    verify,
)
from tests.unit.test_qualification import qualification_inputs
from tests.unit.test_verify_engine import _dummy_result


def _rv_result_dict() -> dict[str, object]:
    return RVOrbitResult(
        period=120.0,
        period_error=0.5,
        eccentricity=0.2,
        eccentricity_error=0.01,
        t_periastron=10.0,
        t_periastron_error=0.3,
        arg_periastron=45.0,
        arg_periastron_error=2.0,
        semi_amplitude_kms=25.0,
        semi_amplitude_kms_error=1.0,
        gamma_kms=-5.0,
        gamma_kms_error=0.2,
        mass_function_spec=0.18,
        mass_function_spec_error=0.02,
        rv_rms_kms=0.6,
        rv_jitter_kms=0.1,
        n_rv=18,
        n_rv_total=18,
        rv_dbic_vs_const=80.0,
        alias_dbic=25.0,
        n_cycles=4.0,
        max_phase_gap=0.15,
    ).to_dict()


class CatalogConcurrencyAndCorrectnessTests(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.db = DiscoveryCatalog(self.root / "catalog.db", data_dir=self.root)

    def test_screen_releases_sqlite_connection_before_spawning_workers(self) -> None:
        for sid in (101, 102):
            (self.root / f"{sid}.epoch_astrometry.csv").write_text(f"source_id\n{sid}\n", encoding="utf-8")
        self.db.ingest_directory("fork_test", self.root)

        active_conns = 0
        conns_at_worker_entry: list[int] = []
        orig_connect = self.db._connect

        @contextlib.contextmanager
        def tracked_connect():
            nonlocal active_conns
            active_conns += 1
            try:
                with orig_connect() as conn:
                    yield conn
            finally:
                active_conns -= 1

        def fake_screen_jobs(jobs, workers):
            conns_at_worker_entry.append(active_conns)
            for job in jobs:
                yield {
                    "source_id": job["source_id"],
                    "mode": "astro",
                    "passed": 1,
                    "tier": "VERIFIED",
                    "classification": "stellar_or_wd_binary",
                    "rv_confirmed": 0,
                    "loto_max_sigma": None,
                    "loto_max_dp_rel": None,
                    "loto_max_de": None,
                    "sb1_metadata_json": None,
                    "dilution_ratio": None,
                    "m2_dyn_msun": None,
                    "residual_2nd_dbic": None,
                    "result_json": json.dumps({"period": 150.0}),
                    "reasons_json": "[]",
                    "data_signature": job["data_signature"],
                    "fit_attempts": 1,
                    "failed": False,
                }

        with (
            mock.patch.object(self.db, "_connect", side_effect=tracked_connect),
            mock.patch.object(catalog, "_screen_jobs", side_effect=fake_screen_jobs),
        ):
            res = self.db.screen(workers=2)

        self.assertEqual(conns_at_worker_entry, [0])
        self.assertEqual(active_conns, 0)
        self.assertEqual(res["fitted"], 2)
        self.assertEqual(res["passed"], 2)

    def test_query_results_computes_software_manifest_once_per_call(self) -> None:
        software = integrity.software_manifest()
        with self.db._connect() as conn:
            for sid in range(1, 6):
                astro = self.root / f"{sid}.epoch_astrometry.csv"
                rv = self.root / f"{sid}.epoch_rv.csv"
                astro.write_text(f"source_id\n{sid}\n", encoding="utf-8")
                rv.write_text(f"source_id\n{sid}\n", encoding="utf-8")
                astro_hash = integrity.file_hash(astro)
                rv_hash = integrity.file_hash(rv)
                conn.execute(
                    """
                    INSERT INTO targets(source_id, niche, astro_path, rv_path, astro_status, rv_status, updated_at)
                    VALUES (?, 'perf', ?, ?, 'ready', 'ready', '2026-12-14T00:00:00Z')
                    """,
                    (sid, str(astro), str(rv)),
                )
                conn.execute(
                    """
                    INSERT INTO fits(source_id, mode, passed, tier, result_json, reasons_json, data_signature, fitted_at)
                    VALUES (?, 'astro', 1, 'VERIFIED', '{"period": 120.0}', '[]', 'sig', '2026-12-14T00:00:00Z')
                    """,
                    (sid,),
                )
                conn.execute(
                    "INSERT INTO eclipse_results VALUES (?, 'esig', ?, '2026-12-14T00:00:00Z')",
                    (sid, json.dumps({"status": "scored", "software": software, "raw_sha256": astro_hash})),
                )
                conn.execute(
                    "INSERT INTO rv_mode_results VALUES (?, 'rsig', ?, 1, '2026-12-14T00:00:00Z')",
                    (sid, json.dumps({"status": "scored", "software": software, "raw_sha256": rv_hash})),
                )

        with mock.patch.object(catalog, "software_manifest", wraps=catalog.software_manifest) as spy:
            rows = self.db.query_results()
        self.assertEqual(len(rows), 5)
        self.assertEqual(spy.call_count, 1)
        self.assertTrue(all(r["eclipse_motion"]["status"] == "scored" for r in rows))
        self.assertTrue(all(r["rv_modes"]["status"] == "scored" for r in rows))

    def test_verify_all_and_assign_designations_never_nest_connections(self) -> None:
        for sid in (201, 202):
            (self.root / f"{sid}.epoch_astrometry.csv").write_text(f"source_id\n{sid}\n", encoding="utf-8")
        self.db.ingest_directory("nest", self.root)
        with self.db._connect() as conn:
            for sid in (201, 202):
                conn.execute(
                    """
                    INSERT INTO fits(source_id, mode, passed, tier, result_json, reasons_json, data_signature, fitted_at)
                    VALUES (?, 'astro', 1, 'GOLD', ?, '[]', 'sig', '2026-12-14T00:00:00Z')
                    """,
                    (sid, json.dumps({"period": 100.0 + sid, "dbic_vs_jerk": 100.0})),
                )

        active = 0
        max_depth = 0
        orig_connect = self.db._connect

        @contextlib.contextmanager
        def tracked_connect():
            nonlocal active, max_depth
            active += 1
            max_depth = max(max_depth, active)
            try:
                with orig_connect() as conn:
                    yield conn
            finally:
                active -= 1

        report = verify.VerificationReport(
            "PASS", 1, 0, 0, [verify.VerificationCheck("c", "C", "PASS", 1.0, "1", "ok")]
        )
        with (
            mock.patch.object(self.db, "_connect", side_effect=tracked_connect),
            mock.patch.object(catalog, "_result_from_dict"),
            mock.patch.object(catalog.gaia, "load_epoch_astrometry"),
            mock.patch.object(catalog, "verify_discovery", return_value=report),
        ):
            v_res = self.db.verify_all()
            assigned = self.db.assign_designations()

        self.assertEqual(max_depth, 1)
        self.assertEqual(v_res["counts"]["PASS"], 2)
        self.assertEqual(set(assigned.values()), {"BH-001", "BH-002"})

    def test_verify_all_marks_superseded_when_fit_changes_concurrently(self) -> None:
        (self.root / "301.epoch_astrometry.csv").write_text("source_id\n301\n", encoding="utf-8")
        self.db.ingest_directory("race", self.root)
        with self.db._connect() as conn:
            conn.execute(
                """
                INSERT INTO fits(source_id, mode, passed, tier, result_json, reasons_json, data_signature, fitted_at)
                VALUES (301, 'astro', 1, 'GOLD', '{"period": 100.0}', '[]', 'sig', '2026-12-14T00:00:00Z')
                """
            )

        def mutate_during_verify(*_args, **_kwargs):
            with self.db._connect() as conn:
                conn.execute("UPDATE fits SET result_json = '{\"period\": 999.0}' WHERE source_id = 301")
            return verify.VerificationReport("PASS", 1, 0, 0, [])

        with (
            mock.patch.object(catalog, "_result_from_dict"),
            mock.patch.object(catalog.gaia, "load_epoch_astrometry"),
            mock.patch.object(catalog, "verify_discovery", side_effect=mutate_during_verify),
        ):
            res = self.db.verify_all()
        self.assertEqual(res["counts"].get("SUPERSEDED"), 1)
        self.assertEqual(res["verified"], 0)

    def test_export_report_queued_excludes_unavailable_and_screened_rv_only(self) -> None:
        with self.db._connect() as conn:
            conn.executemany(
                """
                INSERT INTO targets(source_id, niche, astro_status, rv_status, updated_at)
                VALUES (?, 'mixed', ?, ?, '2026-12-14T00:00:00Z')
                """,
                [
                    (1, "ready", "pending"),
                    (2, "unavailable", "unavailable"),
                    (3, "pending", "ready"),
                    (4, "pending", "pending"),
                ],
            )
            conn.execute(
                """
                INSERT INTO fits(source_id, mode, passed, tier, result_json, reasons_json, data_signature, fitted_at)
                VALUES (1, 'astro', 1, 'VERIFIED', '{"period": 100.0, "period_error": 0.1, "eccentricity": 0.1}', '[]', 's1', '2026-12-14T00:00:00Z')
                """
            )
            conn.execute(
                """
                INSERT INTO fits(source_id, mode, passed, tier, result_json, reasons_json, data_signature, fitted_at)
                VALUES (3, 'rv_only', 1, 'VERIFIED', ?, '[]', 's3', '2026-12-14T00:00:00Z')
                """,
                (json.dumps(_rv_result_dict()),),
            )

        json_path = self.root / "discoveries.json"
        md_path = self.root / "discoveries.md"
        payload = self.db.export_report(md_path=md_path, json_path=json_path)
        self.assertEqual(payload["summary"]["screened"], 2)
        self.assertEqual(payload["summary"]["queued"], {"mixed": 1})
        exported = json.loads(json_path.read_text(encoding="utf-8"))
        self.assertEqual(exported["summary"]["queued"], {"mixed": 1})

    def test_rv_only_result_from_dict_and_astro_path_do_not_crash_verify_or_export(self) -> None:
        rv_dict = _rv_result_dict()
        reconstructed = catalog._result_from_dict("rv_only", rv_dict)
        self.assertIsInstance(reconstructed, RVOrbitResult)
        self.assertEqual(reconstructed.period, 120.0)
        with self.assertRaises(ValueError):
            catalog._result_from_dict("unknown_mode", {})

        astro = self.root / "401.epoch_astrometry.csv"
        astro.write_text("source_id\n401\n", encoding="utf-8")
        with self.db._connect() as conn:
            conn.execute(
                """
                INSERT INTO targets(source_id, niche, astro_path, astro_status, rv_status, updated_at)
                VALUES (401, 'rv_niche', ?, 'ready', 'ready', '2026-12-14T00:00:00Z')
                """,
                (str(astro),),
            )
            conn.execute(
                """
                INSERT INTO fits(source_id, mode, passed, tier, result_json, reasons_json, data_signature, fitted_at)
                VALUES (401, 'rv_only', 1, 'VERIFIED', ?, '[]', 's401', '2026-12-14T00:00:00Z')
                """,
                (json.dumps(rv_dict),),
            )

        v_res = self.db.verify_all()
        self.assertEqual(v_res["counts"]["ERROR"], 1)
        saved = self.db.query_results(source_id=401)[0]
        self.assertEqual(saved["verification"]["error_type"], "ValueError")

        plots_dir = self.root / "plots"
        exported = self.db.export_report(plots_dir=plots_dir)
        self.assertEqual(exported["summary"]["passed"], 1)
        self.assertEqual(list(plots_dir.glob("*.svg")), [])

    def test_pipeline_avoids_redundant_full_catalog_queries_in_job_current(self) -> None:
        row, prov, validation = qualification_inputs()
        sid = row["source_id"]
        with self.db._connect() as conn:
            conn.execute(
                "INSERT INTO targets(source_id, niche, updated_at) VALUES (?, 'pipe', '2026-12-14T00:00:00Z')", (sid,)
            )

        with (
            mock.patch.object(self.db, "query_results", return_value=[row]) as query_mock,
            mock.patch.object(pipeline, "assess_provenance", return_value=prov),
            mock.patch.object(pipeline, "_validation_signature", return_value="1" * 64),
            mock.patch.object(pipeline, "_validate_job", return_value=(sid, "1" * 64, validation)),
        ):
            self.assertEqual(pipeline.evaluate_candidates(self.db, workers=1)["READY"], 1)
            query_mock.reset_mock()
            self.assertEqual(pipeline.dispatch_writer(self.db, self.root / "drafts")["written"], 1)
            # One batch query before loop + one single-source post-render check.
            self.assertEqual(query_mock.call_count, 2)
            self.assertEqual(query_mock.call_args_list[0].kwargs, {})
            self.assertEqual(query_mock.call_args_list[1].kwargs, {"source_id": int(sid)})

            query_mock.reset_mock()
            dossier = pipeline.current_draft_dossier(self.db, row)
            self.assertIsNotNone(dossier)
            query_mock.assert_not_called()


class EngineSafetyAndHygieneTests(unittest.TestCase):
    def test_export_dark_sigma_none_yields_nan_and_strict_json_atomic_writes(self) -> None:
        row = {
            "source_id": 5001,
            "tier": "VERIFIED",
            "mode": "astro",
            "period": 200.0,
            "eccentricity": 0.2,
            "verification": {
                "overall_status": "PASS",
                "coverage_status": "COMPLETE",
                "n_pass": 1,
                "n_warn": 0,
                "n_fail": 0,
                "checks": [],
                "dark_exclusion": {"dark_sigma_single": None, "dark_sigma_binary": None},
            },
        }
        table = export.build_astropy_table([row])
        self.assertTrue(np.isnan(table["dark_sigma_single"][0]))
        self.assertTrue(np.isnan(table["dark_sigma_binary"][0]))

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cat = DiscoveryCatalog(root / "exp.db", data_dir=root)
            with cat._connect() as conn:
                conn.execute(
                    "INSERT INTO targets(source_id, niche, updated_at) VALUES (5001, 'test', '2026-12-14T00:00:00Z')"
                )
                conn.execute(
                    """
                    INSERT INTO fits(source_id, mode, passed, tier, result_json, reasons_json, data_signature, fitted_at, verification_json)
                    VALUES (5001, 'astro', 1, 'VERIFIED', '{"period": 200.0, "eccentricity": 0.2}', '[]', 's', '2026-12-14T00:00:00Z', ?)
                    """,
                    (json.dumps(row["verification"]),),
                )
            out_dir = root / "paper"
            paths = export.export_paper_bundle(cat, out_dir)
            self.assertEqual(len(Table.read(paths["ecsv"], format="ascii.ecsv")), 1)
            self.assertEqual(len(parse_votable(paths["votable"]).get_first_table().to_table()), 1)
            prov_text = Path(paths["provenance"]).read_text(encoding="utf-8")
            self.assertNotIn("NaN", prov_text)
            self.assertNotIn("Infinity", prov_text)

            # Verify atomic_write_bytes preserves previous file on replace failure.
            target = root / "bin.dat"
            target.write_bytes(b"old")
            with mock.patch.object(Path, "replace", side_effect=OSError("disk full")), self.assertRaises(OSError):
                integrity.atomic_write_bytes(target, b"new")
            self.assertEqual(target.read_bytes(), b"old")
            self.assertEqual(list(root.glob(".bin.dat-*")), [])

    def test_sanitize_json_and_benchmark_strict_json_write(self) -> None:
        cleaned = integrity.sanitize_json({"a": float("nan"), "b": [float("inf"), -float("inf"), 1.5]})
        self.assertEqual(cleaned, {"a": None, "b": [None, None, 1.5]})
        self.assertEqual(json.loads(json.dumps(cleaned, allow_nan=False)), cleaned)

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "1457486023639239296.epoch_astrometry.csv").write_text("source_id\n1457486023639239296\n")
            out = root / "cal.json"
            with (
                mock.patch.object(benchmark, "load_epoch_astrometry", return_value=pd.DataFrame({"t": [0.0]})),
                mock.patch.object(benchmark, "transit_normal_points", return_value=pd.DataFrame({"err": [0.05]})),
                mock.patch.object(benchmark, "_run_null_trial", return_value={"null_class": "x", "passed": False}),
                mock.patch.object(
                    benchmark,
                    "_run_injection_trial",
                    return_value={"period": 100.0, "ecc": 0.2, "snr": 6.0, "recovered": True},
                ),
                mock.patch.object(benchmark, "run_adversarial_stress_test", return_value={}),
                mock.patch.object(
                    benchmark,
                    "run_benchmark_validation",
                    return_value=[{"max_pull_sigma": float("nan"), "verification_status": "PASS"}],
                ),
            ):
                benchmark.run_calibration(
                    raw_dir=root,
                    n_null_per_class=1,
                    periods=(100.0,),
                    eccs=(0.2,),
                    snrs=(6.0,),
                    n_inj_seeds=1,
                    workers=1,
                    run_nss_tap=False,
                    out_path=out,
                )
            text = out.read_text(encoding="utf-8")
            self.assertNotIn("NaN", text)
            decoded = json.loads(text)
            self.assertIsNone(decoded["benchmarks"][0]["max_pull_sigma"])

    def test_atomic_writes_in_plots_pipeline_and_calibration_mains(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cat = DiscoveryCatalog(root / "p.db", data_dir=root)
            with mock.patch.object(pipeline, "atomic_write", wraps=integrity.atomic_write) as spy_pipe:
                pipeline.write_pipeline_report(cat, root / "pipe.json")
            spy_pipe.assert_called_once()
            self.assertTrue((root / "pipe.json").is_file())

            with (
                mock.patch.object(plots, "render_discovery_svg", return_value="<svg/>"),
                mock.patch.object(plots, "atomic_write", wraps=integrity.atomic_write) as spy_plot,
            ):
                plots.save_discovery_svg(pd.DataFrame(), _dummy_result(), root / "plot.svg", source_id=1)
            spy_plot.assert_called_once()
            self.assertEqual((root / "plot.svg").read_text(encoding="utf-8"), "<svg/>")

            out_res = root / "res.json"
            with (
                mock.patch("sys.argv", ["residual_calibration", str(root), str(out_res)]),
                mock.patch.object(residual_calibration, "run_trials", return_value={"trials": []}),
                mock.patch.object(residual_calibration, "summarize", return_value={"ok": True}),
                mock.patch.object(residual_calibration, "atomic_write", wraps=integrity.atomic_write) as spy_rc,
            ):
                residual_calibration.main()
            spy_rc.assert_called_once()
            self.assertTrue(out_res.is_file())

            plan_path = root / "plan.json"
            plan_path.write_text("{}", encoding="utf-8")
            out_rv = root / "rv_cal"
            with (
                mock.patch("sys.argv", ["rv_calibration", str(root), str(plan_path), str(out_rv)]),
                mock.patch.object(rv_calibration, "run", return_value=([], {"ok": True})),
                mock.patch.object(rv_calibration, "summarize", return_value={}),
                mock.patch.object(rv_calibration, "atomic_write", wraps=integrity.atomic_write) as spy_rva,
                mock.patch.object(rv_calibration, "atomic_write_bytes", wraps=integrity.atomic_write_bytes) as spy_rvb,
            ):
                rv_calibration.main()
            self.assertEqual(spy_rva.call_count, 2)
            spy_rvb.assert_called_once()
            self.assertEqual(json.loads(gzip.decompress((out_rv / "calibration.json.gz").read_bytes()))["trials"], [])

    def test_verify_scan_law_alias_fail_closed_and_oos_cv_incomplete_coverage(self) -> None:
        for bad_gap in (None, float("nan"), float("inf"), True):
            with self.subTest(phase_gap=bad_gap):
                chk = verify.check_scan_law_alias(215.12, bad_gap)  # type: ignore[arg-type]
                self.assertEqual(chk.status, "WARN")
                self.assertIsNone(chk.metrics["max_phase_gap"])
                self.assertEqual(chk.metrics["coverage_status"], "INCOMPLETE")

        strict_fail = verify.check_scan_law_alias(63.02, None)
        self.assertEqual(strict_fail.status, "FAIL")
        self.assertEqual(strict_fail.metrics["coverage_status"], "INCOMPLETE")

        dt_small = pd.DataFrame({"t": np.linspace(0.0, 2.0, 12)})
        oos = verify.check_oos_cv(dt_small, _dummy_result())
        self.assertEqual(oos.status, "WARN")
        self.assertEqual(oos.metrics["n_transits"], 12)
        self.assertEqual(oos.metrics["coverage_status"], "INCOMPLETE")

    def test_hunt_rejects_bool_and_nonfinite_m1_and_ipd_metadata(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for idx, (m1_val, ipd_val) in enumerate(
                [(True, True), (float("nan"), float("nan")), (float("inf"), float("inf")), (1.4, 0.02)], start=1
            ):
                p = root / f"{idx}.epoch_astrometry.csv"
                p.write_text(f"source_id\n{idx}\n", encoding="utf-8")
                with (
                    mock.patch.object(hunt, "validate_epoch_file"),
                    mock.patch.object(hunt, "load_epoch_astrometry", return_value=pd.DataFrame({"t": [0.0]})),
                    mock.patch.object(hunt, "fit_orbit", return_value=_dummy_result()),
                    mock.patch.object(hunt, "vet_orbit", return_value=(True, ())),
                    mock.patch.object(
                        hunt,
                        "_load_manifest",
                        return_value={idx: {"m1": m1_val, "ipd_gof_harmonic_amplitude": ipd_val}},
                    ),
                ):
                    cands = hunt.hunt_directory(root, m1_default=0.95, check_triples=False, run_loto=False)
                cand = next(c for c in cands if c.source_id == idx)
                self.assertTrue(cand.passed)
                self.assertEqual(cand.tier, "GOLD")
                if idx < 4:
                    self.assertEqual(cand.m1, 0.95)
                    self.assertTrue(math.isfinite(cand.m1))
                else:
                    self.assertEqual(cand.m1, 1.4)

    def test_evidence_rejects_header_only_csv_and_deduplicates_helpers(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            header_only = root / "1.epoch_astrometry.csv"
            header_only.write_text("source_id,transit_id\n", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "no data rows"):
                evidence.check_file_identity(header_only, "1")

            comment_header = root / "2.epoch_astrometry.csv"
            comment_header.write_text("# header comment\nsource_id\n", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "no data rows"):
                evidence.check_file_identity(comment_header, "2")

        sample = {"x": float("nan"), "y": [1, 2, 3]}
        self.assertEqual(evidence.digest(sample), integrity.fingerprint(sample))
        self.assertEqual(evidence.source_hashes(), integrity.software_manifest()["sources"])

    def test_daemon_caps_history_to_200_and_records_exception_message(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            status_path = root / "status.json"
            cfg = daemon.DaemonConfig(
                db_path=root / "d.db",
                raw_dir=root,
                results_dir=root,
                budget_seconds=0.0,
                max_cycles=205,
                sleep_seconds=0.0,
                workers=1,
                fetch_live_metadata=False,
                status_path=status_path,
                writer_enabled=False,
            )
            with mock.patch.object(
                daemon, "run_daemon_cycle", side_effect=lambda _cat, _cfg, cycle_index: {"cycle": cycle_index}
            ):
                history = daemon.run_daemon(cfg)
            self.assertEqual(len(history), 200)
            self.assertEqual(history[0]["cycle"], 6)
            self.assertEqual(history[-1]["cycle"], 205)

            cfg_err = daemon.DaemonConfig(
                db_path=root / "err.db",
                raw_dir=root,
                results_dir=root,
                budget_seconds=0.0,
                max_cycles=1,
                sleep_seconds=0.0,
                workers=1,
                fetch_live_metadata=False,
                status_path=root / "err_status.json",
                writer_enabled=False,
            )
            with mock.patch.object(daemon, "run_daemon_cycle", side_effect=RuntimeError("disk full")):
                daemon.run_daemon(cfg_err)
            hb = json.loads((root / "err_status.json").read_text(encoding="utf-8"))
            self.assertEqual(hb["last_error"], "RuntimeError: disk full")

    def test_literature_fetch_does_not_hold_lock_during_http_or_block_other_providers(self) -> None:
        entered_arxiv = threading.Event()
        release_arxiv = threading.Event()
        crossref_done = threading.Event()

        def fake_http_fetch(request, *, timeout, retries, backoff, label):
            self.assertFalse(literature._LOCK.locked())
            if label == "arxiv":
                entered_arxiv.set()
                self.assertTrue(release_arxiv.wait(5.0))
                return b"arxiv-ok"
            crossref_done.set()
            return b"crossref-ok"

        with (
            mock.patch.dict(literature._NEXT, {}, clear=True),
            mock.patch.object(literature, "http_fetch", side_effect=fake_http_fetch),
            ThreadPoolExecutor(max_workers=2) as pool,
        ):
            fut_arxiv = pool.submit(literature._fetch, "arxiv", "https://example.org/a", "", 20.0)
            try:
                self.assertTrue(entered_arxiv.wait(5.0))
                fut_crossref = pool.submit(literature._fetch, "crossref", "https://example.org/c", "", 20.0)
                self.assertTrue(crossref_done.wait(5.0))
                self.assertEqual(fut_crossref.result(timeout=5.0), b"crossref-ok")
            finally:
                release_arxiv.set()
            self.assertEqual(fut_arxiv.result(timeout=5.0), b"arxiv-ok")

        # Same-provider calls still honor rate-limit interval outside lock.
        sleeps: list[float] = []
        with (
            mock.patch.dict(literature._NEXT, {}, clear=True),
            mock.patch.object(literature.time, "monotonic", side_effect=[100.0, 100.2]),
            mock.patch.object(literature.time, "sleep", side_effect=sleeps.append),
            mock.patch.object(literature, "http_fetch", return_value=b"ok"),
        ):
            literature._fetch("crossref", "https://example.org/1", "", 20.0)
            literature._fetch("crossref", "https://example.org/2", "", 20.0)
        self.assertEqual(len(sleeps), 1)
        self.assertAlmostEqual(sleeps[0], 0.8, places=6)

    def test_user_visible_typos_fixed(self) -> None:
        self.assertNotIn("SVG SVG", plots.__doc__ or "")
        help_text = cli.build_parser().format_help()
        self.assertIn("10-pillar", help_text)
        self.assertNotIn("7-pillar", help_text)
        self.assertIn("AASTeX 7.0.2", export.__doc__ or "")
        self.assertNotIn("6.31", export.__doc__ or "")
        tex = export.render_aastex_table([])
        self.assertIn("AASTeX 7.0.2", tex)
        self.assertNotIn("6.31", tex)


class CliErgonomicsTests(unittest.TestCase):
    def test_all_db_dependent_flags_require_db_without_running_default_fits(self) -> None:
        cases = (
            ["--status"],
            ["--verify-all"],
            ["--export-paper"],
            ["--export-paper", "out/paper"],
            ["--export-submission"],
            ["--ingest", "niche:dir"],
            ["--harvest"],
            ["--screen"],
            ["--verify-nss"],
            ["--crossmatch-simbad"],
            ["--cycle"],
            ["--attach-stellar", "stellar.json"],
            ["--sample-posteriors"],
            ["--assign-designations"],
            ["--name", "123", "Alpha"],
            ["--designation", "123", "BH-001"],
            ["--daemon"],
            ["--daemon", "--no-writer"],
            ["--json-out", "out.json"],
            ["--plots-dir", "plots"],
        )
        with (
            mock.patch.object(cli, "DiscoveryCatalog", side_effect=AssertionError("should not open db")),
            mock.patch.object(cli, "fit_orbit", side_effect=AssertionError("should not run default fit")),
        ):
            for argv in cases:
                with self.subTest(argv=argv), contextlib.redirect_stderr(io.StringIO()) as err:
                    with self.assertRaises(SystemExit) as caught:
                        cli.main(argv)
                    self.assertEqual(caught.exception.code, 2)
                    self.assertIn("requires --db", err.getvalue())

    def test_export_paper_optional_default_path_and_explicit_path(self) -> None:
        fake_cat = mock.Mock(spec=DiscoveryCatalog)
        with (
            mock.patch.object(cli, "DiscoveryCatalog", return_value=fake_cat),
            mock.patch.object(cli, "export_paper_bundle", return_value={"ok": True}) as exp_mock,
            contextlib.redirect_stdout(io.StringIO()),
        ):
            self.assertEqual(cli.main(["--db", "catalog.db", "--export-paper"]), 0)
            self.assertEqual(exp_mock.call_args.args[1], Path("results/paper"))

            exp_mock.reset_mock()
            self.assertEqual(cli.main(["--db", "catalog.db", "--export-paper", "custom/paper"]), 0)
            self.assertEqual(exp_mock.call_args.args[1], Path("custom/paper"))

    def test_cycle_honors_explicit_limit_10_and_mode_defaults(self) -> None:
        fake_cat = mock.Mock(spec=DiscoveryCatalog)
        fake_cat.cycle.return_value = {"harvest": {}}
        fake_cat.harvest.return_value = {"astro_fetched": 0}
        with (
            mock.patch.object(cli, "DiscoveryCatalog", return_value=fake_cat),
            contextlib.redirect_stdout(io.StringIO()),
        ):
            self.assertEqual(cli.main(["--db", "catalog.db", "--cycle", "--limit", "10"]), 0)
            self.assertEqual(fake_cat.cycle.call_args.kwargs["limit"], 10)

            fake_cat.cycle.reset_mock()
            self.assertEqual(cli.main(["--db", "catalog.db", "--cycle"]), 0)
            self.assertIsNone(fake_cat.cycle.call_args.kwargs["limit"])

            self.assertEqual(cli.main(["--db", "catalog.db", "--harvest"]), 0)
            self.assertEqual(fake_cat.harvest.call_args.kwargs["limit"], 10)


if __name__ == "__main__":
    unittest.main()
