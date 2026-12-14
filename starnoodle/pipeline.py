"""Checkpoint verification, qualify evidence snapshots and dispatch local writing jobs."""

from __future__ import annotations

import hashlib
import json
import time
import uuid
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from typing import Any

from starnoodle.catalog import DiscoveryCatalog, _public_catalog_value, _utc_now
from starnoodle.evidence import assess_provenance, check_file_identity, digest
from starnoodle.gaia import load_epoch_astrometry
from starnoodle.integrity import atomic_write, software_manifest
from starnoodle.qualification import POLICY_SHA256, POLICY_VERSION, qualify_candidate
from starnoodle.solvers.validation import validate_orbit_prediction, validate_prediction_config
from starnoodle.writer import DEFAULT_AFFILIATION, DEFAULT_AUTHOR, dossier_sha256, render_dossier

Row = dict[str, Any]
_SCHEMA = """
CREATE TABLE IF NOT EXISTS prediction_checks (
 source_id INTEGER PRIMARY KEY REFERENCES targets(source_id),
 input_signature TEXT NOT NULL, result_json TEXT NOT NULL, checked_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS research_reviews (
 source_id INTEGER PRIMARY KEY REFERENCES targets(source_id),
 input_signature TEXT NOT NULL, review_json TEXT NOT NULL,
 dossier_sha256 TEXT, reviewed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS writer_jobs (
 dossier_sha256 TEXT PRIMARY KEY, source_id INTEGER NOT NULL REFERENCES targets(source_id),
 dossier_json TEXT NOT NULL, validation_signature TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','writing','written','error','superseded')),
 attempts INTEGER NOT NULL DEFAULT 0, lease_until REAL, lease_token TEXT,
 output_json TEXT, last_error TEXT, updated_at TEXT NOT NULL
);
"""
REFERENCES = [
    {
        "id": "gaia-dr4",
        "title": "Gaia DR4 archive documentation",
        "url": "https://gea.esac.esa.int/archive/documentation/GDR4/",
    },
    {
        "id": "blocked-cv",
        "title": "Cross-validation strategies for data with temporal, spatial, hierarchical, or phylogenetic structure",
        "url": "https://doi.org/10.1111/ecog.02881",
    },
    {"id": "aas-data", "title": "AAS Journals data guide", "url": "https://journals.aas.org/data-guide/"},
]


def _schema(catalog: DiscoveryCatalog) -> None:
    with catalog._connect() as conn:
        conn.executescript(_SCHEMA)


def _validation_signature(row: Row) -> str:
    path = row.get("astro_path")
    raw = hashlib.sha256(Path(path).read_bytes()).hexdigest() if path else None
    config = validate_prediction_config(acceleration=row.get("mode") == "triple")
    return digest({"raw": raw, "config": config, "software": _software()})


def _software() -> Row:
    return software_manifest()


def _producer() -> Row:
    root = Path(__file__).parent
    return {
        name: hashlib.sha256((root / name).read_bytes()).hexdigest()
        for name in (
            "writer.py",
            "pipeline.py",
            "qualification.py",
        )
    }


def _validate_job(row: Row) -> tuple[str, str, Row]:
    sid = str(row["source_id"])
    try:
        signature = _validation_signature(row)
        check_file_identity(row["astro_path"], sid)
        result = validate_orbit_prediction(
            load_epoch_astrometry(row["astro_path"]), acceleration=row["mode"] == "triple"
        )
        if signature != _validation_signature(row):
            raise ValueError("validation inputs changed during evaluation")
        return sid, signature, result
    except (OSError, ValueError, TypeError, KeyError, ArithmeticError, RuntimeError) as exc:
        return sid, "", {"status": "ERROR", "reason": type(exc).__name__, "folds": [], "pooled": None}


def _store_validation(catalog: DiscoveryCatalog, output: tuple[str, str, Row]) -> None:
    sid, signature, result = output
    with catalog._connect() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO prediction_checks VALUES (?, ?, ?, ?)",
            (sid, signature, json.dumps(result, allow_nan=False), _utc_now()),
        )


def evaluate_candidates(catalog: DiscoveryCatalog, *, workers: int = 4) -> Row:
    """Evaluate every screened row; only screening passes need the costly prediction test."""
    if type(workers) is not int or workers < 1:
        raise ValueError("workers must be a positive integer")
    _schema(catalog)
    rows = catalog.query_results()
    jobs = []
    cached = 0
    with catalog._connect() as conn:
        for row in rows:
            if not row["passed"]:
                continue
            old = conn.execute("SELECT * FROM prediction_checks WHERE source_id=?", (row["source_id"],)).fetchone()
            try:
                signature = _validation_signature(row)
            except (OSError, ValueError, TypeError):
                signature = None
            if old and signature == old["input_signature"] and json.loads(old["result_json"])["status"] != "ERROR":
                cached += 1
            else:
                jobs.append(row)
    if workers == 1:
        for row in jobs:
            _store_validation(catalog, _validate_job(row))
    elif jobs:
        with ProcessPoolExecutor(max_workers=min(workers, len(jobs))) as pool:
            for future in as_completed([pool.submit(_validate_job, row) for row in jobs]):
                _store_validation(catalog, future.result())
    counts = {"READY": 0, "BLOCKED": 0}
    # Refresh after fitting so changed catalog metadata cannot inherit an old decision.
    for row in catalog.query_results():
        sid = str(row["source_id"])
        provenance = assess_provenance(row)
        with catalog._connect() as conn:
            saved = conn.execute("SELECT * FROM prediction_checks WHERE source_id=?", (sid,)).fetchone()
        validation: Row = {
            "status": "UNAVAILABLE",
            "reason": "Primary screening did not pass.",
            "folds": [],
            "pooled": None,
        }
        validation_signature = ""
        if row["passed"] and saved:
            validation_signature = saved["input_signature"]
            try:
                current = _validation_signature(row) == validation_signature
            except (OSError, ValueError, TypeError):
                current = False
            validation = (
                json.loads(saved["result_json"])
                if current
                else {
                    "status": "ERROR",
                    "reason": "Prediction inputs are no longer current.",
                    "folds": [],
                    "pooled": None,
                }
            )
        candidate = _public_catalog_value(row)
        qualified = qualify_candidate(candidate, provenance=provenance, validation=validation)
        decision = {
            "source_id": sid,
            "primary_passed": row["passed"],
            "current": True,
            "qualification": qualified,
            "provenance": provenance,
            "validation": validation,
        }
        counts[qualified["status"]] += 1
        dossier = None
        key = None
        if qualified["status"] == "READY":
            dossier = {
                "schema_version": 1,
                "validation_signature": validation_signature,
                "producer": _producer(),
                "source_id": sid,
                "author": {"name": DEFAULT_AUTHOR, "affiliation": DEFAULT_AFFILIATION},
                "qualification": qualified,
                "candidate": candidate,
                "provenance": provenance,
                "validation": validation,
                "references": REFERENCES,
                "claim_scope": "Exploratory orbital-candidate research draft; not independent confirmation",
                "policy_version": POLICY_VERSION,
            }
            key = dossier_sha256(dossier)
        decision["dossier_sha256"] = key
        with catalog._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            conn.execute(
                "INSERT OR REPLACE INTO research_reviews VALUES (?, ?, ?, ?, ?)",
                (sid, digest(decision), json.dumps(decision, allow_nan=False), key, _utc_now()),
            )
            conn.execute(
                "UPDATE writer_jobs SET status='superseded', lease_token=NULL, lease_until=NULL, updated_at=? WHERE source_id=? AND dossier_sha256 IS NOT ? AND status!='superseded'",
                (_utc_now(), sid, key),
            )
            if dossier is not None:
                conn.execute(
                    "INSERT INTO writer_jobs(dossier_sha256,source_id,dossier_json,validation_signature,status,updated_at) VALUES (?, ?, ?, ?, 'pending', ?) ON CONFLICT(dossier_sha256) DO UPDATE SET status=CASE WHEN writer_jobs.status='superseded' THEN 'pending' ELSE writer_jobs.status END, validation_signature=excluded.validation_signature",
                    (key, sid, json.dumps(dossier, allow_nan=False), validation_signature, _utc_now()),
                )
    return {"evaluated": len(rows), "validation_computed": len(jobs), "validation_cached": cached, **counts}


def _job_current(catalog: DiscoveryCatalog, job: Row, *, row: Row | None = None) -> bool:
    if row is None:
        rows = catalog.query_results(source_id=int(job["source_id"]))
        row = next((r for r in rows if str(r["source_id"]) == str(job["source_id"])), None)
    if row is None or not row["passed"]:
        return False
    with catalog._connect() as conn:
        review = conn.execute(
            "SELECT dossier_sha256 FROM research_reviews WHERE source_id=?", (row["source_id"],)
        ).fetchone()
        prediction = conn.execute(
            "SELECT input_signature,result_json FROM prediction_checks WHERE source_id=?", (row["source_id"],)
        ).fetchone()
    if review is None or review["dossier_sha256"] != job["dossier_sha256"]:
        return False
    dossier = json.loads(job["dossier_json"])
    if (
        prediction is None
        or prediction["input_signature"] != job["validation_signature"]
        or digest(json.loads(prediction["result_json"])) != digest(dossier["validation"])
    ):
        return False
    if dossier["qualification"]["policy_sha256"] != POLICY_SHA256:
        return False
    try:
        sig = _validation_signature(row)
        if sig != job["validation_signature"]:
            return False
        dossier.update(
            candidate=_public_catalog_value(row),
            provenance=assess_provenance(row),
            producer=_producer(),
            validation_signature=sig,
        )
        return dossier_sha256(dossier) == job["dossier_sha256"]
    except (OSError, ValueError, TypeError, KeyError):
        return False


def dispatch_writer(
    catalog: DiscoveryCatalog, output_dir: str | Path, *, lease_seconds: float = 600, max_attempts: int = 3
) -> Row:
    """Lease each job once per call, recover expired workers and preserve historical drafts."""
    if not 0 < lease_seconds < 86400 or type(max_attempts) is not int or max_attempts < 1:
        raise ValueError("finite lease below one day and positive retry limit required")
    _schema(catalog)
    counts = {"written": 0, "reused": 0, "error": 0, "superseded": 0, "busy": 0, "exhausted": 0}
    with catalog._connect() as conn:
        keys = [
            r[0]
            for r in conn.execute(
                "SELECT dossier_sha256 FROM writer_jobs WHERE status!='superseded' ORDER BY source_id"
            )
        ]
    rows_by_sid = {str(r["source_id"]): r for r in catalog.query_results()} if keys else {}
    for key in keys:
        token = uuid.uuid4().hex
        with catalog._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            saved = conn.execute("SELECT * FROM writer_jobs WHERE dossier_sha256=?", (key,)).fetchone()
            if not saved or saved["status"] == "superseded":
                continue
            if saved["status"] == "writing" and (saved["lease_until"] or 0) > time.time():
                counts["busy"] += 1
                continue
            if saved["attempts"] >= max_attempts and saved["status"] != "written":
                if saved["status"] == "writing":
                    conn.execute(
                        "UPDATE writer_jobs SET status='error',last_error='Expired final lease',lease_until=NULL,lease_token=NULL,updated_at=? WHERE dossier_sha256=?",
                        (_utc_now(), key),
                    )
                counts["exhausted"] += 1
                continue
            job = dict(saved)
            conn.execute(
                "UPDATE writer_jobs SET status='writing', attempts=CASE WHEN status='written' THEN 1 ELSE attempts+1 END, lease_token=?, lease_until=?, updated_at=? WHERE dossier_sha256=?",
                (token, time.time() + lease_seconds, _utc_now(), key),
            )
        state, output, error = "superseded", None, None
        try:
            if _job_current(catalog, job, row=rows_by_sid.get(str(job["source_id"]))):
                dossier = json.loads(job["dossier_json"])
                output = render_dossier(
                    dossier,
                    Path(output_dir),
                    expected_sha256=key,
                    expected_source_id=str(job["source_id"]),
                    expected_policy=POLICY_SHA256,
                )
                state = "written" if _job_current(catalog, job) else "superseded"
        except (OSError, ValueError, TypeError, KeyError, RuntimeError) as exc:
            state, error = "error", type(exc).__name__
        with catalog._connect() as conn:
            updated = conn.execute(
                "UPDATE writer_jobs SET status=?, output_json=?, last_error=?, lease_until=NULL, lease_token=NULL, updated_at=? WHERE dossier_sha256=? AND lease_token=?",
                (state, json.dumps(output) if output else None, error, _utc_now(), key, token),
            ).rowcount
            if updated and state == "superseded":
                review = conn.execute(
                    "SELECT review_json FROM research_reviews WHERE source_id=? AND dossier_sha256=?",
                    (job["source_id"], key),
                ).fetchone()
                if review:
                    decision = json.loads(review[0])
                    decision.update(current=False, invalidation_reason="Evidence changed after qualification.")
                    conn.execute(
                        "UPDATE research_reviews SET review_json=?,input_signature=? WHERE source_id=? AND dossier_sha256=?",
                        (json.dumps(decision, allow_nan=False), digest(decision), job["source_id"], key),
                    )
        if updated:
            counts["reused" if state == "written" and output and output["reused"] else state] += 1
    return counts


def pipeline_report(catalog: DiscoveryCatalog) -> Row:
    _schema(catalog)
    with catalog._connect() as conn:
        rows = [json.loads(r[0]) for r in conn.execute("SELECT review_json FROM research_reviews ORDER BY source_id")]
        jobs = [
            {k: row[k] for k in ("source_id", "dossier_sha256", "status", "attempts", "last_error", "updated_at")}
            for row in conn.execute("SELECT * FROM writer_jobs ORDER BY source_id,updated_at")
        ]
    for job in jobs:
        job["source_id"] = str(job["source_id"])
    return {
        "schema_version": 1,
        "generated_at": _utc_now(),
        "scope": "Evidence snapshot, research drafts only; no submissions",
        "author": {"name": DEFAULT_AUTHOR, "affiliation": DEFAULT_AFFILIATION},
        "policy_version": POLICY_VERSION,
        "policy_sha256": POLICY_SHA256,
        "rows": rows,
        "writer_jobs": jobs,
    }


def write_pipeline_report(catalog: DiscoveryCatalog, path: str | Path) -> None:
    atomic_write(path, json.dumps(pipeline_report(catalog), indent=2, allow_nan=False) + "\n")


def run_verification_pipeline(
    catalog: DiscoveryCatalog,
    output_dir: str | Path,
    *,
    workers: int = 4,
    catalogs_path: str | Path | None = None,
    multiwavelength_path: str | Path | None = None,
    live: bool = False,
    search_literature: bool = False,
    literature_cache: Path | None = None,
    assessments_path: Path | None = None,
    catalog_priors_path: Path | None = None,
) -> Row:
    """Refresh evidence, evaluate every candidate and automatically write each qualified draft."""
    if type(workers) is not int or workers < 1:
        raise ValueError("workers must be a positive integer")
    from starnoodle.scholarly import run_scholarly_review

    verification = catalog.verify_all(catalogs_path=catalogs_path, multiwavelength_path=multiwavelength_path, live=live)
    evaluation = evaluate_candidates(catalog, workers=workers)
    writing = dispatch_writer(catalog, output_dir)
    dest = Path(output_dir)
    write_pipeline_report(catalog, dest / "pipeline.json")
    scholarly_path = dest / "scholarly-review.json"
    scholarly = run_scholarly_review(
        catalog,
        scholarly_path,
        cache_dir=literature_cache,
        live=search_literature,
        assessments_path=assessments_path,
        catalog_priors_path=catalog_priors_path,
    )
    return {
        "scholarly": {"report": str(scholarly_path), "summary": scholarly["summary"]},
        "verification": verification,
        "evaluation": evaluation,
        "writer": writing,
        "report": str(dest / "pipeline.json"),
    }


def current_draft_dossier(catalog: DiscoveryCatalog, row: Row) -> Row | None:
    """Return only the current, written and intact snapshot of this exact fit."""
    from starnoodle.writer import verify_written_dossier

    sid = str(row["source_id"])
    with catalog._connect() as conn:
        if not conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='research_reviews'").fetchone():
            return None
        saved = conn.execute(
            """SELECT w.*, r.review_json, r.input_signature AS review_hash
               FROM research_reviews r JOIN writer_jobs w
               ON r.source_id=w.source_id AND r.dossier_sha256=w.dossier_sha256
               WHERE r.source_id=? AND w.status='written'""",
            (sid,),
        ).fetchone()
    if saved is None:
        return None
    try:
        job = dict(saved)
        review = json.loads(job["review_json"])
        dossier = json.loads(job["dossier_json"])
        output = json.loads(job["output_json"])
        if not all(isinstance(value, dict) for value in (review, dossier, output)):
            return None
        key = job["dossier_sha256"]
        if (
            digest(review) != job["review_hash"]
            or review["current"] is not True
            or review["primary_passed"] is not True
            or review["source_id"] != sid
            or review["dossier_sha256"] != key
            or dossier_sha256(dossier) != key
            or any(digest(review[k]) != digest(dossier[k]) for k in ("qualification", "provenance", "validation"))
            or digest(dossier["candidate"]) != digest(_public_catalog_value(row))
            or not _job_current(catalog, job, row=row)
        ):
            return None
        verify_written_dossier(dossier, output, expected_source_id=sid, expected_policy=POLICY_SHA256)
        return dossier
    except (OSError, ValueError, TypeError, KeyError, OverflowError):
        return None
