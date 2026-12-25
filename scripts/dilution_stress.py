"""Stress the dilution of one star: data splits, a transit bootstrap and luminous-companion alternatives."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from starnoodle.gaia import load_epoch_astrometry, load_epoch_rv
from starnoodle.solvers.dilution import (
    DilutionResult,
    dynamical_companion_mass,
    eta_from_flux,
    fit_dilution,
    flux_ratio_from_eta,
    ms_absolute_g,
)


def bootstrap(astro: pd.DataFrame, rv: pd.DataFrame, start: tuple[float, float, float], n: int) -> list[DilutionResult]:
    """Resample whole transits and velocities, so correlated CCD errors stay together."""
    rng = np.random.default_rng(0)
    groups = [g for _, g in astro.groupby("transit_id")]
    out = []
    for _ in range(n):
        picks = rng.integers(0, len(groups), len(groups))
        sample = pd.concat([groups[i].assign(transit_id=j) for j, i in enumerate(picks)], ignore_index=True)
        velocities = rv.iloc[rng.integers(0, len(rv), len(rv))].sort_values("t")
        try:
            out.append(fit_dilution(sample, velocities, [start]))
        except (RuntimeError, ValueError):
            continue
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("stem", help="path before .epoch_astrometry.csv and .epoch_rv.csv")
    ap.add_argument("--start", nargs=3, type=float, required=True, metavar=("P", "E", "TP"))
    ap.add_argument("--m1", nargs=2, type=float, required=True, metavar=("MASS", "ERROR"))
    ap.add_argument("--g", type=float, required=True, help="extinction-corrected apparent G")
    ap.add_argument("--bootstrap", type=int, default=500)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    astro, rv = load_epoch_astrometry(f"{args.stem}.epoch_astrometry.csv"), load_epoch_rv(f"{args.stem}.epoch_rv.csv")
    start = tuple(args.start)
    full = fit_dilution(astro, rv, [start])
    m1, m1_err = args.m1
    m2 = dynamical_companion_mass(full, m1)
    q = m2 / m1
    host_g = args.g + 5.0 * np.log10(full.parallax / 100.0)

    def ms_eta(masses: list[float]) -> float:
        return eta_from_flux(q, sum(10 ** (-0.4 * (ms_absolute_g(m) - host_g)) for m in masses))

    middle, rank = astro["t"].median(), astro["transit_id"].rank(method="dense")
    splits = {
        "first_half": astro["t"] < middle,
        "second_half": astro["t"] >= middle,
        "preceding_field": astro["f_al"] > 0,
        "following_field": astro["f_al"] <= 0,
        "odd_transits": rank % 2 == 1,
        "even_transits": rank % 2 == 0,
    }
    split_eta: dict[str, Any] = {}
    for name, mask in splits.items():
        try:
            r = fit_dilution(astro[mask].reset_index(drop=True), rv, [start])
            split_eta[name] = [round(r.eta, 4), round(r.eta_error, 4)]
        except (RuntimeError, ValueError) as exc:
            split_eta[name] = str(exc)

    draws = bootstrap(astro, rv, start, args.bootstrap)
    eta = np.array([r.eta for r in draws])
    hosts = np.clip(np.random.default_rng(1).normal(m1, m1_err, len(draws)), 0.1, None)
    masses = [dynamical_companion_mass(r, h) for r, h in zip(draws, hosts, strict=True)]
    inclination = [r.inclination for r in draws]
    levels = [2.5, 16, 50, 84, 97.5]
    floor = float(np.percentile(eta, 0.5))
    report = {
        "fit": full.to_dict(),
        "m1": [m1, m1_err],
        "m2": m2,
        "host_absolute_g": host_g,
        "splits": split_eta,
        "bootstrap": {
            "requested": args.bootstrap,
            "completed": len(draws),
            "percentiles": levels,
            "eta": np.percentile(eta, levels).tolist(),
            "eta_minimum": float(eta.min()),
            "inclination": np.percentile(inclination, levels).tolist(),
            "m2_with_host_error": np.percentile(masses, levels).tolist(),
        },
        "eta_if_single_ms": ms_eta([m2]),
        "eta_if_equal_ms_pair": ms_eta([m2 / 2.0, m2 / 2.0]),
        "flux_ratio_limit_99_5pc": flux_ratio_from_eta(q, floor),
    }
    args.out.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({k: v for k, v in report.items() if k != "fit"}, indent=1))


if __name__ == "__main__":
    main()
