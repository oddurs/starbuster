"""Validate a completed snapshot using only files in its own directory."""

import hashlib
import json
import re
from collections import Counter
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
PAYLOAD = {"claim-ledger.json", "references.json", "evidence.json", "manuscript.tex", "manuscript.md"}
DATA = {
    "pipeline.json",
    "discoveries.json",
    "software.json",
    "policy.json",
    "calibration.json",
    "baseline.json",
    "replay.json",
}
Row = dict[str, Any]


def check(condition: Any, context: str) -> None:
    if not condition:
        raise ValueError(context)


def read(path: Path) -> Any:
    value = json.loads(path.read_bytes())
    json.dumps(value, allow_nan=False)
    return value


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def file_index(root: Path) -> dict[str, str]:
    files = {}
    for path in root.rglob("*"):
        check(not path.is_symlink(), f"link: {path}")
        if path.is_file() and path != root / "manifest.json" and "__pycache__" not in path.parts:
            files[path.relative_to(root).as_posix()] = sha(path)
    return files


def lookup(dossier: Row, pointer: str) -> Any:
    check(pointer.startswith("/"), pointer)
    item: Any = dossier
    for key in pointer[1:].split("/"):
        item = item[key]
    return item


def check_draft(root: Path, report: Row, row: Row, candidate: Row, software: Row) -> int:
    sid, key = row["source_id"], row["dossier_sha256"]
    path = root / "drafts" / sid / key
    manifest = read(path / "manifest.json")
    check(manifest["schema_version"] == 1 and manifest["status"] == "DRAFT_UNSUBMITTED", sid)
    check(manifest["source_id"] == sid and manifest["policy_sha256"] == report["policy_sha256"], sid)
    check(manifest["files"] == {name: sha(path / name) for name in PAYLOAD}, sid)
    check(manifest["files"]["evidence.json"] == key == manifest["dossier_sha256"], sid)
    dossier = read(path / "evidence.json")
    ledger = read(path / "claim-ledger.json")
    check(dossier["source_id"] == sid == ledger["source_id"] and ledger["dossier_sha256"] == key, sid)
    check(dossier["author"] == report["author"] == manifest["author"], sid)
    check(dossier["candidate"] == candidate and dossier["policy_version"] == report["policy_version"], sid)
    check(all(dossier[k] == row[k] for k in ("qualification", "validation", "provenance")), sid)
    check(dossier["references"] == read(path / "references.json"), sid)
    check(ledger["claim_scope"] == dossier["claim_scope"] and ledger["facts"], sid)
    for name in ("allowed_claims", "prohibited_claims", "submission_blockers"):
        check(ledger[name] and ledger[name] == row["qualification"][name], sid)
    for name in ("writer.py", "pipeline.py", "qualification.py"):
        check(dossier["producer"][name] == software["sources"][name], sid)
    for pointer in ledger["context_pointers"]:
        lookup(dossier, pointer)
    for fact in ledger["facts"]:
        check(lookup(dossier, fact["pointer"]) == fact["value"], fact["pointer"])
    return len(ledger["facts"])


def summarize(root: Path) -> Row:
    index = file_index(root)
    expected = DATA | {"README.md", "snapshot.py", "validate.py"}
    report = read(root / "pipeline.json")
    catalog = read(root / "discoveries.json")
    software = read(root / "software.json")
    policy = read(root / "policy.json")
    baseline = read(root / "baseline.json")
    calibration = read(root / "calibration.json")
    check(report["schema_version"] == 1 and report["policy_version"] == policy["version"], "policy version")
    check(report["author"] == {"name": "Oddur Sigurdsson", "affiliation": "Serre AI"}, "credit")
    digest = hashlib.sha256(json.dumps(policy, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    check(digest == report["policy_sha256"], "policy digest")
    rows = {r["source_id"]: r for r in report["rows"]}
    candidates = {r["source_id"]: r for r in catalog["discoveries"] + catalog["rejected"]}
    size = len(rows)
    check(size == len(report["rows"]) == len(catalog["discoveries"]) + len(catalog["rejected"]), "duplicate ID")
    check(rows.keys() == candidates.keys() == baseline["rows"].keys() and size, "cohort mismatch")
    for name, passed in (("discoveries", True), ("rejected", False)):
        check(all(r["passed"] is passed for r in catalog[name]), name)
    totals = catalog["summary"]
    check(
        totals["screened"] == size
        and totals["passed"] == len(catalog["discoveries"])
        and totals["rejected"] == len(catalog["rejected"]),
        "catalog totals",
    )

    changes, ready = {}, {}
    facts = 0
    for sid, row in rows.items():
        check(re.fullmatch(r"[1-9][0-9]{0,18}", sid) and int(sid) < 2**63, sid)
        candidate, q = candidates[sid], row["qualification"]
        check(row["current"] is True and row["primary_passed"] is candidate["passed"], sid)
        check(q["source_id"] == sid and q["policy_sha256"] == digest and q["policy_version"] == policy["version"], sid)
        failed = [c["name"] for c in q["checks"] if c["satisfied"] is not True]
        check(q["checks"] and failed == q["reasons"] and q["status"] == ("BLOCKED" if failed else "READY"), sid)
        diffs = {
            f: candidate.get(f)
            for f, old in zip(baseline["fields"], baseline["rows"][sid], strict=True)
            if candidate.get(f) != old
        }
        if diffs:
            changes[sid] = diffs
        key = row["dossier_sha256"]
        if failed:
            check(key is None, sid)
            continue
        check(candidate["passed"] and row["provenance"]["status"] == row["validation"]["status"] == "PASS", sid)
        check(re.fullmatch("[0-9a-f]{64}", key), sid)
        ready[sid] = key
        expected.update(f"drafts/{sid}/{key}/{name}" for name in PAYLOAD | {"manifest.json"})
        facts += check_draft(root, report, row, candidate, software)
    jobs = [j for j in report["writer_jobs"] if j["status"] != "superseded"]
    check(
        len(jobs) == len(ready)
        and all(j["status"] == "written" and ready.get(j["source_id"]) == j["dossier_sha256"] for j in jobs)
        and {j["source_id"] for j in jobs} == ready.keys(),
        "writer mismatch",
    )
    check(index.keys() == expected, f"unexpected or absent files: {index.keys() ^ expected}")
    for name in expected - {"README.md", "validate.py", "snapshot.py"}:
        check(not re.search(rb"/(?:home|Users|tmp|private|root|mnt|var/folders)/", (root / name).read_bytes()), name)
    for kind, count in (("far", "n_null"), ("completeness", "n_injections")):
        group = calibration[kind]
        check(group["n_completed"] + group["n_failed"] == group[count] == group["n_eligible"], kind)
    primary = [r for r in rows.values() if r["primary_passed"]]
    replay = read(root / "replay.json")
    failed_fits = sum(candidate["mode"] == "error" for candidate in candidates.values())
    check(replay["screen"]["fitted"] == replay["screen"]["failed"] == failed_fits, "failed fit retry")
    check(replay["screen"]["skipped"] + failed_fits == size, "completed fit cache replay")
    check(
        replay["posteriors"]["sampled"] == 0 and replay["posteriors"]["cached"] == len(primary),
        "posterior cache replay",
    )
    check(replay["writer"]["written"] == 0 and replay["writer"]["reused"] == len(ready), "writer cache replay")
    check(replay["writer"]["error"] == 0, "writer replay error")
    return {
        "schema_version": 1,
        "sha256": index,
        "screened": size,
        "passed": len(primary),
        "verification": dict(
            Counter((r.get("verification") or {}).get("overall_status", "MISSING") for r in catalog["discoveries"])
        ),
        "validation": dict(Counter(r["validation"]["status"] for r in primary)),
        "qualification": dict(Counter(r["qualification"]["status"] for r in rows.values())),
        "written": ready,
        "facts": facts,
        "changed_primary_fields": changes,
    }


if __name__ == "__main__":
    summary = summarize(ROOT)
    check(summary == read(ROOT / "manifest.json"), "manifest hashes or derived counts changed")
    print(json.dumps({k: v for k, v in summary.items() if k not in {"sha256", "changed_primary_fields"}}))
    print(f"Validated {len(summary['sha256'])} files. Changed primary rows: {len(summary['changed_primary_fields'])}.")
