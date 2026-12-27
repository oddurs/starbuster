"""Shift the Gaia orbit to other phases. The signal of a companion must fit best at the phase that Gaia measured."""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from scripts import multi_clock as multi
from scripts import pair_clock as clock

_STEPS = 40  # orbit phases
_NEAR = 0.075  # a phase error below this is a match
_APART = 0.125  # phases nearer than this are not independent of the true one
_MARGIN = 9.0  # the measured phase must win by this power
_INK, _MUTED, _GRID, _LINE = "#1a1f2b", "#5b6472", "#d9dde3", "#2a78d6"


def phase_gain(curves: multi.Curves, freq: float, orbit: dict[str, Any], steps: int = _STEPS) -> np.ndarray:
    """Power over a steady signal for each orbit phase, starting at the Gaia phase. The mass ratio is free."""
    chunks = clock.fold_chunks(curves, freq / 2)
    offsets = clock.offset_grid(chunks)
    expected = float(orbit["m1"]) / float(orbit["m2"])
    ratios = np.arange(0.4 * expected, 2.0 * expected, 0.05 * max(expected, 1.0))
    steady = clock.best_offset(chunks, freq / 2, offsets, np.zeros_like(chunks.time))[1]
    gains = []
    for phase in np.arange(steps) / steps:
        moved = {**orbit, "t_periastron": float(orbit["t_periastron"]) + phase * float(orbit["period"])}
        delay = clock.host_delay(chunks.time, moved)
        gains.append(max(clock.best_offset(chunks, freq / 2, offsets, -r * delay)[1] for r in ratios) - steady)
    return np.array(gains)


def judge(gains: np.ndarray) -> dict[str, Any]:
    phase = (np.arange(len(gains)) / len(gains) + 0.5) % 1.0 - 0.5
    best = float(phase[np.argmax(gains)])
    here = float(gains[np.abs(phase) < _NEAR - 0.02].max())
    away = float(gains[np.abs(phase) > _APART - 0.01].max())
    return {
        "best_phase": best,
        "gain_here": here,
        "gain_away": away,
        "phase_ok": bool(abs(best) <= _NEAR and here > away + _MARGIN),
    }


def scan_star(job: tuple[dict[str, Any], Path, list[dict[str, Any]]]) -> list[tuple[dict[str, Any], np.ndarray]]:
    orbit, path, rows = job
    orbit = {**orbit, "omega": clock.velocity_node(orbit)}
    inner = float(orbit.get("inner_eclipse_period") or np.nan)
    found = multi.find_signals(clock.load_curves(path), 2.0 / inner if inner < 5 else None)
    results = []
    for row in rows:
        freq, curves = found[row["rank"] - 1]
        gains = phase_gain(curves, freq, orbit) / row["scale"]
        results.append(
            ({"source_id": orbit["source_id"], "rank": row["rank"], "frequency": freq} | judge(gains), gains)
        )
    return results


def figure(panels: list[tuple[str, np.ndarray]]) -> str:
    """Gain against orbit phase, one panel per signal."""
    wide, high, columns = 320.0, 190.0, 3
    phase = (np.arange(_STEPS) / _STEPS + 0.5) % 1.0 - 0.5
    order = np.argsort(phase)
    body = []
    for n, (label, gains) in enumerate(panels):
        x0, y0 = 20 + n % columns * wide, 56 + n // columns * high
        top, bottom, left, right = y0 + 24, y0 + high - 34, x0, x0 + wide - 24
        low, best = min(0.0, float(gains.min())), float(gains.max()) * 1.05
        x = left + (phase[order] + 0.5) * (right - left)
        y = bottom - (gains[order] - low) / (best - low) * (bottom - top)
        middle = (left + right) / 2
        path = "M" + "L".join(f"{a:.1f} {b:.1f}" for a, b in zip(x, y, strict=True))
        body.append(
            f'<text x="{left}" y="{y0 + 14}" font-size="12" font-weight="600">{label}</text>'
            f'<path d="M{middle} {top}V{bottom}" stroke="{_LINE}" stroke-width="2"/>'
            f'<path d="M{left} {bottom}H{right}" stroke="{_GRID}"/>'
            f'<path d="{path}" fill="none" stroke="{_INK}" stroke-width="2" stroke-linejoin="round"/>'
            f'<text x="{left}" y="{bottom + 16}" font-size="11" fill="{_MUTED}">−0.5</text>'
            f'<text x="{middle}" y="{bottom + 16}" font-size="11" text-anchor="middle" fill="{_MUTED}">0</text>'
            f'<text x="{right}" y="{bottom + 16}" font-size="11" text-anchor="end" fill="{_MUTED}">+0.5</text>'
        )
    tall = 56 + -(-len(panels) // columns) * high
    head = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 980 {tall:.0f}" width="980" height="{tall:.0f}">'
        "<title>Fit of the companion signal against the phase of the orbit</title>"
        "<desc>Each curve shows how well a signal follows the orbit after a shift of the orbit in phase.</desc>"
        f'<rect width="980" height="{tall:.0f}" fill="white"/><g fill="{_INK}" font-family="Arial, sans-serif">'
        f'<path d="M20 26h22" stroke="{_INK}" stroke-width="2"/><text x="50" y="31" font-size="13">'
        "Fit after a shift of the orbit phase (higher is better)</text>"
        f'<path d="M420 16v20" stroke="{_LINE}" stroke-width="2"/>'
        '<text x="430" y="31" font-size="13">Phase that Gaia measured</text>'
    )
    return "\n".join([head, *body, "</g></svg>\n"])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--signals", type=Path, required=True, help="Table from multi_clock.py")
    parser.add_argument("--orbits", type=Path, required=True)
    parser.add_argument("--curves", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True, help="Folder for phase.csv and phase.svg")
    parser.add_argument("--draw", action="append", default=[], metavar="SOURCE_ID:RANK=LABEL")
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    signals = pd.read_csv(args.signals, dtype={"source_id": str})
    signals = signals[signals["confirmed"]]
    orbits = pd.read_csv(args.orbits, dtype={"source_id": str}).set_index("source_id", drop=False)
    jobs = [
        (orbits.loc[star].to_dict(), args.curves / f"{star}.npz", rows.to_dict("records"))
        for star, rows in signals.groupby("source_id")
    ]
    with ProcessPoolExecutor(args.workers) as pool:
        results = [result for star in pool.map(scan_star, jobs) for result in star]
    table = pd.DataFrame([row for row, _ in results])
    table.to_csv(args.out / "phase.csv", index=False)
    if args.draw:
        curves = {f"{row['source_id']}:{row['rank']}": gains for row, gains in results}
        panels = [(label, curves[key]) for key, label in (item.split("=", 1) for item in args.draw)]
        (args.out / "phase.svg").write_text(figure(panels), encoding="utf-8")
    good = table[table["phase_ok"]]
    print(f"{len(good)} of {len(table)} signals, {good['source_id'].nunique()} of {len(jobs)} stars")


if __name__ == "__main__":
    main()
