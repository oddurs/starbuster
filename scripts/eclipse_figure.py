"""Draw TESS light curves around predicted eclipses, one panel per star."""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from scripts.predicted_eclipses import Curves, load_raw

_INK, _MUTED, _GRID, _LINE = "#1a1f2b", "#5b6472", "#d9dde3", "#2a78d6"
_WIDE, _HIGH, _COLUMNS, _TOP = 250.0, 170.0, 4, 56.0


def panel(row: dict[str, Any], curves: Curves, x0: float, y0: float) -> str:
    """The predicted time is the zero point of the axis."""
    shift = row["dip_bjd"] - row["predicted_bjd"]
    error = min(row["epoch_error_d"], 4.0)
    half = max(4 * row["dip_width_d"], abs(shift) + 2 * row["dip_width_d"], 1.3 * error, 1.0)
    times = np.concatenate([t for t, _ in curves]) - row["predicted_bjd"]
    flux = np.concatenate([x for _, x in curves])
    near = np.abs(times - shift / 2) < half
    times, flux = times[near] - shift / 2, flux[near]
    flux = flux / np.median(flux)
    low, high = np.percentile(flux, [0.2, 99.8])
    room = 0.08 * (high - low)
    low, high = low - room, high + room
    left, right, top, bottom = x0 + 8, x0 + _WIDE - 8, y0 + 36, y0 + _HIGH - 24
    middle = (left + right) / 2
    scale = (right - left) / 2 / half
    step = max(1, len(times) // 700)
    dots = "".join(
        f"M{middle + t * scale:.1f} {top + (high - min(max(x, low), high)) / (high - low) * (bottom - top):.1f}h0"
        for t, x in zip(times[::step], flux[::step], strict=True)
    )
    zero = middle - shift / 2 * scale
    first, last = max(left, zero - error * scale), min(right, zero + error * scale)
    return (
        f'<text x="{left}" y="{y0 + 14}" font-size="11" font-weight="600">{row["source_id"]}</text>'
        f'<text x="{left}" y="{y0 + 29}" font-size="11" fill="{_MUTED}">{row["period_d"]:.1f} d, '
        f"G {row['phot_g_mean_mag']:.1f}, depth {100 * row['dip_depth']:.1f}%</text>"
        f'<rect x="{first:.1f}" y="{top}" width="{last - first:.1f}" height="{bottom - top}" fill="{_LINE}" '
        'fill-opacity="0.14"/>'
        f'<path d="M{zero:.1f} {top}V{bottom}" stroke="{_LINE}" stroke-width="2"/>'
        f'<rect x="{left}" y="{top}" width="{right - left}" height="{bottom - top}" fill="none" stroke="{_GRID}"/>'
        f'<path d="{dots}" stroke="{_INK}" stroke-width="2.4" stroke-linecap="round" fill="none"/>'
        f'<text x="{middle}" y="{bottom + 14}" font-size="11" text-anchor="middle" fill="{_MUTED}">'
        f"{2 * half:.1f} days</text>"
    )


def sheet(panels: list[tuple[dict[str, Any], Curves]]) -> str:
    """One picture with a panel for each star."""
    body = [
        panel(row, curves, n % _COLUMNS * _WIDE, _TOP + n // _COLUMNS * _HIGH) for n, (row, curves) in enumerate(panels)
    ]
    tall = _TOP + -(-len(body) // _COLUMNS) * _HIGH
    head = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 {tall:.0f}" width="1000" height="{tall:.0f}">',
        "<title>TESS light curves around eclipses predicted from Gaia orbits</title>",
        "<desc>Each panel shows the brightness of one star around the predicted time of an eclipse.</desc>",
        f'<rect width="1000" height="{tall:.0f}" fill="white"/><g fill="{_INK}" font-family="Arial, sans-serif">',
        f'<path d="M14 16v20" stroke="{_LINE}" stroke-width="2"/>'
        '<text x="24" y="31" font-size="13">Time predicted from the Gaia orbit</text>'
        f'<rect x="262" y="16" width="26" height="20" fill="{_LINE}" fill-opacity="0.14"/>'
        '<text x="296" y="31" font-size="13">Error of the prediction</text>'
        '<circle cx="470" cy="26" r="2.4"/><text x="480" y="31" font-size="13">Brightness measured by TESS</text>',
    ]
    return "\n".join([*head, *body, "</g></svg>\n"])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--eclipses", type=Path, required=True, help="Table of eclipses with predicted_bjd and dip_bjd")
    parser.add_argument("--curves", type=Path, required=True, nargs="+", help="Folders written by tess_fetch.py")
    parser.add_argument("--stars", required=True, help="Gaia source ids, with commas")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    table = pd.read_csv(args.eclipses, dtype={"source_id": str}).set_index("source_id", drop=False)
    panels = []
    for star in args.stars.split(","):
        path = next(p for f in args.curves if (p := f / f"{star}.npz").exists())
        panels.append((table.loc[star].to_dict(), load_raw(path)))
    args.out.write_text(sheet(panels), encoding="utf-8")


if __name__ == "__main__":
    main()
