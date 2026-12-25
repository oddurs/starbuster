"""Prepare a fresh Gaia RV and astrometry manifest without changing the discovery catalog."""

from __future__ import annotations

import argparse
import json
import sqlite3
from contextlib import closing
from pathlib import Path

from starnoodle.prior_catalogs import collect_catalog_priors
from starnoodle.sources.gaia_tap import BENCHMARKS, query_unmodeled_rv_astro_candidates
from starnoodle.sources.provenance import exact_source_id


def search_ranges(wave: int) -> list[tuple[int, int]]:
    """Interleave six disjoint sets of inclusive source ID ranges across the sky."""
    if wave not in range(6):
        raise ValueError("wave must be between 0 and 5")
    # Narrow TAP ranges avoid the timeouts seen on 250 quadrillion IDs per query.
    stride = 275_000_000_000_000_000
    width = 50_000_000_000_000_000
    stop = 12 << 59
    return [
        (start, min(start + width, base + stride, stop) - 1)
        for base in range(0, stop, stride)
        if (start := base + wave * width) < stop
    ]


def scout(databases: list[Path], wave: int, output: Path, *, limit: int | None = None) -> dict[str, int]:
    """Keep prior matches and ambiguous identities in the audit, outside the download list."""
    if limit is not None and limit < 1:
        raise ValueError("limit must be positive")
    ranges = search_ranges(wave)
    excluded = {entry.source_id for entry in BENCHMARKS.values()}
    for database in databases:
        with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True)) as conn:
            excluded.update(exact_source_id(row[0]) for row in conn.execute("SELECT source_id FROM targets"))

    output.mkdir(parents=True, exist_ok=False)
    pool = query_unmodeled_rv_astro_candidates(
        limit=40, source_id_ranges=ranges, exclude_source_ids=sorted(excluded), min_rv_transits=20, timeout=50
    )
    pool.to_csv(output / "pool.csv", index=False)
    priors = collect_catalog_priors(pool.to_dict(orient="records"), cache_dir=output / "receipts", live=True)
    (output / "priors.json").write_text(json.dumps(priors, indent=2, allow_nan=False) + "\n")
    if any(q["status"] != "COMPLETE" for q in priors["searches"]):
        raise RuntimeError(f"Incomplete Gaia queries. See {output / 'priors.json'}. No manifest written.")

    eligible = {
        exact_source_id(s["source_id"])
        for s in priors["sources"]
        if s["search_coverage"] == "COMPLETE" and s["prior_status"] == "NO_MATCH_IN_SCOPE"
    }
    targets = pool[pool["source_id"].isin(eligible)].copy()
    # Use the existing priority bonus as a first pass. Keep the other targets as controls.
    preferred = targets["ruwe"].between(1.5, 4.0) & targets["astrometric_excess_noise"].between(0.15, 0.50)
    targets["preferred"] = preferred
    targets = targets.sort_values(["preferred", "rv_renormalised_gof", "source_id"], ascending=[False, False, True])
    selected = targets.iloc[:limit]
    summary = {
        "wave": wave,
        "excluded_ids": len(excluded),
        "pool": len(pool),
        "known": priors["counts"]["n_known_orbit"],
        "unresolved": len(pool) - priors["counts"]["n_known_orbit"] - len(targets),
        "eligible": len(targets),
        "selected": len(selected),
        "preferred": int(selected["preferred"].sum()),
    }
    (output / "selection.json").write_text(json.dumps({**summary, "ranges": ranges}, indent=2) + "\n")
    selected.to_csv(output / "manifest.csv", index=False)
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--db",
        type=Path,
        required=True,
        action="append",
        help="Exclude all targets in this catalog. Repeat for earlier runs.",
    )
    parser.add_argument("--wave", type=int, required=True, choices=range(6))
    parser.add_argument("--out", type=Path, required=True, help="New directory for selections and query receipts")
    parser.add_argument("--limit", type=int, help="Maximum pairs to download after ranking")
    args = parser.parse_args()
    print(json.dumps(scout(args.db, args.wave, args.out, limit=args.limit)))


if __name__ == "__main__":
    main()
