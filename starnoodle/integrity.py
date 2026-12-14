"""Canonical content and runtime identities for scientific cache entries."""

from __future__ import annotations

import hashlib
import json
import math
import os
import platform
import tempfile
from importlib.metadata import version
from pathlib import Path
from typing import Any


def fingerprint(value: Any) -> str:
    def finite(item: Any) -> Any:
        if isinstance(item, dict):
            return {str(k): finite(v) for k, v in item.items()}
        if isinstance(item, (list, tuple)):
            return [finite(v) for v in item]
        if isinstance(item, float) and not math.isfinite(item):
            return {"nonfinite": str(item)}
        return item

    return hashlib.sha256(
        json.dumps(finite(value), sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    ).hexdigest()


def sanitize_json(value: Any) -> Any:
    """Replace non-finite floats with None for strict RFC-8259 JSON serialization."""
    if isinstance(value, dict):
        return {k: sanitize_json(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [sanitize_json(v) for v in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def source_hashes() -> dict[str, str]:
    root = Path(__file__).parent
    return {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(root.rglob("*.py"))}


def runtime_dependencies() -> dict[str, str]:
    return {name: version(name) for name in ("numpy", "scipy", "pandas", "astropy", "astroquery")}


def software_manifest() -> dict[str, Any]:
    return {
        "sources": source_hashes(),
        "python": platform.python_version(),
        "dependencies": runtime_dependencies(),
    }


def file_hash(path: str | Path | None) -> str | None:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest() if path else None


def posterior_signature(row: dict[str, Any]) -> str:
    return fingerprint(
        {
            "source_id": str(row["source_id"]),
            "mode": row["mode"],
            "fit_result_sha256": row["fit_result_sha256"],
            "m1": row.get("m1", (row.get("metadata") or {}).get("m1")),
            "astrometry": file_hash(row.get("astro_path")),
            "rv": file_hash(row.get("rv_path")) if row["mode"] == "joint" else None,
            "software": software_manifest(),
        }
    )


def fit_is_current(row: dict[str, Any]) -> bool:
    saved = row.get("fit_inputs")
    if not isinstance(saved, dict) or fingerprint(saved) != row.get("data_signature"):
        return False
    current = {**saved, "software": software_manifest(), "source_id": str(row["source_id"])}
    metadata = row.get("metadata") or {}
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
        current[key] = metadata.get("ipd_gof_harmonic_amplitude" if key == "ipd_harmonic" else key)
    current["astro_path"] = file_hash(row.get("astro_path"))
    current["rv_path"] = file_hash(row.get("rv_path")) if saved.get("use_rv") else None
    return fingerprint(current) == row["data_signature"]


def atomic_write_bytes(path: str | Path, content: bytes) -> None:
    """Publish a complete binary file and remove only the temporary file on failure."""
    dest = Path(path)
    dest.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="wb", dir=dest.parent, prefix=f".{dest.name}-", delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        temporary.replace(dest)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def atomic_write(path: str | Path, content: str) -> None:
    """Publish a complete UTF-8 file and remove only the temporary file on failure."""
    atomic_write_bytes(path, content.encode("utf-8"))
