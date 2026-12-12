"""Validate the committed RV experiment without live archive access."""

import argparse
from collections import Counter
from contextlib import closing
import gzip
import hashlib
import json
import math
from pathlib import Path
import sqlite3


def read(path):
    data = path.read_bytes()
    if path.suffix == ".gz":
        data = gzip.decompress(data)
    return json.loads(data, parse_constant=lambda value: (_ for _ in ()).throw(ValueError(value)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive-root", type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    repo = root.parents[1]
    manifest = read(root / "manifest.json")
    for file, digest in manifest["sha256"].items():
        assert hashlib.sha256((repo / file).read_bytes()).hexdigest() == digest, file
    results = read(root / "catalog-rv-modes.json.gz")
    assert len(results) == 134
    assert Counter(r["status"] for r in results.values()) == {"scored": 22, "excluded": 112}
    scored = {sid: r for sid, r in results.items() if r["status"] == "scored"}
    starts = [t for r in scored.values() for t in r["trials"]]
    assert Counter(t["status"] for t in starts) == {"converged": 244, "error": 20}
    assert sum(any(t["status"] == "error" for t in r["trials"]) for r in scored.values()) == 8
    assert sum(len(r["modes"]) for r in scored.values()) == 222
    assert sum(r["n_rv"] for r in scored.values()) == 803
    assert all(not r["promoted"] for r in results.values())
    public = read(repo / "results/discoveries.json")
    rows = public["discoveries"] + public["rejected"]
    assert len(rows) == 101 and len(public["discoveries"]) == 38
    published = {r["source_id"]: r["rv_modes"] for r in rows if r["rv_modes"]["status"] == "scored"}
    assert set(published) == set(scored)
    predictions = 0
    for sid, r in scored.items():
        assert r["n_rv"] == len(r["rv_mask"]["transit_ids"]) == len(r["rv_mask"]["retained_rows"])
        assert r["n_rv"] == r["rv_mask"]["n_input"]
        assert len(r["predictions"]) == 181
        assert len(r["trials"]) == r["config"]["top_k"] == 12
        for mode in [r["constant"], *r["modes"]]:
            assert math.isclose(mode["bic"], mode["neg2loglik"] + mode["k"] * math.log(r["n_rv"]), abs_tol=1e-8)
        for mode in r["modes"]:
            assert math.isclose(mode["delta_bic"], mode["bic"] - r["modes"][0]["bic"], abs_tol=1e-8)
            assert math.isclose(mode["dbic_vs_const"], r["constant"]["bic"] - mode["bic"], abs_tol=1e-8)
        for point in r["predictions"]:
            v = point["rv_kms"]
            predictions += len(v)
            assert len(v) == len(r["modes"])
            assert math.isclose(point["spread_kms"], max(v) - min(v), abs_tol=1e-10)
            assert math.isclose(point["top_two_gap_kms"], abs(v[0] - v[1]), abs_tol=1e-10)
        peak = max(r["predictions"], key=lambda p: p["top_two_gap_kms"])
        assert published[sid]["predictions"] == [peak]
        assert published[sid]["prediction_grid_summary"]["n_epochs"] == 181
        assert published[sid]["modes"] == r["modes"]
    assert predictions == 40182
    summary = read(root / "catalog-summary.json")
    assert summary["resume"] == {"scored": 22, "excluded": 112, "error": 0, "cached": 134}
    assert summary["primary_fit_records_unchanged"] == 101
    cohort = read(root / "calibration.json.gz")
    plan = read(root / "calibration-plan.json")
    assert len(cohort["trials"]) == 90 and len(plan["cadences"]) == 18
    assert cohort["summary"] == read(root / "calibration-summary.json")
    assert (
        cohort["summary"]["solver_sha256"]
        == hashlib.sha256((repo / "starnoodle/solvers/rv_modes.py").read_bytes()).hexdigest()
    )
    assert cohort["summary"]["plan_sha256"] == hashlib.sha256((root / "calibration-plan.json").read_bytes()).hexdigest()
    assert {(r["source_id"], r["case"]) for r in cohort["trials"]} == {
        (c["source_id"], case) for c in plan["cadences"] for case in plan["cases"]
    }
    failed = sum(t["status"] == "error" for r in cohort["trials"] for t in r["trials"])
    assert failed == 105
    for case, counts in cohort["summary"]["by_case"].items():
        cases = [r for r in cohort["trials"] if r["case"] == case]
        assert counts["n_attempted"] == counts["n_scored"] == len(cases) == 18
        assert counts["n_failed_starts"] == sum(t["status"] == "error" for r in cases for t in r["trials"])
        assert counts["n_gain_ge_20"] == sum(r["modes"][0]["dbic_vs_const"] >= 20 for r in cases)
        if case != "constant":
            for name in ("period", "joint"):
                assert counts[f"n_best_{name}"] == sum(r.get(f"{name}_rank") == 1 for r in cases)
                assert counts[f"n_any_{name}"] == sum(f"{name}_rank" in r for r in cases)
    control = read(root / "tyc3143.json")["fits"]
    assert {k: v["n_rv"] for k, v in control.items()} == {
        "valid": 27,
        "exclude_56": 21,
        "exclude_55_56": 20,
        "strict": 19,
    }
    assert abs(control["exclude_55_56"]["modes"][0]["period_days"] - 93.63987) < 0.001
    assert abs(control["strict"]["modes"][0]["period_days"] - 8.044525) < 0.001
    checked = 0
    if args.archive_root:
        for entry in read(root / "catalog-inputs.json"):
            path = args.archive_root / entry["file"]
            assert hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"]
            checked += 1
        for entry in plan["cadences"]:
            path = args.archive_root / "2026-12-12-rv-modes/calibration-raw" / entry["file"]
            assert hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"]
            checked += 1
        snapshots = []
        for name in ("2026-12-12-release", "2026-12-12-rv-modes"):
            with closing(sqlite3.connect(f"file:{args.archive_root / name / 'engine.db'}?mode=ro", uri=True)) as db:
                snapshots.append(db.execute("SELECT * FROM fits ORDER BY source_id").fetchall())
        assert snapshots[0] == snapshots[1] and len(snapshots[0]) == 101
    print(f"{len(manifest['sha256'])} source/artifact hashes passed; {checked} raw input checks.")
    print("134 outcomes, 222 modes, 803 selected observations, 40,182 prediction values; public peaks match.")
    print("90 paired trials, 105 failed starts retained; all 101 primary fit records unchanged when archives supplied.")


if __name__ == "__main__":
    main()
