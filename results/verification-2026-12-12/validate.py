"""Check the recorded decisions, draft claims and file hashes without network access."""

from collections import Counter
import hashlib
import json
from pathlib import Path


def read(path):
    return json.loads(path.read_text(), parse_constant=lambda value: (_ for _ in ()).throw(ValueError(value)))


def main():
    root = Path(__file__).resolve().parent
    repo = root.parents[1]
    manifest = read(root / "manifest.json")
    for name, expected in manifest["sha256"].items():
        assert hashlib.sha256((repo / name).read_bytes()).hexdigest() == expected, name
    report = read(repo / "results/verification-pipeline.json")
    assert report["author"] == {"name": "Oddur Sigurdsson", "affiliation": "Serre AI"}
    assert len(report["rows"]) == 101
    assert all(row["current"] for row in report["rows"])
    passed = [row for row in report["rows"] if row["primary_passed"]]
    assert len(passed) == 38
    assert Counter(row["validation"]["status"] for row in passed) == {"PASS": 17, "FAIL": 13, "WARN": 7, "ERROR": 1}
    assert Counter(row["qualification"]["status"] for row in report["rows"]) == {"READY": 2, "BLOCKED": 99}
    ready = {row["source_id"]: row for row in report["rows"] if row["qualification"]["status"] == "READY"}
    assert set(ready) == {"1864682733293254016", "4478420918484111360"}
    jobs = [job for job in report["writer_jobs"] if job["status"] != "superseded"]
    assert len(jobs) == 2 and all(job["status"] == "written" for job in jobs)
    facts = 0
    for job in jobs:
        sid, key = job["source_id"], job["dossier_sha256"]
        assert ready[sid]["dossier_sha256"] == key
        bundle = root / "drafts" / sid / key
        draft = read(bundle / "manifest.json")
        assert draft["status"] == "DRAFT_UNSUBMITTED"
        assert draft["author"] == report["author"]
        assert draft["policy_sha256"] == report["policy_sha256"]
        assert draft["dossier_sha256"] == key
        for name, expected in draft["files"].items():
            assert hashlib.sha256((bundle / name).read_bytes()).hexdigest() == expected
        assert hashlib.sha256((bundle / "evidence.json").read_bytes()).hexdigest() == key
        dossier = read(bundle / "evidence.json")
        assert dossier["qualification"] == ready[sid]["qualification"]
        assert dossier["validation"] == ready[sid]["validation"]
        assert dossier["provenance"] == ready[sid]["provenance"]
        assert dossier["candidate"]["verification"]["nss_status"]["publication_status"] == "SB1_UPGRADED"
        for fact in read(bundle / "claim-ledger.json")["facts"]:
            value = dossier
            for part in fact["pointer"].split("/")[1:]:
                value = value[part]
            assert fact["value"] == value
            facts += 1
        for name, expected in dossier["producer"].items():
            assert hashlib.sha256((repo / "starnoodle" / name).read_bytes()).hexdigest() == expected
        for name, expected in dossier["candidate"]["verification"]["provenance"]["software"].items():
            assert hashlib.sha256((repo / "starnoodle" / name).read_bytes()).hexdigest() == expected
    assert read(root / "primary-comparison.json")["changes"] == []
    replay = read(root / "replay.json")
    assert replay["writer"]["written"] == 0 and replay["writer"]["reused"] == 2
    assert replay["evaluation"]["validation_cached"] == 37
    assert replay["evaluation"]["validation_computed"] == 1
    print(f"PASS: 101 decisions, 38 predictive tests, 2 unsubmitted drafts, {facts} claim pointers, unchanged primary fits, replay reused both drafts.")


if __name__ == "__main__":
    main()
