"""Write the arrival times of the confirmed systems, and draw some of them against the delay predicted from light."""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from scripts.pair_clock import (
    _GAIA_EPOCH,
    _HARMONICS,
    fold_chunks,
    host_delay,
    load_curves,
    sector_arrivals,
    velocity_node,
)

_INK, _MUTED, _GRID, _LINE = "#203447", "#5b6b7a", "#e3e8ee", "#2a78d6"


def arrivals(row: dict[str, Any], orbit: dict[str, Any], folder: Path) -> pd.DataFrame:
    """Lateness of each sector in seconds, after the best steady clock for the predicted delay is removed."""
    orbit = {**orbit, "omega": velocity_node(orbit)}
    base = 0.5 / row["photometric_period"]
    chunks = fold_chunks(load_curves(folder / f"{row['source_id']}.npz"), base)
    width = 0.15 / 27.0
    offsets = np.arange(-width, width, 1.0 / (3 * _HARMONICS * np.ptp(chunks.time)))
    found = sector_arrivals(chunks, base, -row["r_coherent"] * host_delay(chunks.time, orbit), offsets)
    if found is None:
        raise ValueError(f"{row['source_id']}: no steady signal")
    times, late, errors = found
    predicted = -row["r_expected"] * host_delay(times, orbit)
    errors = np.hypot(errors, row["jitter_s"] / 86400)
    clock = np.polynomial.Polynomial.fit(times, late - predicted, 1, w=1 / errors)
    phase = (times - _GAIA_EPOCH - float(orbit["t_periastron"])) / float(orbit["period"]) % 1.0
    return pd.DataFrame(
        {
            "source_id": row["source_id"],
            "bjd": times.round(3),
            "orbital_phase": phase.round(4),
            "lateness_s": ((late - clock(times)) * 86400).round(1),
            "error_s": (errors * 86400).round(1),
            "predicted_s": (predicted * 86400).round(1),
        }
    )


def panel(x0: float, y0: float, points: pd.DataFrame, orbit: dict[str, Any], row: dict[str, Any], name: str) -> str:
    """One chart: arrival times over the orbit, with the predicted curve."""
    wide, tall = 270.0, 170.0
    orbit = {**orbit, "omega": velocity_node(orbit)}
    phase = np.linspace(0, 1, 121)
    moments = _GAIA_EPOCH + float(orbit["t_periastron"]) + phase * float(orbit["period"])
    curve = -row["r_expected"] * host_delay(moments, orbit) * 86400
    reach = float(np.max(np.abs(np.concatenate([curve, abs(points["lateness_s"]) + points["error_s"]]))))
    step = next(s for s in (50, 100, 200, 250, 500, 1000, 2000) if 2 * s >= reach)

    def at(p: float, v: float) -> tuple[float, float]:
        return x0 + p * wide, y0 + tall / 2 - v / (2.1 * step) * tall / 2

    out = [f'<text x="{x0}" y="{y0 - 30}" font-size="15" font-weight="600">{name}</text>']
    out.append(
        f'<text x="{x0}" y="{y0 - 12}" font-size="12" fill="{_MUTED}">Signal {row["photometric_period"] * 24:.1f} h, '
        f"orbit {float(orbit['period']):.0f} d</text>"
    )
    for v in (-2 * step, -step, 0, step, 2 * step):
        y = at(0, v)[1]
        out.append(f'<path d="M{x0} {y:.1f}H{x0 + wide}" stroke="{_GRID if v else _MUTED}" stroke-width="1"/>')
        out.append(
            f'<text x="{x0 - 8}" y="{y + 4:.1f}" font-size="12" text-anchor="end" fill="{_MUTED}">{v:+d}</text>'
            if v
            else f'<text x="{x0 - 8}" y="{y + 4:.1f}" font-size="12" text-anchor="end" fill="{_MUTED}">0</text>'
        )
    for p in (0.0, 0.5, 1.0):
        out.append(
            f'<text x="{x0 + p * wide}" y="{y0 + tall + 18}" font-size="12" text-anchor="middle" '
            f'fill="{_MUTED}">{p:g}</text>'
        )
    path = " ".join(f"{'M' if i == 0 else 'L'}{a:.1f} {b:.1f}" for i, (a, b) in enumerate(map(at, phase, curve)))
    out.append(f'<path d="{path}" fill="none" stroke="{_LINE}" stroke-width="2"/>')
    for p, v, e in points[["orbital_phase", "lateness_s", "error_s"]].to_numpy():
        (x, low), (_, high), (_, y) = at(p, v - e), at(p, v + e), at(p, v)
        out.append(f'<path d="M{x:.1f} {low:.1f}V{high:.1f}" stroke="{_INK}" stroke-width="1.5"/>')
        out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="4" fill="{_INK}" stroke="white" stroke-width="1.5"/>')
    return "\n".join(out)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--timed", type=Path, required=True, help="Table written by pair_clock.py")
    parser.add_argument("--orbits", type=Path, required=True)
    parser.add_argument("--curves", type=Path, nargs="+", required=True)
    parser.add_argument("--draw", nargs=6, metavar="SOURCE_ID=NAME", required=True)
    parser.add_argument("--out", type=Path, required=True, help="Folder for arrivals.csv and arrivals.svg")
    args = parser.parse_args()
    timed = pd.read_csv(args.timed, dtype={"source_id": str})
    timed = timed[timed["grade"].fillna("").str.startswith("confirmed")].set_index("source_id", drop=False)
    orbits = pd.read_csv(args.orbits, dtype={"source_id": str}).set_index("source_id", drop=False)
    tables = {}
    for source, row in timed.iterrows():
        folder = next(f for f in args.curves if (f / f"{source}.npz").exists())
        tables[str(source)] = arrivals(row.to_dict(), orbits.loc[source].to_dict(), folder)
    pd.concat(tables.values()).to_csv(args.out / "arrivals.csv", index=False)
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1040 640" width="1040" height="640">',
        "<title>Arrival times of six companion signals against the delay predicted from light</title>",
        "<desc>Each point is one TESS sector. The line is a prediction and is not fitted to the points.</desc>",
        '<rect width="1040" height="640" fill="white"/>',
        f'<g fill="{_INK}" font-family="Arial, sans-serif">',
        f'<circle cx="62" cy="24" r="4"/><text x="74" y="29" font-size="13">How late the signal arrives in one TESS '
        f'sector, in seconds</text><path d="M480 24h26" stroke="{_LINE}" stroke-width="2"/>'
        '<text x="514" y="29" font-size="13">Delay predicted from the Gaia orbit and the two masses</text>',
    ]
    for i, item in enumerate(args.draw):
        source, name = item.split("=")
        place = (62 + (i % 3) * 336, 100 + (i // 3) * 280)
        parts.append(panel(*place, tables[source], orbits.loc[source].to_dict(), timed.loc[source].to_dict(), name))
    parts.append(f'<text x="520" y="626" font-size="13" text-anchor="middle" fill="{_MUTED}">Phase of the wide orbit')
    parts.append("(0 is periastron)</text></g></svg>")
    (args.out / "arrivals.svg").write_text("\n".join(parts) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
