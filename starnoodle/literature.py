"""Bounded metadata searches. A match is a reading lead, never a novelty decision."""

from __future__ import annotations

import base64
import hashlib
import json
import math
import os
import re
import threading
import time
import unicodedata
import xml.etree.ElementTree as ET
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlencode
from urllib.request import Request

from starnoodle.integrity import atomic_write, fingerprint
from starnoodle.sources.http import GaiaServiceError, http_fetch
from starnoodle.sources.provenance import exact_source_id

Row = dict[str, Any]
_VERSION = 1
_CACHE_VERSION = 2
_ENDPOINTS = {
    "crossref": "https://api.crossref.org/works",
    "arxiv": "https://export.arxiv.org/api/query",
    "ads": "https://api.adsabs.harvard.edu/v1/search/query",
}
# One connection in this process. Run bulk searches serially across processes and hosts.
_INTERVAL = {"arxiv": 3.0, "crossref": 1.0, "ads": 1.0}
_NEXT: dict[str, float] = {}
_LOCK = threading.Lock()
_SUCCESS = {"COMPLETE", "TRUNCATED"}
_ARXIV = r"(?:[a-zA-Z.-]+/[0-9]{7}|[0-9]{4}\.[0-9]{4,5})"
_GAIA = re.compile(r"\bGaia\s+(E?DR\s*[0-9]+)\s+([0-9]+)\b", re.I)


def _text(value: Any) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Expected nonempty text")
    return " ".join(unicodedata.normalize("NFC", value).split())


def _aliases(candidate: Row) -> list[str]:
    names = candidate.get("aliases", [])
    if names is None:
        names = []
    if not isinstance(names, (list, tuple)):
        raise ValueError("aliases must be a sequence of strings")
    out: dict[str, str] = {}
    for name in (candidate.get("simbad_id"), *names):
        if name is None or name == "":
            continue
        alias = _text(name)
        if (
            len(alias) > 160
            or any(c in alias for c in ('"', "\\"))
            or any(unicodedata.category(c).startswith("C") for c in alias)
        ):
            raise ValueError("Invalid alias")
        out.setdefault(alias.casefold(), alias)
    return list(out.values())


def plan_queries(candidate: Row) -> list[Row]:
    """Search the numeric ID across releases, then names and a shared science topic."""
    sid = str(exact_source_id(candidate["source_id"]))
    kind = _text(candidate.get("classification") or "binary").replace("_", " ").casefold()
    topic = "Gaia astrometric orbit " + (
        "planet" if "planet" in kind else "dark companion" if "dark" in kind else "binary"
    )
    terms = [("identifier", sid), *(("alias", s) for s in _aliases(candidate)), ("topic", topic)]
    plan = []
    for scope, term in terms:
        phrase = f'"{term}"'
        arxiv = " AND ".join(f'all:"{word}"' for word in term.split()) if scope == "topic" else "all:" + phrase
        for provider, query in (
            ("arxiv", arxiv),
            ("crossref", term),
            ("ads", term if scope == "topic" else "abs:" + phrase),
        ):
            plan.append({"provider": provider, "scope": scope, "query": query, "required": provider != "ads"})
    return plan


def _config(plan: Row, limit: int) -> Row:
    provider, q = plan["provider"], plan["query"]
    params = {
        "crossref": {"query.bibliographic": q, "rows": limit},
        "arxiv": {"search_query": q, "start": 0, "max_results": limit},
        "ads": {"q": q, "rows": limit, "start": 0, "fl": "bibcode,doi,identifier,title,year,abstract"},
    }[provider]
    url = _ENDPOINTS[provider] + "?" + urlencode(params)
    return {**plan, "url": url, "version": _CACHE_VERSION, "limit": limit}


def _fetch(provider: str, url: str, token: str, timeout: float) -> bytes:
    request = Request(url, headers={"User-Agent": "starnoodle/0.1"})
    if provider == "ads":
        request.add_unredirected_header("Authorization", "Bearer " + token)
    with _LOCK:
        now = time.monotonic()
        scheduled = max(now, _NEXT.get(provider, 0.0))
        _NEXT[provider] = scheduled + _INTERVAL[provider]
        delay = scheduled - now
    if delay > 0:
        time.sleep(delay)
    return http_fetch(request, timeout=timeout, retries=3, backoff=0.5, label=provider)


def _records(provider: str, raw: bytes) -> tuple[int, list[Any]]:
    if provider == "arxiv":
        if b"<!DOCTYPE" in raw or b"<!ENTITY" in raw:
            raise ValueError("Unexpected feed declaration")
        feed = ET.fromstring(raw.decode("utf-8"))
        ns = "{http://a9.com/-/spec/opensearch/1.1/}"
        if feed.tag != "{http://www.w3.org/2005/Atom}feed" or feed.findtext(ns + "startIndex") != "0":
            raise ValueError("Expected first page of Atom feed")
        total = int(_text(feed.findtext(ns + "totalResults")))
        records = feed.findall("{http://www.w3.org/2005/Atom}entry")
        if any("api/errors" in str(entry.findtext("{*}id")) for entry in records):
            raise ValueError("arXiv API error")
    else:
        obj = json.loads(raw)
        if provider == "crossref":
            if obj["status"] != "ok" or obj["message-type"] != "work-list":
                raise ValueError("Unexpected Crossref response")
            total = obj["message"]["total-results"]
            records = obj["message"]["items"]
        else:
            if obj["responseHeader"]["status"] != 0 or obj["response"]["start"] != 0:
                raise ValueError("Unexpected ADS response")
            total = obj["response"]["numFound"]
            records = obj["response"]["docs"]
    if type(total) is not int or total < 0 or not isinstance(records, list) or len(records) > total:
        raise ValueError("Invalid result counts")
    return total, records


def _identity(candidate: Row, text: str) -> Row:
    sid = str(exact_source_id(candidate["source_id"]))
    text = _text(re.sub(r"<[^>]*>", " ", text))
    gaia = [(release.upper().replace(" ", ""), number) for release, number in _GAIA.findall(text)]
    exact = ("DR4", sid) in gaia
    number = bool(re.search(rf"(?<!\w){sid}(?!\w)", text))
    aliases = [name for name in _aliases(candidate) if re.search(rf"(?<!\w){re.escape(name)}(?!\w)", text, re.I)]
    ambiguous = (number and not exact) or (bool(aliases or exact) and any(pair != ("DR4", sid) for pair in gaia))
    status = "AMBIGUOUS" if ambiguous else "IDENTIFIER" if exact else "ALIAS" if aliases else "NONE"
    return {
        "status": status,
        "matched": ([sid] if number else []) + aliases,
        "gaia_designations": [f"Gaia {release} {value}" for release, value in gaia],
    }


def _hit(provider: str, item: Any, candidate: Row) -> Row:
    doi = arxiv = bibcode = None
    year: int | None
    if provider == "arxiv":
        title = _text(item.findtext("{*}title"))
        abstract = item.findtext("{*}summary") or ""
        link = _text(item.findtext("{*}id"))
        if not link.startswith(("https://arxiv.org/abs/", "http://arxiv.org/abs/")):
            raise ValueError("Unrecognized Atom entry ID")
        arxiv = link.split("/abs/")[-1]
        doi = item.findtext("{http://arxiv.org/schemas/atom}doi")
        year = datetime.fromisoformat(_text(item.findtext("{*}published"))).year
    else:
        if not isinstance(item, dict) or not isinstance(item.get("title"), list):
            raise ValueError("Missing title")
        title = _text(item["title"][0])
        abstract = item.get("abstract") or ""
        if provider == "crossref":
            doi = _text(item["DOI"])
            pub = item.get("published")
            parts = pub.get("date-parts") if isinstance(pub, dict) else None
            if isinstance(parts, list) and parts and isinstance(parts[0], list) and parts[0]:
                year = parts[0][0]
            else:
                year = None
        else:
            bibcode = _text(item["bibcode"])
            if not re.fullmatch(r"[0-9]{4}", str(item["year"])):
                raise ValueError("Invalid ADS year")
            year = int(item["year"])
            doi = (item.get("doi") or [None])[0]
            arxiv = next(
                (s[6:] for s in item.get("identifier", []) if isinstance(s, str) and s.lower().startswith("arxiv:")),
                None,
            )
    if year is not None and (type(year) is not int or not 1000 <= year <= 9999):
        raise ValueError("Invalid year")
    if doi is not None:
        doi = _text(doi).lower()
        for prefix in ("https://doi.org/", "http://doi.org/", "https://dx.doi.org/", "http://dx.doi.org/", "doi:"):
            if doi.startswith(prefix):
                doi = doi[len(prefix) :].strip()
                break
        if not re.fullmatch(r"10\.[0-9]{4,9}/\S+", doi):
            raise ValueError("Invalid DOI")
    if arxiv is not None:
        arxiv = re.sub(r"v[0-9]+$", "", arxiv)
        if not re.fullmatch(_ARXIV, arxiv):
            raise ValueError("Invalid arXiv identifier")
    url = (
        "https://doi.org/" + quote(doi, safe="/")
        if doi
        else "https://arxiv.org/abs/" + arxiv
        if arxiv
        else "https://ui.adsabs.harvard.edu/abs/" + quote(str(bibcode), safe="")
    )
    return {
        "doi": doi,
        "arxiv_id": arxiv,
        "bibcode": bibcode,
        "title": title,
        "year": year,
        "url": url,
        "identity_evidence": _identity(candidate, title + " " + abstract),
    }


def _parse(result: Row, raw: bytes, candidate: Row) -> None:
    total, records = _records(result["provider"], raw)
    if len(records) > result["limit"]:
        raise ValueError("Too many records")
    hits = []
    for item in records:
        try:
            hits.append(_hit(result["provider"], item, candidate))
        except (ValueError, TypeError, KeyError, IndexError, AttributeError):
            continue
    partial = len(hits) != len(records) or len(records) < min(total, result["limit"])
    truncated = total > len(records)
    result.update(
        status="PARTIAL" if partial else "TRUNCATED" if truncated else "COMPLETE",
        total=total,
        returned=len(records),
        hits=hits,
        truncated=truncated,
        error="IncompleteRecords" if partial else None,
    )


def _one(config: Row, candidate: Row, cache: Path, live: bool, max_age_days: int, timeout: float) -> Row:
    key = fingerprint(config)
    path = cache / (key + ".json")
    result = {
        **config,
        "query_sha256": key,
        "status": "MISSING",
        "retrieved_utc": None,
        "response_sha256": None,
        "hits": [],
        "total": None,
        "returned": 0,
        "truncated": None,
        "error": None,
        "cached": False,
    }
    provider = config["provider"]
    token = os.environ.get("ADS_DEV_KEY", "").strip()
    if provider == "ads" and not token:
        return {**result, "status": "UNAVAILABLE", "error": "MissingCredential"}
    if path.exists():
        try:
            saved = json.loads(path.read_bytes())
            if (
                saved["config"] != config
                or fingerprint({"config": config, "receipt": saved["receipt"]}) != saved["receipt_sha256"]
            ):
                raise ValueError("Mismatched receipt")
            receipt = saved["receipt"]
            if receipt["status"] not in {*_SUCCESS, "PARTIAL", "ERROR", "MALFORMED"}:
                raise ValueError("Invalid receipt status")
            stamp = datetime.fromisoformat(receipt["retrieved_utc"])
            age = datetime.now(UTC) - stamp
            if age < timedelta() or stamp.utcoffset() != timedelta():
                raise ValueError("Invalid timestamp")
            result.update(
                cached=True, retrieved_utc=receipt["retrieved_utc"], response_sha256=receipt["response_sha256"]
            )
            if age > timedelta(days=max_age_days):
                result.update(status="STALE", error="Expired")
            elif receipt["status"] in {"ERROR", "MALFORMED"}:
                result.update(status=receipt["status"], error=receipt["error"])
            else:
                raw = base64.b64decode(receipt["body"], validate=True)
                if hashlib.sha256(raw).hexdigest() != receipt["response_sha256"]:
                    raise ValueError("Mismatched response")
                _parse(result, raw, candidate)
                if receipt["status"] != result["status"]:
                    raise ValueError("Invalid receipt status")
        except (OSError, KeyError, ValueError, TypeError, IndexError, ET.ParseError):
            result.update(
                status="MALFORMED",
                error="InvalidCache",
                hits=[],
                returned=0,
                truncated=None,
                total=None,
                retrieved_utc=None,
                response_sha256=None,
            )
    if not live or result["status"] in _SUCCESS:
        return result
    result.update(cached=False, response_sha256=None, error=None, hits=[], total=None, returned=0, truncated=None)
    body = None
    try:
        raw = _fetch(provider, config["url"], token, timeout)
        result["response_sha256"] = hashlib.sha256(raw).hexdigest()
        if token and token.encode() in raw:
            raise ValueError("Sensitive reply")
        _parse(result, raw, candidate)
        body = base64.b64encode(raw).decode()
    except (GaiaServiceError, OSError) as exc:
        result.update(status="ERROR", error=type(exc).__name__)
    except (ValueError, TypeError, KeyError, IndexError, ET.ParseError) as exc:
        result.update(status="MALFORMED", error=type(exc).__name__)
    result["retrieved_utc"] = datetime.now(UTC).isoformat()
    receipt = {k: result[k] for k in ("retrieved_utc", "response_sha256", "status", "error")}
    receipt["body"] = body
    atomic_write(
        path,
        json.dumps(
            {
                "config": config,
                "receipt": receipt,
                "receipt_sha256": fingerprint({"config": config, "receipt": receipt}),
            },
            allow_nan=False,
        ),
    )
    return result


def _merge(queries: list[Row]) -> list[Row]:
    merged: list[Row] = []
    fields = ("doi", "arxiv_id", "bibcode")
    for query in queries:
        for hit in query["hits"]:
            # Require shared stable identifiers. Titles alone can merge unrelated works.
            matches = [m for m in merged if any(hit[k] and hit[k] == m[k] for k in fields)]
            source = {k: query[k] for k in ("provider", "query_sha256", "scope", "url")}
            source["identity_evidence"] = hit["identity_evidence"]
            source["response_sha256"] = query["response_sha256"]
            if not matches or any(len({m[k] for m in [*matches, hit] if m[k]}) > 1 for k in fields):
                merged.append({**hit, "provenance": [source]})
                continue
            first = matches[0]
            first["provenance"].append(source)
            for other in matches[1:]:
                first["provenance"].extend(other["provenance"])
                merged.remove(other)
            for field in fields:
                first[field] = next((m[field] for m in [*matches, hit] if m[field]), None)
            first["identity_evidence"] = max(
                (s["identity_evidence"] for s in first["provenance"]),
                key=lambda row: ("NONE", "ALIAS", "IDENTIFIER", "AMBIGUOUS").index(row["status"]),
            )
    return merged


def collect_literature(
    candidate: Row, *, cache_dir: Path, live: bool = False, limit: int = 20, max_age_days: int = 30, timeout: float = 20
) -> Row:
    """Collect one page per query. Re-evaluate matches against this target on every cache read."""
    if (
        type(limit) is not int
        or not 1 <= limit <= 100
        or type(max_age_days) is not int
        or not 0 <= max_age_days <= 999999999
    ):
        raise ValueError("Expected page size 1 to 100 and nonnegative cache duration in days")
    if type(live) is not bool or type(timeout) not in (int, float) or not math.isfinite(timeout) or timeout <= 0:
        raise ValueError("Expected boolean live and a positive finite timeout")
    plan = [_config(p, limit) for p in plan_queries(candidate)]
    queries = [_one(c, candidate, Path(cache_dir), live, max_age_days, timeout) for c in plan]
    required = [q for q in queries if q["required"]]
    complete = all(q["status"] == "COMPLETE" for q in required)
    coverage = "COMPLETE" if complete else "INCOMPLETE"
    retrieved = sum(q["status"] in _SUCCESS for q in required)
    return {
        "schema_version": _VERSION,
        "source_id": str(exact_source_id(candidate["source_id"])),
        "config": {"version": _CACHE_VERSION, "limit": limit, "max_age_days": max_age_days, "timeout": timeout},
        "plan_sha256": fingerprint(plan),
        "queries": queries,
        "hits": _merge(queries),
        "status": coverage,
        "coverage_status": coverage,
        "retrieval_status": "COMPLETE" if retrieved == len(required) else "INCOMPLETE",
        "coverage_scope": "Only the planned public Crossref and arXiv queries. ADS is optional. Metadata matches require human review.",
        "novelty_established": False,
        "counts": {
            "planned": len(queries),
            "required": len(required),
            "required_retrieved": retrieved,
            "required_complete": sum(q["status"] == "COMPLETE" for q in required),
            "truncated": sum(q["truncated"] is True for q in queries),
        },
    }
