"""Validate broadening discovery artifacts against the exported catalog offline."""

import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent.parent
SCREENING = ROOT / "screening.csv"
PRIOR_AUDIT = ROOT / "prior-audit.json"
DR3_MATCH = ROOT / "dr3-neighbourhood.csv"
DISCOVERIES = REPO / "results" / "discoveries.json"
PLOTS_DIR = REPO / "results" / "plots"

EXPECTED_NICHES = {
    "hunt_wd_companion": 18,
    "hunt_mdwarf_planet": 18,
    "hunt_metal_poor_giant": 15,
    "hunt_unmodeled_rv_astro": 15,
}
EXPECTED_PASSES = {
    "hunt_wd_companion": 0,
    "hunt_mdwarf_planet": 0,
    "hunt_metal_poor_giant": 2,
    "hunt_unmodeled_rv_astro": 10,
}


def _is_sha256(value: str) -> bool:
    return len(value) == 64 and all(ch in "0123456789abcdef" for ch in value)


def main() -> None:
    with SCREENING.open(encoding="utf-8") as stream:
        rows = list(csv.DictReader(stream))
    if len(rows) != 66 or len({r["source_id"] for r in rows}) != 66:
        raise ValueError(f"Expected 66 distinct rows in {SCREENING.name}, found {len(rows)}")

    niche_counts = Counter(r["niche"] for r in rows)
    if dict(niche_counts) != EXPECTED_NICHES:
        raise ValueError(f"Unexpected niche counts: {dict(niche_counts)}")

    passed_rows = [r for r in rows if r["passed"] == "1"]
    pass_counts = Counter(r["niche"] for r in passed_rows)
    for niche, expected in EXPECTED_PASSES.items():
        if pass_counts.get(niche, 0) != expected:
            raise ValueError(f"Unexpected pass count for {niche}: {pass_counts.get(niche, 0)} != {expected}")

    rv_count = 0
    local_verified = 0
    for row in rows:
        if not _is_sha256(row["astro_sha256"]):
            raise ValueError(f"Invalid astro SHA-256 for {row['source_id']}")
        local_astro = REPO / "data" / "raw" / row["niche"] / f"{row['source_id']}.epoch_astrometry.csv"
        if local_astro.exists():
            if hashlib.sha256(local_astro.read_bytes()).hexdigest() != row["astro_sha256"]:
                raise ValueError(f"Local astrometry SHA-256 mismatch for {row['source_id']}")
            local_verified += 1
        if row["rv_sha256"]:
            rv_count += 1
            if not _is_sha256(row["rv_sha256"]):
                raise ValueError(f"Invalid RV SHA-256 for {row['source_id']}")
            local_rv = REPO / "data" / "raw" / row["niche"] / f"{row['source_id']}.epoch_rv.csv"
            if local_rv.exists() and hashlib.sha256(local_rv.read_bytes()).hexdigest() != row["rv_sha256"]:
                raise ValueError(f"Local RV SHA-256 mismatch for {row['source_id']}")
    if rv_count != 43:
        raise ValueError(f"Expected 43 RV files across 66 targets, found {rv_count}")

    catalog = json.loads(DISCOVERIES.read_text(encoding="utf-8"))
    by_sid = {str(d["source_id"]): d for d in catalog["discoveries"]}
    passed_sids = {r["source_id"] for r in passed_rows}
    for row in passed_rows:
        sid = row["source_id"]
        if sid not in by_sid:
            raise ValueError(f"Passed source {sid} missing from discoveries.json")
        entry = by_sid[sid]
        if entry["designation"] != row["designation"]:
            raise ValueError(f"Designation mismatch for {sid}: {entry['designation']} != {row['designation']}")
        if entry["tier"] != row["tier"] or entry["mode"] != row["fit_mode"]:
            raise ValueError(f"Tier/mode mismatch for {sid}")
        if abs(float(entry["period"]) - float(row["period_d"])) > 1e-4:
            raise ValueError(f"Period mismatch for {sid}")
        plot_path = PLOTS_DIR / f"{sid}.svg"
        if not plot_path.exists():
            raise ValueError(f"Missing SVG plot {plot_path}")

    audit = json.loads(PRIOR_AUDIT.read_text(encoding="utf-8"))
    if audit["n_targets"] != 12 or set(audit["targets"]) != passed_sids:
        raise ValueError("prior-audit.json target set does not match the 12 passing sources")
    for table_group in ("dr4_table_status", "dr3_table_status"):
        for tbl, meta in audit[table_group].items():
            if meta["status"] != "COMPLETE":
                raise ValueError(f"Incomplete {table_group} entry for {tbl}: {meta['status']}")
    dr3_matches = 0
    for sid, entry in audit["targets"].items():
        if entry["dr4_extended"]:
            raise ValueError(f"Unexpected DR4 match for {sid}: {list(entry['dr4_extended'])}")
        if entry["simbad_cone"]["status"] != "COMPLETE":
            raise ValueError(f"Incomplete SIMBAD audit for {sid}")
        for cat_name, cat_res in entry["vizier"].items():
            if cat_res["status"] != "COMPLETE":
                raise ValueError(f"Incomplete VizieR {cat_name} audit for {sid}")
        if entry["dr3_nss"]:
            dr3_matches += 1
    if dr3_matches != 6:
        raise ValueError(f"Expected 6 DR3 NSS recoveries, found {dr3_matches}")

    with DR3_MATCH.open(encoding="utf-8") as stream:
        dr3_rows = list(csv.DictReader(stream))
    if len(dr3_rows) != 12 or {r["source_id"] for r in dr3_rows} != passed_sids:
        raise ValueError("dr3-neighbourhood.csv does not match the 12 passing sources")
    for row in dr3_rows:
        if row["source_id"] != row["dr3_source_id"]:
            raise ValueError(f"DR4/DR3 source_id mismatch for {row['source_id']}")

    print("66 distinct broadened targets verified across 4 niches (43 with epoch RVs).")
    print("12 passes (BH-039 to BH-050) match discoveries.json and have SVG plots.")
    print("Prior-catalog audit complete: 0 DR4 matches, 6 DR3 recoveries, 6 new leads.")
    if local_verified:
        print(f"Verified {local_verified}/66 local raw astrometry SHA-256 digests on disk.")


if __name__ == "__main__":
    main()
