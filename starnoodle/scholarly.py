"""Claim-specific review of screening passes. No submission or publication decision."""

from __future__ import annotations

import hashlib
import json
import math
import re
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from starnoodle.catalog import DiscoveryCatalog, _public_catalog_value
from starnoodle.evidence import assess_provenance
from starnoodle.integrity import atomic_write, fingerprint
from starnoodle.literature import collect_literature, plan_queries
from starnoodle.pipeline import current_draft_dossier, pipeline_report
from starnoodle.qualification import POLICY_SHA256, qualify_candidate
from starnoodle.sources.provenance import exact_source_id
from starnoodle.writer import DEFAULT_AFFILIATION, DEFAULT_AUTHOR, _bundle, dossier_sha256

Row = dict[str, Any]
_DOCS = Path(__file__).resolve().parents[1] / "docs" / "scholarly-review-2026-12-13"
_AGE = timedelta(days=30)
_CROSS = "gaiadr4.dr3_neighbourhood"
_ORBITS = {"gaiadr4.nss_two_body_orbit", "gaiadr4.nss_two_body_orbit_supp", "gaiadr3.nss_two_body_orbit"}
_VERSION = "scholarly-review-v1"
_VENUE = "https://journals.aas.org/research-note-preparation-guidelines/"


def _id(value: Any) -> str:
    if not isinstance(value, str) or value != str(exact_source_id(value)):
        raise ValueError("Expected canonical decimal source ID string")
    return value


def prepare_candidate(row: Row, assessment: Row | None, prior: Row | None) -> Row:
    """Include supplied names and catalog-supported aliases without inferring older IDs."""
    sid = str(exact_source_id(row["source_id"]))
    assessment, prior = assessment or {}, prior or {}
    for record in (assessment, prior):
        if record and _id(record["source_id"]) != sid:
            raise ValueError("Curated evidence source mismatch")
    _require(isinstance(row.get("aliases") or [], (tuple, list)), "Invalid alias collection")
    names = list(row.get("aliases") or [])
    identity = assessment.get("identity") or {}
    if prior.get("identity_status") == "UNIQUE_PROBABLE":
        older = _id(prior["dr3_source_id"])
        names.append(f"Gaia DR3 {older}")
        if identity.get("status") == "UNIQUE_PROBABLE" and identity.get("dr3_source_id") == older:
            names.extend(
                [identity.get("simbad_main_id"), identity.get("twomass_best_neighbor"), *assessment.get("aliases", [])]
            )
    aliases: dict[str, str] = {}
    for alias in names:
        if alias:
            text = " ".join(alias.split())
            aliases.setdefault(text.casefold(), text)
    return {**row, "source_id": sid, "aliases": list(aliases.values())}


def _require(test: Any, message: str) -> None:
    if not test:
        raise ValueError(message)


def _sha(value: Any) -> bool:
    return isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value) is not None


def _utc(value: str) -> datetime:
    _require(isinstance(value, str), "Missing timestamp")
    stamp = datetime.fromisoformat(value)
    _require(stamp.utcoffset() == timedelta(), "Expected UTC timestamp")
    return stamp


def _url(value: str) -> None:
    _require(isinstance(value, str) and not re.search(r"[\s\\]", value), "Invalid URL")
    url = urlsplit(value)
    _require(
        url.scheme == "https" and url.hostname and url.username is None and url.password is None,
        "Expected public HTTPS URL",
    )


def _index(rows: list[Row], key: str) -> dict[str, Row]:
    _require(isinstance(rows, list), "Expected a list of evidence records")
    result = {}
    for row in rows:
        _require(isinstance(row, dict), "Unexpected record type")
        name = row[key]
        if key == "source_id":
            _id(name)
        _require(isinstance(name, str) and name.strip() and name not in result, "Missing or duplicate evidence ID")
        result[name] = row
    return result


def _number(value: Any) -> bool:
    return type(value) in (int, float) and math.isfinite(value)


def _validate_orbit(orbit: Row) -> None:
    period = orbit.get("period_days")
    if "source_id" not in orbit and "period_days" not in orbit:
        period = orbit.get("approx_period_days")
    error, ecc = orbit.get("period_error_days"), orbit.get("eccentricity")
    model = orbit.get("solution_type")
    _require(
        isinstance(model, str)
        and model.strip().casefold() not in {"", "nan", "null"}
        and period is not None
        and _number(period)
        and period > 0
        and (error is None or (_number(error) and error >= 0))
        and (ecc is None or (_number(ecc) and 0 <= ecc < 1)),
        "Invalid orbital solution",
    )


def _query_sources(receipt: Row) -> set[str]:
    # Only the project’s single-table Gaia query forms establish source coverage.
    match = re.fullmatch(
        r"\s*SELECT\s+(?:\*|[a-z_][a-z_0-9]*(?:\s*,\s*[a-z_][a-z_0-9]*)*)"
        r"\s+FROM\s+([a-z_0-9.]+)\s+WHERE\s+source_id\s*"
        r"(=\s*[0-9]+|IN\s*\(\s*[0-9]+(?:\s*,\s*[0-9]+)*\s*\))\s*;?\s*",
        receipt["query"],
        re.IGNORECASE | re.ASCII,
    )
    if not match or match[1].lower() != receipt["table"]:
        raise ValueError("Gaia query receipt does not match table or source predicate")
    return set(re.findall(r"[0-9]+", match[2]))


def _validate_nonorbital(row: Row, ids: list[str]) -> None:
    for key in ("prior_signals", "prior_observations"):
        records = row.get(key, [])
        _require(isinstance(records, list), "Invalid prior records")
        for record in records:
            _require(
                isinstance(record, dict)
                and record.get("reference_id") in ids
                and isinstance(record.get("quantity"), str)
                and record["quantity"].strip(),
                "Prior record needs a linked reference and quantity",
            )
            if "source_id" in record:
                _require(_id(record["source_id"]) == row["source_id"], "Wrong prior source")
            for name in ("identifier", "epoch", "interpretation"):
                if name in record:
                    _require(isinstance(record[name], str) and record[name].strip(), "Invalid prior description")
            for name in ("period_days", "approx_period_days", "period_error_days", "delta_rv_kms"):
                if name in record:
                    value = record[name]
                    _require(
                        _number(value)
                        and (name == "delta_rv_kms" or (value >= 0 if name == "period_error_days" else value > 0)),
                        "Invalid prior measurement",
                    )


def _audit_catalog(records: dict[str, Row], searches: dict[str, Row]) -> None:
    # An empty result requires both a query for this target and a reconciled receipt.
    counts = {key: 0 for key, q in searches.items() if q["table"] in _ORBITS | {_CROSS}}
    targets = {key: _query_sources(searches[key]) for key in counts}
    for sid, row in records.items():
        for table in _ORBITS | {_CROSS}:
            if table.startswith("gaiadr3.") and row["dr3_source_id"] is None:
                continue
            source = row["dr3_source_id"] if table.startswith("gaiadr3.") else sid
            receipts = [k for k, ids in targets.items() if searches[k]["table"] == table and source in ids]
            _require(len(receipts) == 1, "Missing or ambiguous source coverage")
            if table == _CROSS:
                counts[receipts[0]] += len(row["dr3_matches"])
        for orbit in row["prior_orbits"]:
            counts[orbit["receipt_id"]] += 1
    for key, count in counts.items():
        _require(searches[key]["row_count"] == count, "Catalog rows differ from receipt count")


def _load(path: Path | None, *, curated: bool, now: datetime) -> tuple[dict[str, Row], Row]:
    filename = "evidence.json" if curated else "catalog-priors.json"
    if path is None and not (_DOCS / filename).exists():
        return {}, {"status": "MISSING", "sha256": None}
    raw = (path or _DOCS / filename).read_bytes()
    data = json.loads(raw)
    _require(isinstance(data, dict) and data.get("schema_version") == 1, "Invalid evidence version")
    refs = _index(data.get("references", []), "id")
    for ref in refs.values():
        _require(isinstance(ref["title"], str) and ref["title"].strip(), "Missing reference title")
        _url(ref["url"])
    searches = _index(data["searches"], "id")
    dates = [_utc(data["reviewed_utc"])]
    for query in searches.values():
        if query["table"] in _ORBITS | {_CROSS}:
            _query_sources(query)
        dates.append(_utc(query["utc"]))
        _url(query["endpoint"])
        _require(
            _sha(query["sha256"]) and query["status"] == "COMPLETE" and query["http_status"] == 200,
            "Invalid search receipt",
        )
    _require(bool(searches) and max(dates) <= now, "Missing or future evidence")
    expires = min(dates) + _AGE
    records = _index(data["assessments" if curated else "sources"], "source_id")
    linked: Counter[str] = Counter()
    unique_matches: set[str] = set()
    for sid, row in records.items():
        identity_status = row["identity"]["status"] if curated else row["identity_status"]
        raw_older = (row["identity"] if curated else row)["dr3_source_id"]
        if not curated and raw_older is None and identity_status != "UNIQUE_PROBABLE":
            older: str | None = None
        else:
            older = _id(raw_older)
        if identity_status == "UNIQUE_PROBABLE":
            assert older is not None
            _require(older not in unique_matches, "Duplicate probable counterpart")
            unique_matches.add(older)
        allowed_prior = {"KNOWN_ORBIT", "NO_MATCH_IN_SCOPE", "PRIOR_SIGNAL", "PRIOR_OBSERVATION"}
        if not curated and older is None:
            allowed_prior.add("UNRESOLVED")
        _require(
            row["prior_status"] in allowed_prior,
            "Invalid prior status",
        )
        orbits = row["prior_orbits"]
        _require(
            isinstance(orbits, list) and (row["prior_status"] == "KNOWN_ORBIT") == bool(orbits),
            "Inconsistent orbit records",
        )
        for orbit in orbits:
            _validate_orbit(orbit)
            if "source_id" in orbit:
                if orbit["table"].startswith("gaiadr3."):
                    _require(older is not None, "DR3 orbit requires a resolved DR3 counterpart")
                    assert older is not None
                    expected = older
                else:
                    expected = sid
                _require(_id(orbit["source_id"]) == expected, "Orbit assigned to wrong source")
                receipt = searches.get(orbit.get("receipt_id"), {})
                _require(
                    orbit["table"] in _ORBITS
                    and receipt.get("table") == orbit["table"]
                    and expected in _query_sources(receipt),
                    "Orbit does not match query receipt",
                )
            else:
                _require(curated and "table" not in orbit and bool(orbit.get("reference_id")), "Unreferenced orbit")
            if "receipt_id" in orbit:
                _require(orbit["receipt_id"] in searches, "Unknown orbit receipt")
                _require(
                    "source_id" in orbit or searches[orbit["receipt_id"]]["table"] not in _ORBITS,
                    "Catalog orbit needs a source ID",
                )
                linked[orbit["receipt_id"]] += 1
            if "geometry" in orbit:
                geometry_id = orbit["geometry"]["receipt_id"]
                receipt = searches.get(geometry_id, {})
                _require(
                    "source_id" in orbit
                    and receipt.get("table") == orbit["table"]
                    and orbit["source_id"] in _query_sources(receipt),
                    "Invalid geometry receipt",
                )
                linked[geometry_id] += 1
        if curated:
            _require(
                row["claim_kind"] in {"recovery", "measurement_extension", "new_orbit", "new_companion", "reanalysis"},
                "Invalid claim kind",
            )
            for k in ("blockers", "aliases", "primary_urls", "prior_evidence_ids"):
                _require(
                    isinstance(row[k], list) and all(isinstance(v, str) and v.strip() for v in row[k]),
                    "Invalid assessment list",
                )
            _require(isinstance(row["assessment"], str) and row["assessment"].strip(), "Missing claim assessment")
            if row.get("same_orbit") is True:
                _require(
                    isinstance(row.get("same_orbit_basis"), str) and row["same_orbit_basis"].strip(),
                    "Missing same-orbit evidence",
                )
            ids = row["prior_evidence_ids"]
            _require(len(ids) == len(set(ids)) and set(ids) <= refs.keys(), "Invalid reference IDs")
            _require(set(row["primary_urls"]) == {refs[k]["url"] for k in ids}, "Reference URL mismatch")
            _validate_nonorbital(row, ids)
            for record in orbits:
                if "reference_id" in record:
                    _require(record["reference_id"] in ids, "Unlinked comparison reference")
            row["citations"] = [{k: refs[r][k] for k in ("id", "title", "url", "doi") if refs[r].get(k)} for r in ids]
        else:
            for match in row["dr3_matches"]:
                if "source_id" in match:
                    _require(_id(match["source_id"]) == sid, "Wrong DR4 source in DR3 match")
            matches = [_id(m["dr3_source_id"]) for m in row["dr3_matches"] if m["probable_match"] is True]
            if row["identity_status"] == "UNIQUE_PROBABLE":
                _require(matches == [older] and row["probable_match_count"] == 1, "Inconsistent cross-release match")
        row["fresh_until"] = expires.isoformat()
    for receipt_id, count in linked.items():
        reported = searches[receipt_id].get("row_count")
        _require(type(reported) is int and reported >= count, "Orbit references exceed receipt count")
    if not curated:
        _audit_catalog(records, searches)
    return records, {
        "status": "CURRENT" if now < expires else "STALE",
        "sha256": hashlib.sha256(raw).hexdigest(),
        "reviewed_utc": data["reviewed_utc"],
        "expires_at": expires.isoformat(),
    }


def _venue(dossier: Row | None) -> Row:
    # current_draft_dossier already verified the exact bundle on disk. Count those same bytes.
    tests = []

    def check(name: str, ok: bool, detail: str) -> None:
        tests.append(
            {
                "name": f"Format preflight — {name}",
                "status": ("PASS" if ok else "BLOCKED") if dossier else "UNAVAILABLE",
                "detail": detail if dossier else "No intact current manuscript.",
                "source_url": _VENUE,
            }
        )

    md = tex = ""
    if dossier:
        files = _bundle(
            dossier,
            expected_source_id=dossier["source_id"],
            expected_sha256=dossier_sha256(dossier),
            expected_policy=POLICY_SHA256,
        )
        md = files["manuscript.md"].decode()
        tex = files["manuscript.tex"].decode()
    abstract = re.search(r"(?ms)^## Abstract\s+(.+?)(?=^## |\Z)", md)
    n_abs = len(abstract[1].split()) if abstract else 0
    words = len(md.split())
    displays = len(re.findall(r"\\begin\{(?:figure|table|deluxetable)\*?\}", tex))
    check("Abstract", 0 < n_abs <= 150, f"{n_abs} words in the abstract. Reserve up to 150.")
    check(
        "Length",
        words > 0 and words - n_abs + 150 <= 1500,
        f"Estimated Markdown count including headings and references is {words} words. Verify the final word count.",
    )
    check("Displays", displays <= 1, f"{displays} figure or table environments in the draft. At most one is allowed.")
    status = (
        "SCOPE_COMPATIBLE" if all(r["status"] == "PASS" for r in tests) else "INCOMPLETE" if dossier else "UNASSESSED"
    )
    return {
        "name": "RNAAS",
        "status": status,
        "requirements": tests,
        "scope": "Formatting checks only. RNAAS is non-peer-reviewed. Editorial suitability and acceptance remain unassessed.",
    }


def _dimension(key: str, label: str, score: int | None, evidence: str, limit: str) -> Row:
    return {"id": key, "label": label, "score": score, "maximum": 4, "evidence": [evidence], "limitations": [limit]}


def _search_basis(search: Row) -> str:
    return fingerprint(
        [{k: q[k] for k in ("query_sha256", "response_sha256", "status", "retrieved_utc")} for q in search["queries"]]
    )


def _search_complete(candidate: Row, search: Row, now: datetime) -> bool:
    planned = plan_queries(candidate)
    required = [q for q in search["queries"] if q["required"]]
    return (
        search["source_id"] == candidate["source_id"]
        and search["coverage_status"] == "COMPLETE"
        and [{k: q[k] for k in ("provider", "scope", "query", "required")} for q in search["queries"]] == planned
        and all(
            q["status"] == "COMPLETE"
            and q["truncated"] is False
            and q["total"] == q["returned"] == len(q["hits"])
            and _sha(q["response_sha256"])
            and timedelta() <= now - _utc(q["retrieved_utc"]) < _AGE
            for q in required
        )
    )


def _solution(orbit: Row) -> tuple[Any, ...]:
    # Compare reported catalog values exactly. Local estimates and additional geometry are separate evidence.
    return tuple(
        orbit.get(k)
        for k in ("source_id", "table", "solution_type", "period_days", "period_error_days", "eccentricity")
    )


def _orbits(*records: Row) -> list[Row]:
    # Retain the richer comparison when it describes the exact catalog solution.
    merged: dict[tuple[Any, ...], Row] = {}
    for record in records:
        for orbit in record.get("prior_orbits", []):
            key = (*_solution(orbit), orbit.get("reference_id"), orbit.get("approx_period_days"))
            merged.setdefault(key, orbit)
    return list(merged.values())


def _catalog_solutions(record: Row) -> Counter[tuple[Any, ...]]:
    return Counter(_solution(orbit) for orbit in record.get("prior_orbits", []) if "source_id" in orbit)


def _quantified_uncertainty(text: str) -> bool:
    # Require an estimate with a unit. A statement that the error is unknown cannot qualify.
    match = re.fullmatch(
        r"(?:(?:period |velocity |inclination |axis )?uncertainty is )?(?:±\s*)?([0-9]+(?:\.[0-9]+)?(?:e[+-]?[0-9]+)?)\s*"
        r"(days?|d|years?|yr|s|mas|arcsec|deg(?:rees?)?|km/s|m/s|%|dimensionless)\.?",
        text.strip(),
        re.IGNORECASE,
    )
    return bool(match and 0 < float(match[1]) < math.inf)


def _measurement_documented(assessment: Row) -> bool:
    change = assessment.get("measurement_change")
    return (
        isinstance(change, dict)
        and all(
            isinstance(change.get(k), str) and change[k].strip() for k in ("description", "uncertainty", "reference_id")
        )
        and _quantified_uncertainty(change["uncertainty"])
        and change["reference_id"] in {ref["id"] for ref in assessment.get("citations", [])}
    )


def score_candidate(
    row: Row,
    *,
    review: Row,
    provenance: Row,
    literature: Row,
    assessment: Row | None,
    prior: Row | None,
    dossier: Row | None,
    now: datetime,
) -> Row:
    """Score independent evidence dimensions. Caller supplies only a verified on-disk dossier."""
    candidate = prepare_candidate(row, assessment, prior)
    sid = candidate["source_id"]
    a, p = assessment or {}, prior or {}
    _require(literature["source_id"] == sid, "Wrong target in search report")
    original = _public_catalog_value(row)
    replay = qualify_candidate(original, provenance=provenance, validation=review.get("validation") or {})
    reasons = list(replay["reasons"])
    if not (
        review.get("current") is True
        and review.get("primary_passed") is True
        and review.get("source_id") == sid
        and review.get("qualification") == replay
        and review.get("provenance") == provenance
    ):
        reasons.append("Missing or stale scientific review.")
    key = review.get("dossier_sha256")
    if replay["status"] == "READY" and not _sha(key):
        reasons.append("Missing dossier digest.")
    if not all(_sha(row.get(k)) for k in ("data_signature", "fit_result_sha256")):
        reasons.append("Missing fit or input fingerprint.")
    science = "BLOCKED" if reasons else "READY"
    basis = {
        "fit_result_sha256": row.get("fit_result_sha256"),
        "data_signature": row.get("data_signature"),
        "verification_evidence_signature": provenance.get("evidence_signature"),
        "qualification_status": science,
        "catalog_prior_sha256": fingerprint({k: v for k, v in p.items() if k != "fresh_until"}) if p else None,
        "dossier_sha256": key if science == "READY" else None,
    }
    intact = bool(
        dossier
        and science == "READY"
        and dossier_sha256(dossier) == key
        and dossier["candidate"] == original
        and dossier["qualification"] == replay
        and dossier["provenance"] == provenance
        and dossier["validation"] == review["validation"]
    )
    venue = _venue(dossier if intact else None)
    identity = p.get("identity_status", "UNASSESSED")
    if p and (p.get("identity_origin") == "historical" or now >= _utc(p["fresh_until"])):
        identity = "HISTORICAL"
    elif a and (a["identity"]["dr3_source_id"] != p.get("dr3_source_id") or a["identity"]["status"] != identity):
        identity = "AMBIGUOUS"
    orbits = _orbits(a, p)
    signals = a.get("prior_signals", [])
    observations = a.get("prior_observations", [])
    known = bool(orbits)
    prior_status = (
        "KNOWN_ORBIT"
        if known
        else "PRIOR_SIGNAL"
        if signals
        else "PRIOR_OBSERVATION"
        if observations
        else "NO_MATCH_IN_SCOPE"
        if p.get("prior_status") == "NO_MATCH_IN_SCOPE"
        and p.get("search_coverage") == "COMPLETE"
        and now < _utc(p["fresh_until"])
        else "UNASSESSED"
    )
    local = a.get("local_result") or {}
    discrepancy = bool(a and p and _catalog_solutions(a) != _catalog_solutions(p))
    comparison_current = bool(
        a
        and p
        and not discrepancy
        and identity == "UNIQUE_PROBABLE"
        and p.get("search_coverage") == "COMPLETE"
        and now < _utc(p["fresh_until"])
        and now < _utc(a["fresh_until"])
        and a.get("citations")
        and _sha(local.get("fit_result_sha256"))
        and local["fit_result_sha256"] == row.get("fit_result_sha256")
        and local.get("period") == row.get("period")
    )
    same = comparison_current and known and a.get("same_orbit") is True and bool(a.get("same_orbit_basis"))
    claim = a.get("claim_kind", "reanalysis")
    detail = (
        a["assessment"]
        if comparison_current
        else (
            "Catalog orbit on this source. Component and period correspondence need review."
            if known
            else "No claim-specific comparison. Absence from selected records leaves priority unresolved."
        )
    )
    novelty = "PRIOR_ORBIT_FOUND" if same else "PRIOR_SIGNAL_FOUND" if signals and comparison_current else "UNRESOLVED"
    complete = _search_complete(candidate, literature, now)
    receipts = _search_basis(literature)
    blockers = list(a.get("blockers", []))
    if science != "READY":
        blockers.append("Scientific qualification is blocked.")
    if not intact:
        blockers.append("No intact current draft.")
    if identity != "UNIQUE_PROBABLE":
        blockers.append("Resolve the source identity.")
    if discrepancy or p.get("historical_discrepancy"):
        blockers.append("Reconcile previously reported orbits with the current catalog search.")
    if not p or p["search_coverage"] != "COMPLETE" or now >= _utc(p["fresh_until"]):
        blockers.append("Catalog prior is absent, stale or incomplete.")
    if not complete:
        blockers.append("Complete all required searches without truncation.")
    if not comparison_current:
        blockers.append("A current, cited comparison is required.")
    if (
        a.get("evidence_basis") != basis
        or a.get("reviewed_search_sha256") != receipts
        or a.get("search_coverage") != "COMPLETE"
    ):
        blockers.append("Compare the current fit and exact search receipts with prior work.")
    if claim in {"new_orbit", "new_companion"}:
        blockers.append("A local orbit draft cannot establish a first orbit or a new companion.")
    if claim == "recovery" and not same:
        blockers.append("Identify the published orbit recovered by the local analysis.")
    if claim == "measurement_extension" and not _measurement_documented(a):
        blockers.append("Document the measurement change and uncertainty with a linked reference.")
    if venue["status"] != "SCOPE_COMPATIBLE":
        blockers.append("Check Research Note structure and length.")
    counts = literature["counts"]
    dimensions = [
        _dimension(
            "identity",
            "Source identity",
            3 if identity == "UNIQUE_PROBABLE" else 0 if p else None,
            identity,
            "A probable counterpart still requires component review.",
        ),
        _dimension(
            "search_audit",
            "Search coverage",
            4
            if complete
            else 2
            if literature["retrieval_status"] == "COMPLETE"
            else 1
            if counts["required_retrieved"]
            else None,
            f"{counts['required_complete']} of {counts['required']} required searches complete.",
            literature["coverage_scope"],
        ),
        _dimension(
            "prior_comparison",
            "Comparison with prior work",
            4
            if comparison_current
            and a.get("reviewed_search_sha256") == receipts
            and a.get("evidence_basis") == basis
            and complete
            and a.get("citations")
            else 2
            if comparison_current
            else 1
            if known
            else None,
            detail,
            "Compare measurement uncertainties, aliases and shared observations.",
        ),
        _dimension(
            "novelty",
            "Orbital novelty",
            0 if same else None,
            a["same_orbit_basis"] if same else detail,
            "A known orbit can support recovery work. Metadata hits alone cannot establish priority.",
        ),
        _dimension(
            "reproducibility",
            "Reproducibility",
            4 if intact else 2 if provenance.get("status") == "PASS" else 0,
            f"Scientific review {science}. Current draft verified: {intact}.",
            "A reproducible fit is conditional on the selected model and observations.",
        ),
    ]
    return {
        "source_id": sid,
        "designation": row.get("designation") or None,
        "evidence_basis": basis,
        "search_basis_sha256": receipts,
        "scientific_status": science,
        "scientific_reasons": reasons,
        "identity_status": identity,
        "prior_status": prior_status,
        "prior_evidence": {
            "catalog_coverage": p.get("search_coverage", "UNAVAILABLE"),
            "orbits": orbits,
            "signals": signals,
            "observations": observations,
        },
        "novelty_status": novelty,
        "novelty_detail": detail,
        "claim_kind": claim,
        "search": literature,
        "dimensions": dimensions,
        "venue": venue,
        "citations": a.get("citations", []),
        "release": {
            "status": "BLOCKED" if blockers else "READY_FOR_AUTHOR_REVIEW",
            "ready_for_author_review": not blockers,
            "blockers": blockers,
        },
    }


def _snapshot(catalog: DiscoveryCatalog) -> tuple[list[Row], dict[str, Row], str]:
    rows = catalog.query_results()
    reviews = _index(pipeline_report(catalog)["rows"], "source_id")
    ids = {str(exact_source_id(r["source_id"])) for r in rows}
    _require(len(ids) == len(rows), "Duplicate candidate source IDs")
    return rows, reviews, fingerprint([rows, reviews])


def _refresh_priors(
    candidates: dict[str, Row], cache_dir: Path, live: bool, historical: dict[str, Row], metadata: Row
) -> tuple[dict[str, Row], Row]:
    from starnoodle.prior_catalogs import collect_catalog_priors

    result = collect_catalog_priors(list(candidates.values()), cache_dir=cache_dir / "catalog-priors", live=live)
    if not live and result["status"] == "MISSING":
        return historical, {**metadata, "origin": "packaged", "cache_status": "MISSING"}
    records = _index(result["sources"], "source_id")
    _require(records.keys() == candidates.keys(), "Catalog collector returned different targets")
    receipts = result["searches"]
    dates = [_utc(q["utc"]) for q in receipts if q["status"] == "COMPLETE"]
    expires = min([_utc(result["reviewed_utc"]), *dates]) + _AGE
    digest = fingerprint(result)
    for sid, row in records.items():
        row["fresh_until"] = expires.isoformat()
        old = historical.get(sid, {})
        if old and len(_orbits(row, old)) > len(row["prior_orbits"]):
            # Do not erase an earlier positive when a refreshed table omits it.
            row["search_coverage"] = "INCOMPLETE"
            row["historical_discrepancy"] = True
        if row["search_coverage"] != "COMPLETE" and old:
            row["prior_orbits"] = _orbits(row, old)
            row["historical_sha256"] = metadata["sha256"]
            if row["identity_status"] == "UNRESOLVED" and old["identity_status"] == "UNIQUE_PROBABLE":
                row["identity_status"] = "UNIQUE_PROBABLE"
                row["dr3_source_id"] = old["dr3_source_id"]
                row["identity_origin"] = "historical"
        if old.get("dr3_source_id") and row.get("dr3_source_id") and old["dr3_source_id"] != row["dr3_source_id"]:
            row["identity_status"] = "AMBIGUOUS"
    return records, {
        "origin": "live" if live else "cache",
        "status": "INCOMPLETE"
        if result["status"] == "COMPLETE" and any(r.get("historical_discrepancy") for r in records.values())
        else result["status"],
        "sha256": digest,
        "expires_at": expires.isoformat(),
        "searches": receipts,
        "historical": metadata,
    }


def run_scholarly_review(
    catalog: DiscoveryCatalog,
    output_path: Path,
    *,
    cache_dir: Path | None = None,
    live: bool = False,
    assessments_path: Path | None = None,
    catalog_priors_path: Path | None = None,
    limit: int = 20,
) -> Row:
    """Assess all primary passes. Fail closed if the science inputs change during retrieval."""
    start = datetime.now(UTC)
    assessments, evidence = _load(assessments_path, curated=True, now=start)
    priors, catalogs = _load(catalog_priors_path, curated=False, now=start)
    for sid in assessments.keys() & priors.keys():
        _require(
            assessments[sid]["identity"]["dr3_source_id"] == priors[sid]["dr3_source_id"], "Conflicting DR3 evidence"
        )
    rows, reviews, signature = _snapshot(catalog)
    candidates = {str(r["source_id"]): r for r in rows if r["passed"] is True}
    cache = cache_dir or catalog.db_path.parent / "literature_cache"
    static_catalogs = catalogs
    if catalog_priors_path is None:
        priors, catalogs = _refresh_priors(candidates, cache, live, priors, catalogs)
    searches = {
        sid: collect_literature(
            prepare_candidate(r, assessments.get(sid), priors.get(sid)),
            cache_dir=cache,
            live=live,
            limit=limit,
        )
        for sid, r in candidates.items()
    }
    now = datetime.now(UTC)
    scored = []
    deadlines = [now + _AGE]
    for info in (evidence, catalogs):
        if info["status"] in {"CURRENT", "COMPLETE", "INCOMPLETE"} and info.get("expires_at"):
            deadlines.append(_utc(info["expires_at"]))
    for sid, r in candidates.items():
        search = searches[sid]
        deadlines.extend(
            _utc(q["retrieved_utc"]) + _AGE
            for q in search["queries"]
            if q["status"] in {"COMPLETE", "TRUNCATED", "PARTIAL"}
        )
        scored.append(
            score_candidate(
                r,
                review=reviews.get(sid, {}),
                provenance=assess_provenance(r),
                literature=search,
                assessment=assessments.get(sid),
                prior=priors.get(sid),
                dossier=current_draft_dossier(catalog, r),
                now=now,
            )
        )
    if _snapshot(catalog)[2] != signature:
        raise RuntimeError("Catalog or verification changed during scholarly review")
    for path, info in (
        (assessments_path or _DOCS / "evidence.json", evidence),
        (catalog_priors_path or _DOCS / "catalog-priors.json", static_catalogs),
    ):
        digest = hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else None
        if digest != info["sha256"]:
            raise RuntimeError("Curated inputs changed during scholarly review")
    report = {
        "schema_version": 1,
        "generated_at": now.isoformat(),
        "expires_at": max(now, min(deadlines)).isoformat(),
        "author": {"name": DEFAULT_AUTHOR, "affiliation": DEFAULT_AFFILIATION},
        "scope": "Screening passes only. No submission, independent confirmation or acceptance prediction.",
        "policy": {
            "version": _VERSION,
            "sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            "score_scope": "Independent evidence ratings from 0 to 4. Null means unresolved. No aggregate score.",
        },
        "verification_policy_sha256": POLICY_SHA256,
        "inputs": {"assessments": evidence, "catalog_priors": catalogs},
        "summary": {
            "screened": len(rows),
            "candidates": len(scored),
            "scientifically_qualified": sum(r["scientific_status"] == "READY" for r in scored),
            "ready_for_author_review": sum(r["release"]["ready_for_author_review"] for r in scored),
            "known_orbit": sum(r["prior_status"] == "KNOWN_ORBIT" for r in scored),
        },
        "rows": scored,
    }
    atomic_write(output_path, json.dumps(report, allow_nan=False, ensure_ascii=False, indent=2) + "\n")
    return report
