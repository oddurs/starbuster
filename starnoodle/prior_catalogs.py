"""Bounded Gaia catalog checks. A solution on a source need not describe the proposed companion."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlencode
from urllib.request import Request

from starnoodle.integrity import atomic_write, fingerprint
from starnoodle.sources.gaia_tap import TAP_URL
from starnoodle.sources.http import GaiaServiceError, http_fetch
from starnoodle.sources.provenance import exact_source_id

Row = dict[str, Any]
_BATCH = 200
_PARAMS: Row = {"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "MAXREC": 10000}
_TABLES = {
    "allcross": "gaiadr4.dr3_neighbourhood",
    "allmain": "gaiadr4.nss_two_body_orbit",
    "allsupp": "gaiadr4.nss_two_body_orbit_supp",
    "alld3": "gaiadr3.nss_two_body_orbit",
}


def _schema(key: str) -> Row:
    fields: dict[str, tuple[str, str | None]] = {"source_id": ("long", None)}
    if key == "allcross":
        fields.update(
            dr3_source_id=("long", None),
            angular_distance=("float", "mas"),
            magnitude_difference=("float", "mag"),
            proper_motion_propagation=("boolean", None),
            probable_match=("boolean", None),
        )
    else:
        fields["nss_solution_type" if key == "alld3" else "solution_type"] = ("char", None)
        fields.update(period=("double", "d"), period_error=("float", "d"), eccentricity=("double", None))
    return {k: {"datatype": t, "unit": u} for k, (t, u) in fields.items()}


def _fetch(query: str) -> str:
    url = TAP_URL + "?" + urlencode({**_PARAMS, "QUERY": query})
    req = Request(url, headers={"User-Agent": "starnoodle/0.1"})
    return http_fetch(req, timeout=30, retries=1, backoff=0, label="Gaia catalog priors").decode("utf-8")


def _id(value: object) -> str:
    sid = str(exact_source_id(value))
    if str(value) != sid:
        raise ValueError("Noncanonical Gaia source ID")
    return sid


def _number(raw: str) -> float:
    n = float(raw)
    if not math.isfinite(n):
        raise ValueError("Nonfinite catalog field")
    return n


def _parse(config: Row, ids: list[str], body: str, count_body: str) -> list[Row]:
    # TAP CSV has no end-of-table status. Check the unbounded count even for an empty data page.
    counts = list(csv.reader(io.StringIO(count_body, newline=""), strict=True))
    if (
        len(counts) != 2
        or counts[0] != ["row_count"]
        or len(counts[1]) != 1
        or not counts[1][0].isascii()
        or not counts[1][0].isdecimal()
    ):
        raise ValueError("Invalid TAP count")
    expected = int(counts[1][0])
    reader = csv.reader(io.StringIO(body, newline=""), strict=True)
    columns = config["columns"]
    if next(reader, None) != columns or expected > _PARAMS["MAXREC"]:
        raise ValueError("Invalid TAP schema or overflow")
    data = []
    for fields in reader:
        row = dict(zip(columns, fields, strict=True))
        sid = _id(row["source_id"])
        if sid not in ids:
            raise ValueError("Unexpected source")
        if "dr3_source_id" in row:
            flags = {"true": True, "false": False}
            distance = _number(row["angular_distance"])
            if distance < 0:
                raise ValueError("Invalid separation")
            data.append(
                {
                    "source_id": sid,
                    "dr3_source_id": _id(row["dr3_source_id"]),
                    "angular_distance_mas": distance,
                    "magnitude_difference_mag": _number(row["magnitude_difference"])
                    if row["magnitude_difference"]
                    else None,
                    "proper_motion_propagation": flags[row["proper_motion_propagation"].lower()],
                    "probable_match": flags[row["probable_match"].lower()],
                }
            )
        else:
            model = row[columns[1]].strip()
            period = _number(row["period"])
            error = _number(row["period_error"]) if row["period_error"] else None
            ecc = _number(row["eccentricity"]) if row["eccentricity"] else None
            if (
                not model
                or model.lower() in {"null", "nan"}
                or period <= 0
                or (error is not None and error < 0)
                or (ecc is not None and not 0 <= ecc < 1)
            ):
                raise ValueError("Invalid orbital solution")
            data.append(
                {
                    "source_id": sid,
                    "table": config["table"],
                    "solution_type": model,
                    "period_days": period,
                    "period_error_days": error,
                    "eccentricity": ecc,
                    "receipt_id": config["id"],
                }
            )
    if len(data) != expected:
        raise ValueError("TAP row count mismatch")
    return data


def _batch(config: Row, ids: list[str], cache: Path, live: bool, age: timedelta) -> tuple[Row, list[Row]]:
    key = fingerprint(config)
    path = cache / (key + ".json")
    public = {
        **config,
        "query_sha256": key,
        "status": "MISSING",
        "utc": None,
        "http_status": None,
        "row_count": None,
        "sha256": None,
        "count_sha256": None,
        "cached": False,
    }
    if path.exists():
        try:
            saved = json.loads(path.read_bytes())
            receipt = saved["receipt"]
            if (
                saved["config"] != config
                or fingerprint({"config": config, "receipt": receipt}) != saved["receipt_sha256"]
            ):
                raise ValueError("Mismatched cache")
            stamp = datetime.fromisoformat(receipt["utc"])
            elapsed = datetime.now(UTC) - stamp
            if stamp.utcoffset() != timedelta() or elapsed < timedelta():
                raise ValueError("Invalid cache time")
            body, count = receipt["body"], receipt["count_body"]
            if not isinstance(body, str) or not isinstance(count, str):
                raise ValueError("Invalid cache body")
            if elapsed < age:
                data = _parse(config, ids, body, count)
                return _success(public, receipt, data, cached=True), data
            public.update(status="STALE", utc=receipt["utc"])
        except (OSError, KeyError, ValueError, TypeError, OverflowError, csv.Error):
            public["status"] = "MALFORMED"
    if not live:
        return public, []
    public["utc"] = datetime.now(UTC).isoformat()
    try:
        receipt = {"utc": public["utc"], "body": _fetch(config["query"]), "count_body": _fetch(config["count_query"])}
        data = _parse(config, ids, receipt["body"], receipt["count_body"])
    except (GaiaServiceError, OSError) as exc:
        return {**public, "status": "ERROR", "error": type(exc).__name__}, []
    except (ValueError, KeyError, OverflowError, csv.Error) as exc:
        return {**public, "status": "MALFORMED", "error": type(exc).__name__}, []
    bundle = {"config": config, "receipt": receipt}
    atomic_write(path, json.dumps({**bundle, "receipt_sha256": fingerprint(bundle)}, allow_nan=False))
    return _success(public, receipt, data, cached=False), data


def _success(public: Row, receipt: Row, data: list[Row], *, cached: bool) -> Row:
    return {
        **public,
        "status": "COMPLETE",
        "utc": receipt["utc"],
        "http_status": 200,
        "cached": cached,
        "row_count": len(data),
        "sha256": hashlib.sha256(receipt["body"].encode()).hexdigest(),
        "count_sha256": hashlib.sha256(receipt["count_body"].encode()).hexdigest(),
    }


def collect_catalog_priors(
    candidates: list[Row], *, cache_dir: Path, live: bool = False, max_age_days: int = 30
) -> Row:
    """Collect all reported two-body fits in the selected tables, never infer cross-release identity from a number."""
    if type(live) is not bool or type(max_age_days) is not int or not 0 <= max_age_days <= 999999999:
        raise ValueError("Expected a boolean live setting and a nonnegative cache duration in days")
    by_id = {_id(c["source_id"]): c.get("designation") for c in candidates}
    if len(by_id) != len(candidates):
        raise ValueError("Duplicate Gaia DR4 source")
    ids = sorted(by_id)
    selection = fingerprint(ids)
    searches: list[Row] = []
    failed: dict[str, set[str]] = defaultdict(set)

    def search(key: str, selected: list[str]) -> dict[str, list[Row]]:
        result: dict[str, list[Row]] = defaultdict(list)
        table = _TABLES[key]
        schema = _schema(key)
        for i in range(0, len(selected), _BATCH):
            batch = selected[i : i + _BATCH]
            clause = f" FROM {table} WHERE source_id IN ({','.join(batch)})"
            config = {
                "version": 1,
                "id": key if i == 0 else f"{key}_{i // _BATCH + 1}",
                "table": table,
                "endpoint": TAP_URL,
                "columns": list(schema),
                "schema": schema,
                "parameters": _PARAMS.copy(),
                "selection_sha256": selection,
                "query": "SELECT " + ",".join(schema) + clause,
                "count_query": "SELECT COUNT(*) AS row_count" + clause,
            }
            report, rows = _batch(config, batch, cache_dir, live, timedelta(days=max_age_days))
            searches.append(report)
            if report["status"] != "COMPLETE":
                failed[key].update(batch)
            for row in rows:
                result[row["source_id"]].append(row)
        return result

    neighbors = search("allcross", ids)
    # Another batch can contain a second DR4 source claiming the same DR3 counterpart.
    mapped = not failed["allcross"]
    matches = {sid: [m["dr3_source_id"] for m in neighbors[sid] if m["probable_match"]] for sid in ids}
    count = Counter(other for choices in matches.values() for other in choices)
    unique = {sid: m[0] for sid, m in matches.items() if mapped and len(m) == 1 and count[m[0]] == 1}
    main = search("allmain", ids)
    supp = search("allsupp", ids)
    dr3 = search("alld3", sorted(unique.values()))
    sources = []
    for sid in ids:
        older = unique.get(sid)
        orbits = main[sid] + supp[sid] + (dr3[older] if older else [])
        complete = (
            older is not None
            and sid not in failed["allmain"]
            and sid not in failed["allsupp"]
            and older not in failed["alld3"]
        )
        sources.append(
            {
                "source_id": sid,
                "designation": by_id[sid],
                "dr3_source_id": older,
                "probable_match_count": len(matches[sid]),
                "identity_status": "UNIQUE_PROBABLE"
                if older
                else "AMBIGUOUS"
                if matches[sid] and mapped
                else "UNRESOLVED",
                "dr3_matches": [{k: v for k, v in row.items() if k != "source_id"} for row in neighbors[sid]],
                "prior_orbits": orbits,
                "prior_status": "KNOWN_ORBIT" if orbits else "NO_MATCH_IN_SCOPE" if complete else "UNRESOLVED",
                "search_coverage": "COMPLETE" if complete else "INCOMPLETE",
            }
        )
    states = {q["status"] for q in searches}
    status = (
        "COMPLETE"
        if all(s["search_coverage"] == "COMPLETE" for s in sources)
        else "MISSING"
        if states == {"MISSING"}
        else "STALE"
        if states == {"STALE"}
        else "INCOMPLETE"
    )
    return {
        "schema_version": 1,
        "reviewed_utc": datetime.now(UTC).isoformat(),
        "status": status,
        "scope": "Gaia DR4 main and supplementary two-body tables plus DR3 two-body orbits on unique probable matches. A reported solution may describe another component. No match leaves priority unresolved.",
        "counts": {
            "n_sources": len(ids),
            "n_unique_probable": len(unique),
            "n_known_orbit": sum(bool(s["prior_orbits"]) for s in sources),
            "n_no_match_in_scope": sum(s["prior_status"] == "NO_MATCH_IN_SCOPE" for s in sources),
        },
        "searches": searches,
        "sources": sources,
    }
