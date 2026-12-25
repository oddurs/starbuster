"""Measure photocentre dilution for every screened star with Gaia epoch astrometry and epoch velocities."""

from __future__ import annotations

import argparse
import hashlib
import json
import sqlite3
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import pandas as pd

from starnoodle.gaia import load_epoch_astrometry, load_epoch_rv
from starnoodle.solvers.astrometry import fit_orbit
from starnoodle.solvers.dilution import fit_dilution
from starnoodle.solvers.radial_velocity import fit_rv_orbit


def targets(databases: list[Path]) -> list[dict[str, Any]]:
    rows: dict[int, dict[str, Any]] = {}
    for path in databases:
        with sqlite3.connect(f"file:{path}?mode=ro", uri=True) as con:
            con.row_factory = sqlite3.Row
            for r in con.execute(
                "SELECT t.source_id, t.niche, t.m1, t.phot_g_mean_mag g, t.bp_rp, t.ipd_gof_harmonic_amplitude ipd, "
                "t.simbad_id, t.astro_path, t.rv_path, t.stellar_params_json sp, f.mode, f.passed, f.reasons_json, "
                "f.result_json FROM targets t LEFT JOIN fits f USING (source_id) "
                "WHERE t.astro_path IS NOT NULL AND t.rv_path IS NOT NULL"
            ):
                rows.setdefault(r["source_id"], {**dict(r), "database": path.name})
    return [rows[k] for k in sorted(rows)]


def measure(row: dict[str, Any]) -> dict[str, Any]:
    old = json.loads(row.pop("result_json") or "null") or {}
    params = json.loads(row.pop("sp") or "null") or {}
    out = {k: row[k] for k in ("source_id", "simbad_id", "niche", "database", "g", "bp_rp", "ipd", "mode", "passed")}
    out["source_id"] = str(row["source_id"])
    out["old_reasons"] = ";".join(json.loads(row["reasons_json"] or "[]"))
    out["m1"] = params.get("m1") or row["m1"]
    out |= {k: params.get(f"{k}_gspphot") for k in ("logg", "teff", "ag", "mh")}
    out |= {f"tied_{k}": old.get(v) for k, v in (("k1", "semi_amplitude_kms"), ("a0", "semi_major_axis"),
                                                  ("tuwe", "tuwe_orbit"), ("period", "period"))}  # fmt: skip
    for key in ("astro_path", "rv_path"):
        out[f"{key[:-5]}_sha256"] = hashlib.sha256(Path(row[key]).read_bytes()).hexdigest()
    raw = pd.read_csv(row["rv_path"], comment="#")
    if "rv_assumed_sb2" in raw:
        out["n_sb2_transits"] = int((raw["rv_assumed_sb2"].astype(str).str.lower() == "true").sum())
    astro, rv = load_epoch_astrometry(row["astro_path"]), load_epoch_rv(row["rv_path"])
    starts, notes = [], []
    if old.get("period"):
        starts.append((old["period"], old["eccentricity"], old["t_periastron"]))
    try:
        sky = fit_orbit(astro)
        starts.append((sky.period, sky.eccentricity, sky.t_periastron))
        out |= {"astro_period": sky.period, "astro_period_error": sky.period_error}
        out |= {"astro_dbic_vs_jerk": sky.dbic_vs_jerk, "tuwe_single": sky.tuwe_single}
    except (RuntimeError, ValueError) as exc:
        notes.append(f"astro: {exc}")
    try:
        vel = fit_rv_orbit(rv, min_period=10.0)
        starts.append((vel.period, vel.eccentricity, vel.t_periastron))
        out |= {"rv_period": vel.period, "rv_period_error": vel.period_error}
        out |= {"rv_k1": vel.semi_amplitude_kms, "rv_dbic": vel.rv_dbic_vs_const}
    except (RuntimeError, ValueError) as exc:
        notes.append(f"rv: {exc}")
    try:
        out |= fit_dilution(astro, rv, starts).to_dict()
    except (RuntimeError, ValueError) as exc:
        notes.append(f"dilution: {exc}")
    out["notes"] = "; ".join(notes)
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("databases", nargs="+", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()
    with ProcessPoolExecutor(args.workers) as pool:
        frame = pd.DataFrame(pool.map(measure, targets(args.databases)))
    frame.to_csv(args.out, index=False, float_format="%.6g")
    print(f"{len(frame)} stars, {int(frame['eta'].notna().sum())} dilution fits -> {args.out}")


if __name__ == "__main__":
    main()
