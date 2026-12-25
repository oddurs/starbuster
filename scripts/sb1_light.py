"""Test published SB1 compact-object candidates for companion light with Gaia DR4 epoch data.

The labels and the decision rule below were fixed before the first fit. The comparison with the Gaia
orbit table was added after the first fit and does not change a verdict.
"""

from __future__ import annotations

import argparse
import hashlib
import re
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from starnoodle.gaia import load_epoch_astrometry, load_epoch_rv
from starnoodle.solvers.dilution import (
    dynamical_companion_mass,
    eta_from_flux,
    fit_dilution,
    ms_absolute_g,
)
from starnoodle.solvers.kepler import AU_PER_DAY_TO_KM_S, campbell
from starnoodle.solvers.radial_velocity import fit_rv_orbit

# Labels come only from the notes of the published table.
LABELS = (
    ("white_dwarf", r"Ultramassive WD"),
    ("bad_velocities", r"inconsistent|unreliable|significantly different"),
    ("luminous", r"Algol|Two-temperature|\bEB\b|SB2|Be star|Balmer|[Ee]llipsoidal|Post-mass|Blended|Multiple luminous"),
)
MAX_ETA_ERROR = 0.10
SIGMA = 3.0


def label(notes: str) -> str:
    return next((name for name, pattern in LABELS if re.search(pattern, notes)), "open")


def faintest_ms_eta(m1: float, m2: float, host_g: float) -> tuple[float, float]:
    """Largest eta for one main-sequence star and for any main-sequence pair with total mass m2."""

    def eta(masses: tuple[float, ...]) -> float:
        light = sum(10.0 ** (-0.4 * (ms_absolute_g(m) - host_g)) for m in masses)
        return eta_from_flux(m2 / m1, light)

    pairs = [eta((x * m2, (1.0 - x) * m2)) for x in np.linspace(0.1, 0.5, 41)]
    return eta((m2,)), float(np.nanmax(pairs)) if np.isfinite(pairs).any() else float("nan")


def verdict(eta: float, error: float, pair: float) -> str:
    """Dark needs exclusion of the faintest pair. Luminous needs exclusion of eta = 1."""
    if not error <= MAX_ETA_ERROR:
        return "imprecise"
    if eta - 1.0 > SIGMA * error:
        return "unphysical"
    if 1.0 - eta > SIGMA * error:
        return "luminous"
    return "dark" if eta - pair > SIGMA * error else "undecided"


def table_eta(orbits: pd.DataFrame) -> float:
    """eta from the Gaia orbit table alone: published astrometric axis over published velocity amplitude."""
    astro = orbits[orbits["solution_type"].isin(["AstroSpectroSB1", "Orbital", "OrbitalAlternative"])]
    velocity = orbits[orbits["solution_type"].isin(["AstroSpectroSB1", "SB1"])]
    if astro.empty or velocity.empty:
        return float("nan")
    a, v = astro.iloc[0], velocity.iloc[0]
    if abs(a["period"] / v["period"] - 1.0) > 0.05:
        return float("nan")
    ti = a[[f"{k}_thiele_innes" for k in "abfg"]].to_numpy(float)
    axis, inclination = campbell(*ti)[:2] if np.isfinite(ti).all() else (a["semi_major_axis"], a["inclination"])
    k = AU_PER_DAY_TO_KM_S * 2.0 * np.pi * axis / a["parallax"] * np.sin(np.radians(inclination))
    return float(k / (v["period"] * np.sqrt(1.0 - v["eccentricity"] ** 2)) / v["semi_amplitude_primary"])


def measure(job: tuple[dict[str, Any], Path]) -> dict[str, Any]:
    row, raw = job
    sid = row["source_id"]
    out = {**row, "label": label(row["notes"])}
    paths = [raw / f"{sid}.epoch_astrometry.csv", raw / f"{sid}.epoch_rv.csv"]
    if not all(p.is_file() for p in paths):
        return {**out, "verdict": "no_data"}
    out |= {
        f"{k}_sha256": hashlib.sha256(p.read_bytes()).hexdigest() for k, p in zip(("astro", "rv"), paths, strict=True)
    }
    try:
        astro, rv = load_epoch_astrometry(paths[0]), load_epoch_rv(paths[1])
        p = row["period"]
        orbit = fit_rv_orbit(rv, min_period=0.9 * p, max_period=1.1 * p)
        out |= {"rv_only_period": orbit.period, "rv_only_k1": orbit.semi_amplitude_kms}
        res = fit_dilution(astro, rv, [(orbit.period, orbit.eccentricity, orbit.t_periastron)])
    except (RuntimeError, ValueError, np.linalg.LinAlgError) as exc:
        return {**out, "verdict": "fit_failed", "error": str(exc)[:120]}
    out |= {f"fit_{k}": v for k, v in res.to_dict().items()}
    if abs(res.period / p - 1.0) > 0.05:
        return {**out, "verdict": "period_mismatch"}
    m1 = row["m1"]
    if not np.isfinite(m1):
        return {**out, "verdict": "no_host_mass"}
    host_g = row["g"] - 2.74 * row["ebv"] + 5.0 * np.log10(res.parallax / 100.0)
    try:
        m2 = dynamical_companion_mass(res, m1)
        single, pair = faintest_ms_eta(m1, m2, host_g)
    except ValueError:
        # A nearly face-on fit has no finite companion mass. eta still tests for light.
        m2 = single = pair = float("nan")
    out |= {"host_absolute_g": host_g, "m2": m2, "eta_single_ms": single, "eta_pair_ms": pair}
    return {**out, "verdict": verdict(res.eta, res.eta_error, pair)}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("candidates", type=Path)
    ap.add_argument("raw", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--orbits", type=Path, help="CSV of gaiadr4.nss_two_body_orbit rows for the same stars")
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()
    table = pd.read_csv(args.candidates, dtype={"source_id": str}, na_values=["\\nodata"])
    table[["notes", "spectroscopy"]] = table[["notes", "spectroscopy"]].fillna("")
    with ProcessPoolExecutor(args.workers) as pool:
        rows = list(pool.map(measure, [(r, args.raw) for r in table.to_dict("records")]))
    frame = pd.DataFrame(rows)
    if args.orbits:
        orbits = pd.read_csv(args.orbits, dtype={"source_id": str})
        frame["eta_gaia_table"] = [table_eta(orbits[orbits["source_id"] == sid]) for sid in frame["source_id"]]
    frame.to_csv(args.out, index=False, float_format="%.6g")
    print(pd.crosstab(frame["label"], frame["verdict"]).to_string())


if __name__ == "__main__":
    main()
