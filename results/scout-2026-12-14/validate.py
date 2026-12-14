"""Recount the recorded search without the private catalog or a network connection."""

import csv
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).parent
Row = dict[str, str]


def read(name: str) -> list[Row]:
    with (ROOT / name).open(newline="") as f:
        return list(csv.DictReader(f))


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def counts(rows: list[Row]) -> tuple[int, int, int]:
    return len(rows), sum(r["screen"] == "PASS" for r in rows), sum(r["prediction"] == "PASS" for r in rows)


def main() -> None:
    prior = json.loads((ROOT / "priors.json").read_bytes())
    require(prior["status"] == "COMPLETE" and len(prior["sources"]) == 57, "Incomplete prior search")
    eligible = {s["source_id"] for s in prior["sources"] if s["prior_status"] == "NO_MATCH_IN_SCOPE"}
    manifest = read("manifest.csv")
    fits = read("screening.csv")
    for table in (manifest, fits):
        require(len(table) == len(eligible) == 49 and {r["source_id"] for r in table} == eligible, "Target mismatch")
    pairs = Counter((r["source_id"], r["product"]) for r in read("epochs.csv"))
    require(pairs == Counter((s, p) for s in eligible for p in ("astrometry", "rv")), "Epoch mismatch")
    by_id = {r["source_id"]: r for r in fits}
    rows = [r | by_id[r["source_id"]] for r in manifest]
    for r in rows:
        preferred = 1.5 <= float(r["ruwe"]) <= 4 and 0.15 <= float(r["astrometric_excess_noise"]) <= 0.5
        require(int(r["preferred"]) == preferred, "Ranking mismatch")
        require(r["draft"] == "BLOCKED", "Unexpected draft decision")
        if r["prediction"] == "PASS":
            require(
                r["screen"] == "PASS"
                and float(r["worst_log_gain"]) > 0
                and float(r["orbit_rms_mas"]) < float(r["accel_rms_mas"]),
                "Prediction mismatch",
            )
    require(counts(rows) == (49, 23, 11), "Unexpected yield")
    print("targets, primary passes, prediction passes")
    for group in ("1", "0"):
        print(f"preferred={group}", counts([r for r in rows if r["preferred"] == group]))
    second = [r for r in rows if r["wave"] == "2"]
    for budget in (10, 14):
        for priority in (False, True):
            ranked = sorted(
                second,
                key=lambda r: (
                    -(priority and int(r["preferred"])),
                    -float(r["rv_renormalised_gof"]),
                    int(r["source_id"]),
                ),
            )
            print(f"wave 2, priority={priority}", counts(ranked[:budget]))
    joint = {r["source_id"] for r in rows if r["screen"] == "PASS" and r["mode"] == "joint"}
    samples = read("sampling.csv")
    require(
        Counter((r["source_id"], r["seed"]) for r in samples)
        == Counter((sid, seed) for sid in joint for seed in ("1", "2")),
        "Missing or duplicate chain",
    )
    unresolved = {r["source_id"] for r in samples if float(r["ess"]) < 50}
    print(f"Both longer runs reached ESS >= 50 for {len(joint - unresolved)}/{len(joint)} joint fits")
    print("Verification", dict(Counter(r["verification"] for r in rows if r["screen"] == "PASS")))
    print("Draft decisions", dict(Counter(r["draft"] for r in rows)))


if __name__ == "__main__":
    main()
