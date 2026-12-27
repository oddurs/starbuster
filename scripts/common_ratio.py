"""Weigh each companion that has several confirmed signals: one mass ratio from all of its clocks, and a figure."""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from scripts import multi_clock as multi
from scripts import pair_clock as clock

_INK, _MUTED, _GRID, _LINE = "#203447", "#5b6b7a", "#e3e8ee", "#2a78d6"


def common_ratio(ratios: np.ndarray, errors: np.ndarray, draws: np.ndarray) -> dict[str, float]:
    """Weighted mean of the mass ratios of independent clocks.

    ``errors`` holds the timing errors only. ``draws`` (draw, signal) holds the ratios for orbits moved within their
    errors: that part is shared by all signals and does not shrink with their number.
    """
    weight = errors**-2 / (errors**-2).sum()
    mean = float(ratios @ weight)
    return {
        "r_common": mean,
        "r_common_error": float(np.hypot((errors**-2).sum() ** -0.5, np.std(draws @ weight))),
        "chi2": float((((ratios - mean) / errors) ** 2).sum()),
    }


def weigh(rows: pd.DataFrame, orbit: dict[str, Any], path: Path, count: int = 200) -> tuple[dict[str, Any], Any]:
    orbit = {**orbit, "omega": clock.velocity_node(orbit)}
    inner = float(orbit.get("inner_eclipse_period") or np.nan)
    found = multi.find_signals(clock.load_curves(path), 2.0 / inner if inner < 5 else None)
    rng = np.random.default_rng(int(orbit["source_id"]) % 2**32)
    moved = [clock.orbit_draw(orbit, rng) for _ in range(count)]
    ratios, errors, draws = [], [], []
    for row in rows.to_dict("records"):
        freq, curves = found[row["rank"] - 1]
        chunks = clock.fold_chunks(curves, freq / 2)
        late = -row["r_coherent"] * clock.host_delay(chunks.time, orbit)
        arrivals = clock.sector_arrivals(chunks, freq / 2, late, clock.offset_grid(chunks))
        if arrivals is None:
            raise ValueError(f"{orbit['source_id']}: signal {row['rank']} is not steady")
        fit = clock.fit_ratio(*arrivals, clock.host_delay(arrivals[0], orbit))
        ratios.append(fit["r"])
        errors.append(fit["r_error"])
        draws.append([clock.fit_ratio(*arrivals, clock.host_delay(arrivals[0], m))["r"] for m in moved])
    result = common_ratio(np.array(ratios), np.array(errors), np.array(draws).T)
    r = np.clip(result["r_common"] + rng.normal(0, result["r_common_error"], count), 0.01, None)
    sizes = [clock.dynamic_masses(x, m) for x, m in zip(r, moved, strict=True)]
    m1, m2 = clock.dynamic_masses(result["r_common"], orbit)
    summary = {
        "source_id": orbit["source_id"],
        "phot_g_mean_mag": orbit["phot_g_mean_mag"],
        "period": orbit["period"],
        "signals": len(rows),
        "frequencies": " ".join(f"{f:.3f}" for f in rows["frequency"]),
        "r_census": float(orbit["m1"]) / float(orbit["m2"]),
        **result,
        "best_over_other": rows["best_over_other"].sum(),
        "m1_census": orbit["m1"],
        "m1_clock": m1,
        "m1_clock_error": np.std([s[0] for s in sizes]),
        "m2_census": orbit["m2"],
        "m2_clock": m2,
        "m2_clock_error": np.std([s[1] for s in sizes]),
    }
    return summary, list(zip(rows["frequency"], ratios, errors, strict=True))


def figure(systems: list[tuple[dict[str, Any], Any]], names: dict[str, str]) -> str:
    """Mass ratio from each signal, grouped by star. Marks: census ratio (line) and the timing results (points)."""
    left, wide, low, high, step = 270.0, 700.0, 0.0, 3.0, 22.0

    def at(r: float) -> float:
        return left + (min(max(r, low), high) - low) / (high - low) * wide

    body, y = [], 86.0
    for summary, signals in systems:
        source = summary["source_id"]
        top = y
        for n, (freq, ratio, error) in enumerate(signals):
            if n == 0:
                name = names.get(source, f"Gaia {source}")
                body.append(f'<text x="20" y="{y + 5:.0f}" font-size="13" font-weight="600">{name}</text>')
            body.append(
                f'<text x="{left - 14}" y="{y + 5:.0f}" font-size="12" text-anchor="end" fill="{_MUTED}">'
                f"{24 / freq:.2f} h</text>"
                f'<path d="M{at(ratio - error):.1f} {y}H{at(ratio + error):.1f}" stroke="{_INK}" stroke-width="1.5"/>'
                f'<circle cx="{at(ratio):.1f}" cy="{y}" r="4.5" fill="{_INK}" stroke="white" stroke-width="1.5"/>'
            )
            y += step
        x = at(summary["r_census"])
        body.append(f'<path d="M{x:.1f} {top - 9}V{y - step + 9}" stroke="{_LINE}" stroke-width="2.5"/>')
        body.append(f'<path d="M20 {y - 4}H{left + wide}" stroke="{_GRID}"/>')
        y += 14
    tall = y + 44
    axis = [
        f'<path d="M{at(v):.1f} 66V{y - 14}" stroke="{_GRID}"/>'
        f'<text x="{at(v):.1f}" y="{y + 6}" font-size="12" text-anchor="middle" fill="{_MUTED}">{v:g}</text>'
        for v in (0, 0.5, 1, 1.5, 2, 2.5, 3)
    ]
    return "\n".join(
        [
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 {tall:.0f}" width="1000" height="{tall:.0f}">',
            "<title>Mass ratio from each signal of the companions with several signals</title>",
            "<desc>Each point uses one pulsation or eclipse signal. The line is the ratio expected from light.</desc>",
            f'<rect width="1000" height="{tall:.0f}" fill="white"/><g fill="{_INK}" font-family="Arial, sans-serif">',
            '<circle cx="26" cy="28" r="4.5"/><text x="40" y="33" font-size="13">Mass ratio from the timing of one '
            f'signal</text><path d="M330 18v20" stroke="{_LINE}" stroke-width="2.5"/>'
            '<text x="342" y="33" font-size="13">Ratio expected from the light of both stars</text>',
            *axis,
            *body,
            f'<text x="{left + wide / 2}" y="{tall - 12:.0f}" font-size="13" text-anchor="middle" fill="{_MUTED}">'
            "Mass of the visible star / mass of the companion</text></g></svg>\n",
        ]
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--signals", type=Path, nargs="+", required=True, help="Tables written by multi_clock.py")
    parser.add_argument("--orbits", type=Path, required=True)
    parser.add_argument("--curves", type=Path, nargs="+", required=True)
    parser.add_argument("--name", nargs="*", default=[], metavar="SOURCE_ID=NAME")
    parser.add_argument("--out", type=Path, required=True, help="Folder for weighed.csv and weighed.svg")
    args = parser.parse_args()
    signals = pd.concat([pd.read_csv(p, dtype={"source_id": str}) for p in args.signals])
    signals = signals[[multi.passes(row) for row in signals.to_dict("records")]]
    signals = signals[signals.groupby("source_id")["rank"].transform("size") > 1]
    orbits = pd.read_csv(args.orbits, dtype={"source_id": str}).set_index("source_id", drop=False)
    systems = []
    for source, rows in signals.groupby("source_id"):
        path = next(p for f in args.curves if (p := f / f"{source}.npz").exists())
        systems.append(weigh(rows, orbits.loc[source].to_dict(), path))
    systems.sort(key=lambda s: (-s[0]["signals"], s[0]["phot_g_mean_mag"]))
    pd.DataFrame([s for s, _ in systems]).round(4).to_csv(args.out / "weighed.csv", index=False)
    names = dict(item.split("=") for item in args.name)
    (args.out / "weighed.svg").write_text(figure(systems, names), encoding="utf-8")


if __name__ == "__main__":
    main()
