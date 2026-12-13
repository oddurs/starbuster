"""Check this immutable review snapshot without current code, services or data."""

import hashlib
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read(name):
    value = json.loads((ROOT / name).read_bytes())
    json.dumps(value, allow_nan=False)
    return value


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def files():
    return {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in ROOT.iterdir()
        if p.is_file() and p.name != "manifest.json"
    }


def validate():
    require(files() == read("manifest.json")["files"], "Snapshot file integrity")
    report, basis = read("review.json"), read("basis.json")
    require(report["author"] == {"name": "Oddur Sigurdsson", "affiliation": "Serre AI"}, "Author")
    require(report["policy"]["sha256"] == read("software.json")["sources"]["scholarly.py"], "Review implementation")
    rows = report["rows"]
    ids = {r["source_id"] for r in rows}
    candidates = {sid for sid, r in basis.items() if r["passed"]}
    require(ids == candidates and len(ids) == len(rows), "Candidate inventory")
    summary = report["summary"]
    require(
        summary
        == {
            "screened": len(basis),
            "candidates": len(rows),
            "scientifically_qualified": sum(r["scientific_status"] == "READY" for r in rows),
            "ready_for_author_review": sum(r["release"]["ready_for_author_review"] for r in rows),
            "known_orbit": sum(r["prior_status"] == "KNOWN_ORBIT" for r in rows),
        },
        "Summary",
    )
    query_states = Counter()
    for row in rows:
        sid, evidence = row["source_id"], row["evidence_basis"]
        require(all(evidence[k] == v for k, v in basis[sid]["evidence_basis"].items()), f"Evidence basis: {sid}")
        receipt_basis = [
            {k: q[k] for k in ("query_sha256", "response_sha256", "status", "retrieved_utc")}
            for q in row["search"]["queries"]
        ]
        require(digest(receipt_basis) == row["search_basis_sha256"], f"Search receipt basis: {sid}")
        require(
            set(d["id"] for d in row["dimensions"])
            == {"identity", "search_audit", "prior_comparison", "novelty", "reproducibility"}
            and len(row["dimensions"]) == 5,
            f"Rubric: {sid}",
        )
        require(
            all(d["score"] is None or type(d["score"]) is int and 0 <= d["score"] <= 4 for d in row["dimensions"]),
            f"Score range: {sid}",
        )
        release = row["release"]
        require(
            release["ready_for_author_review"]
            == (release["status"] == "READY_FOR_AUTHOR_REVIEW")
            == (not release["blockers"]),
            f"Release decision: {sid}",
        )
        if release["ready_for_author_review"]:
            require(
                row["scientific_status"] == "READY"
                and row["search"]["coverage_status"] == "COMPLETE"
                and row["venue"]["status"] == "SCOPE_COMPATIBLE"
                and evidence["dossier_sha256"],
                f"Release prerequisites: {sid}",
            )
        query_states.update(q["status"] for q in row["search"]["queries"])
    print(json.dumps({"files": len(files()), **summary, "query_states": dict(query_states)}, sort_keys=True))


if __name__ == "__main__":
    validate()
