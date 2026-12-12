"""Check the retained engine run without archive access."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def read(name: str):
    def reject(value: str):
        raise ValueError(f"Nonfinite JSON: {name}: {value}")

    return json.loads((ROOT / name).read_text(), parse_constant=reject)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive-root", type=Path)
    args = parser.parse_args()
    manifest = read("manifest.json")
    for name, digest in manifest["sha256"].items():
        require(hashlib.sha256((ROOT / name).read_bytes()).hexdigest() == digest, f"Changed file: {name}")
    screen = read("screen.json")
    require((screen["fitted"], screen["passed"], screen["failed"]) == (101, 38, 3), "Screen totals")
    coverage = read("coverage.json")
    require(coverage["residual_status"] == {"scored": 98, "excluded": 3}, "Residual outcomes")
    require(len(coverage["residuals"]) == 101 and len(coverage["posteriors"]) == 38, "Coverage rows")
    verify = read("verification.json")
    require(verify["counts"] == {"PASS": 6, "WARN": 21, "FAIL": 11}, "Verification totals")
    catalog = read("../discoveries.json")
    require(len(catalog["discoveries"]) == 38 and len(catalog["rejected"]) == 63, "Public rows")
    require(sum(catalog["summary"]["queued"].values()) == 33, "Queue size")
    for row in catalog["discoveries"]:
        require(isinstance(row["source_id"], str), "Source ID type")
        report = row["verification"]
        require(report["overall_status"] == verify["sources"][row["source_id"]]["overall_status"], "Stale verification")
        require(report["n_tested"] == report["n_pass"] + report["n_warn"] + report["n_fail"], "Tested count")
        if report["coverage_status"] != "COMPLETE":
            require(report["overall_status"] != "PASS", "Incomplete PASS")
    for row in catalog["rejected"]:
        if row["mode"] == "error":
            require(row["fit_attempts"] == 3, "Retry state not exported")
    nss = read("nss.json")
    require(len(nss["sources"]) == 334 and len(nss["queries"]) == 5, "NSS query coverage")
    require(all(q["status"] == "COMPLETE" for q in nss["queries"]), "NSS query failure")
    with (ROOT / "../../docs/research-2026-12-12/vimo.csv").open() as stream:
        vimo = list(csv.DictReader(stream))
    require(len(vimo) == 200, "VIMO cohort size")
    require(
        all(nss["sources"][r["source_id"]]["publication_status"] == "PUBLISHED_ASTRO" for r in vimo),
        "VIMO classification",
    )
    calibration = read("calibration.json")
    far = calibration["far"]
    require((far["n_completed"], far["n_failed"], far["n_false_positives"]) == (40, 0, 0), "Null counts")
    require(math.isclose(far["far_upper_95cl"], 1 - 0.05 ** (1 / 40)), "Binomial bound")
    completeness = calibration["completeness"]
    require((completeness["n_completed"], completeness["n_recovered"]) == (90, 46), "Recovery counts")
    require(
        calibration["adversarial"]["n_rejected"] == calibration["adversarial"]["n_adversarial"] == 7,
        "Adversarial outcomes",
    )
    require(read("resume.json")[-1] == {"fitted": 0, "skipped": 101, "passed": 38, "failed": 0}, "Resume did work")
    inputs = read("inputs.json")
    require(not inputs["changed_primary_quantities"], "Primary fits changed")
    require(len(inputs["source_inputs"]) == 134, "Input cohort")
    count = 0
    if args.archive_root:
        for row in inputs["source_inputs"]:
            for file in row["files"].values():
                path = args.archive_root / file["path"]
                require(hashlib.sha256(path.read_bytes()).hexdigest() == file["sha256"], f"Changed input: {path.name}")
                count += 1
        require(count == 123, "Input file count")
    print(f"{len(manifest['sha256'])} artifact/source hashes passed; {count} raw inputs checked.")
    print("101 fits, 98 residual scores, 38 posteriors, verification 6/21/11; 33 queued.")
    print("40/40 nulls completed, 46/90 recoveries, 7/7 adversarial rejections, 200 VIMO matches.")
    print("Public JSON, coverage, bounded retries and unchanged primary quantities passed.")


if __name__ == "__main__":
    main()
