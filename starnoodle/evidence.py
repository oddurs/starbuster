"""Content-bound verification evidence and exact observation checks."""

from __future__ import annotations

import csv
import hashlib
import json
import math
from pathlib import Path
from typing import Any, cast

from starnoodle.gaia import load_epoch_astrometry, load_epoch_rv
from starnoodle.integrity import fit_is_current, posterior_signature, software_manifest
from starnoodle.solvers.astrometry import ObservationMask, _restore_observations

Row = dict[str, Any]


def digest(value: Any) -> str:
    """Hash scientific values independently of JSON whitespace and nonfinite encodings."""

    def clean(item: Any) -> Any:
        if isinstance(item, dict):
            return {str(k): clean(v) for k, v in item.items()}
        if isinstance(item, (list, tuple)):
            return [clean(v) for v in item]
        if isinstance(item, float) and not math.isfinite(item):
            return {"nonfinite": str(item)}
        return item

    return hashlib.sha256(
        json.dumps(clean(value), sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    ).hexdigest()


def source_hashes() -> dict[str, str]:
    root = Path(__file__).parent
    return {
        str(path.relative_to(root)): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in sorted(root.rglob("*.py"))
    }


def verification_snapshot(row: Row) -> Row:
    """Bind consumed fit/metadata and raw files; classification is a verification output."""
    ignored = {
        "verification",
        "rv_modes",
        "eclipse_motion",
        "research",
        "classification",
        "astro_path",
        "rv_path",
        "fitted_at",
        "designation",
        "custom_name",
    }
    files = {}
    for key in ("astro_path", "rv_path"):
        path = row.get(key)
        files[key] = hashlib.sha256(Path(path).read_bytes()).hexdigest() if path else None
    state = {
        "candidate_sha256": digest({k: v for k, v in row.items() if k not in ignored}),
        "files": files,
        "software": source_hashes(),
        "runtime": software_manifest()["dependencies"],
    }
    return {**state, "signature": digest(state)}


def external_files(paths: Row) -> Row:
    return {
        name: {
            "path": str(Path(path).resolve()),
            "sha256": hashlib.sha256(Path(path).read_bytes()).hexdigest() if Path(path).is_file() else None,
        }
        for name, path in paths.items()
        if path is not None
    }


def bind_verification(row: Row, report: Row, before: Row, external: Row | None = None) -> Row:
    after = verification_snapshot(row)
    if after != before:
        raise ValueError("verification inputs changed during evaluation")
    external = external or {}
    if external_files({name: entry["path"] for name, entry in external.items()}) != external:
        raise ValueError("external evidence changed during evaluation")
    receipt = {
        **after,
        "external_files": external,
        "report_sha256": digest(report),
        "input_classification": row.get("classification"),
        "expected_classification": report.get("companion_class") or row.get("classification"),
    }
    return {**report, "provenance": {**receipt, "receipt_sha256": digest(receipt)}}


def check_file_identity(path: str | Path, source_id: str) -> None:
    with Path(path).open(newline="") as stream:
        reader = csv.DictReader(line for line in stream if not line.startswith("#"))
        if "source_id" not in (reader.fieldnames or []):
            raise ValueError("epoch source IDs are required")
        if any(row["source_id"] != source_id for row in reader):
            raise ValueError("epoch source ID does not match candidate")


def assess_provenance(row: Row) -> Row:
    """Require source identity, current evidence and exact retained likelihood inputs."""
    checks: list[Row] = []
    out: Row = {
        "status": "ERROR",
        "verification_current": False,
        "posterior_current": False,
        "fit_current": False,
        "astrometry_mask_valid": False,
        "rv_mask_valid": False if row.get("mode") == "joint" else None,
        "raw_astro_sha256": None,
        "raw_rv_sha256": None,
        "evidence_signature": None,
        "checks": checks,
    }
    snapshot = None
    try:
        snapshot = verification_snapshot(row)
        for key in ("astro_path", "rv_path"):
            if row.get(key):
                check_file_identity(row[key], str(row["source_id"]))
        if not row.get("astro_path"):
            raise ValueError("epoch astrometry is required")
        out["fit_current"] = fit_is_current(row)
        if not out["fit_current"]:
            raise ValueError("primary fit inputs or implementation are stale")
        out.update(
            raw_astro_sha256=snapshot["files"]["astro_path"],
            raw_rv_sha256=snapshot["files"]["rv_path"],
            evidence_signature=snapshot["signature"],
        )
        checks.append(
            {
                "name": "input_files",
                "status": "PASS",
                "detail": "Raw hashes, exact source IDs and primary fit inputs checked.",
            }
        )
    except (OSError, ValueError, KeyError, TypeError) as exc:
        checks.append({"name": "input_files", "status": "ERROR", "detail": type(exc).__name__})
    for channel, loader in (("astrometry", load_epoch_astrometry), ("rv", load_epoch_rv)):
        name = channel + "_mask"
        if channel == "rv" and row.get("mode") != "joint":
            checks.append(
                {"name": name, "status": "NOT_APPLICABLE", "detail": "The primary fit uses no epoch RV likelihood."}
            )
            continue
        try:
            path = row["astro_path" if channel == "astrometry" else "rv_path"]
            mask = row.get(name)
            if not path or not isinstance(mask, dict):
                raise ValueError("exact fit observations unavailable")
            _restore_observations(loader(path), cast(ObservationMask, mask), rv=channel == "rv")
            out[name + "_valid"] = True
            checks.append(
                {"name": name, "status": "PASS", "detail": "Exact retained observations restored and hashed."}
            )
        except (OSError, ValueError, KeyError, TypeError, ArithmeticError) as exc:
            checks.append({"name": name, "status": "ERROR", "detail": type(exc).__name__})
    try:
        post = row.get("posterior")
        current_posterior = (
            isinstance(post, dict)
            and post.get("status") == "COMPLETE"
            and post.get("input_signature") == posterior_signature(row)
        )
    except (OSError, ValueError, KeyError, TypeError):
        current_posterior = False
    out["posterior_current"] = current_posterior
    checks.append(
        {
            "name": "posterior_snapshot",
            "status": "PASS" if current_posterior else "UNAVAILABLE",
            "detail": "Posterior inputs, fit, code and runtime match."
            if current_posterior
            else "Posterior has no matching current input signature.",
        }
    )
    report = row.get("verification")
    report = report if isinstance(report, dict) else {}
    saved = report.get("provenance")
    saved = saved if isinstance(saved, dict) else {}
    try:
        external = saved["external_files"]
        if not isinstance(external, dict):
            raise ValueError("invalid external evidence manifest")
        external_current = external_files({name: entry["path"] for name, entry in external.items()}) == external
        receipt = {k: v for k, v in saved.items() if k != "receipt_sha256"}
        current = (
            snapshot is not None
            and external_current
            and all(saved.get(key) == value for key, value in snapshot.items())
            and saved.get("receipt_sha256") == digest(receipt)
            and "expected_classification" in saved
            and row.get("classification") == saved["expected_classification"]
            and saved.get("report_sha256") == digest({k: v for k, v in report.items() if k != "provenance"})
        )
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        current = False
    out["verification_current"] = current
    checks.append(
        {
            "name": "verification_snapshot",
            "status": "PASS" if current else "UNAVAILABLE",
            "detail": "Report and consumed inputs match."
            if current
            else "Verification has no matching current input signature.",
        }
    )
    out["status"] = "PASS" if all(c["status"] in {"PASS", "NOT_APPLICABLE"} for c in checks) else "ERROR"
    return out
