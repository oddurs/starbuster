"""Validate the committed release record without network access."""

import argparse
import gzip
import hashlib
import json
from collections import Counter
from pathlib import Path


def reject_constant(value):
    raise ValueError(f"nonstandard JSON constant: {value}")


def read(path):
    return json.loads(path.read_text(), parse_constant=reject_constant)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive-root", type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    manifest = read(root / "manifest.json")
    for name, digest in manifest["sha256"].items():
        assert hashlib.sha256((root / name).read_bytes()).hexdigest() == digest, name
    for path in root.rglob("*.json"):
        read(path)
    catalog = read(root.parent / "discoveries.json")
    rows = catalog["discoveries"] + catalog["rejected"]
    assert len(rows) == 101 and len(catalog["discoveries"]) == 38
    assert all(isinstance(r["source_id"], str) for r in rows)
    assert all(r.get("plot_path") and (root.parents[1] / r["plot_path"]).is_file() for r in catalog["discoveries"])
    scored = [r for r in rows if r.get("residual_status") == "scored"]
    assert len(scored) == 98 and all(r.get("astrometry_mask") for r in scored)
    assert Counter(r["residual_scan_context"]["status"] for r in scored) == {"PASS": 64, "WARN": 8, "FAIL": 26}
    assert all(
        r["posterior"]["assumptions"]["mask"] == "exact retained fit observations" for r in catalog["discoveries"]
    )
    assert all(not r["residual_scan_context"]["automatic_veto"] for r in scored)

    inputs = read(root / "inputs.json")
    assert inputs["n_targets"] == 134 and len(inputs["inputs"]) == 123
    checked = 0
    if args.archive_root:
        for entry in inputs["inputs"]:
            assert hashlib.sha256((args.archive_root / entry["path"]).read_bytes()).hexdigest() == entry["sha256"]
            checked += 1

    motion = read(root / "eclipse-motion.json")
    assert len(motion["targets"]) == 134
    states = Counter(r["status"] for r in motion["targets"].values())
    assert states == {"scored": 5, "excluded": 128, "error": 1}
    assert all(not r["promoted"] for r in motion["targets"].values())
    for result in motion["targets"].values():
        for model in result.get("models", {}).values():
            if model["status"] == "scored":
                assert len(model["folds"]) == 5
                indices = [i for fold in model["folds"] for i in fold["test_rows"]]
                assert sorted(indices) == list(range(result["n_transits"]))
                assert all(
                    fold["fit"]["n_train"] + len(fold["test_rows"]) == result["n_transits"] for fold in model["folds"]
                )
    coverage = read(root / "eclipse-coverage.json")
    assert coverage["evaluated_light_models"] == 202 and coverage["matched_vimo"] == 194
    assert len(set(coverage["development"]) | set(coverage["held_out"])) == 200
    assert not set(coverage["development"]) & set(coverage["held_out"])
    query = read(root / "eclipse-queries.json")
    assert query["requested"] == 334 and all(q["status"] == "complete" for q in query["batches"])

    reference = read(root / "orbitize/comparison.json")
    assert len(reference["cases"]) == 6
    assert all(
        c["max_delta_mas"] < 0.001
        and c["max_delta_formal_sigma"] < 0.01
        and abs(c["reference_minus_fit_loglike"]) < 1e-6
        for c in reference["cases"]
    )
    payload = json.loads(
        gzip.decompress((root / "residual-calibration/outcomes.json.gz").read_bytes()), parse_constant=reject_constant
    )
    assert len(payload["cadences"]) == 91 and len(payload["trials"]) == 728
    cases = Counter(t["case"] for t in payload["trials"])
    assert len(cases) == 8 and set(cases.values()) == {91}
    summary = read(root / "residual-calibration/summary.json")["summary"]
    assert summary == payload["summary"]
    for case in cases:
        selected = [t for t in payload["trials"] if t["case"] == case]
        stages = ("orbit", "acceleration", "residual")
        alerts = sum(any(t[s]["status"] == "pass" for s in stages) for t in selected)
        incomplete = sum(any(t[s]["status"] in {"error", "blocked"} for s in stages) for t in selected)
        assert alerts == summary[case]["n_any_alert"] and incomplete == summary[case]["n_incomplete"]
    audit = read(root / "residual-calibration/alerts.json")
    assert len(audit) == 22 and all(a["before_subtraction"] == "FAIL" for a in audit)
    assert Counter(a["angle"] for a in audit if a["stage"] == "residual") == {"PASS": 4, "WARN": 2, "FAIL": 1}
    if args.archive_root:
        for entry in payload["cadences"]:
            path = args.archive_root / "2026-12-12-release/raw" / entry["file"]
            assert hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"]
            checked += 1
    print(f"{len(manifest['sha256'])} artifact/source hashes passed; {checked} raw file checks.")
    print("101 fits, 98 exact masks and residual contexts, 38 exact-observation posteriors.")
    print("728 trials on 91 cadences; 22 original-position artifact failures retained.")
    print("Eclipse outcomes 5 scored / 128 excluded / 1 error; six external predictions within tolerance.")


if __name__ == "__main__":
    main()
