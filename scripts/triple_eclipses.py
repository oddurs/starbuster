"""Search for a third star that crosses a close eclipsing pair.

The pair makes short dips that repeat inside one TESS sector. The third star makes other dips on the dates that the long
Gaia orbit predicts. The search finds the pair in TESS alone, removes it, and applies the rule of predicted_eclipses.py.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from astropy.timeseries import BoxLeastSquares

from scripts import eclipse_pixels
from scripts.predicted_eclipses import Curves, load_raw, survey

_RATIO = 4.0  # smallest outer period in inner periods. Closer triples are not stable
_CYCLES = 2.4  # inner cycles in one sector that a mean light curve needs: three dips fit into it
_BINS = 40
_SHORTEST = 0.35  # days
_PEAKS = 12  # periods to test in each sector
_SECTORS = 4  # sectors that decide between the periods
_CLEAR = 2.4  # smallest depth of the pair in units of the noise of one point
_WRONG = (0.9137, 0.9561, 1.0439, 1.0863, 1.1297)  # factors for the control of the pair period
_REAL = 2.0  # smallest ratio to the depth that the wrong periods give
_PRESENT = 0.5  # smallest part of the cycles that must show the dip
_STRAYS = 3  # dips that are not eclipses of the long orbit
_SHORT = 0.35  # part of the cycle that short eclipses can take
_PAIR_DIPS = 3  # dips of the pair to test in the images


def running_median(times: np.ndarray, flux: np.ndarray, days: float) -> np.ndarray:
    points = max(5, int(days / float(np.median(np.diff(times)))))
    return pd.Series(flux).rolling(points, center=True, min_periods=points // 3).median().bfill().ffill().to_numpy()


def mean_shape(times: np.ndarray, flat: np.ndarray, period: float) -> tuple[np.ndarray, np.ndarray]:
    """Phase of each point, and the median light curve of the pair in equal bins of phase."""
    cycle, phase = np.divmod(times / period, 1.0)
    # A bin must be shorter than a dip, which can last two hours, and hold at least a few points.
    bins = int(min(max(_BINS, period / 0.06), len(times) // 7))
    index = np.minimum((phase * bins).astype(int), bins - 1)
    order = np.lexsort((flat, index))
    count = np.bincount(index, minlength=bins)
    first = np.cumsum(count) - count
    ranked = flat[order]
    last = len(ranked) - 1
    shape = (ranked[np.minimum(first + (count - 1) // 2, last)] + ranked[np.minimum(first + count // 2, last)]) / 2
    # One dip alone is no evidence of a pair, so a bin needs three cycles.
    seen = np.unique(index * 1000 + (cycle - cycle.min()).astype(int)) // 1000
    return phase, np.where(np.bincount(seen, minlength=bins) >= 3, shape, 1.0)


def flatten(curves: Curves, period: float) -> Curves:
    """Sectors with enough cycles, without slow changes."""
    long = [(t, x) for t, x in curves if t[-1] - t[0] >= _CYCLES * period]
    return [(t, x / running_median(t, x, max(period, 1.0))) for t, x in long]


def without_pair(curves: Curves, period: float, cut: bool) -> Curves:
    """Divide each sector by the mean light curve of the close pair. A dip that does not repeat with it stays.

    With ``cut``, the points in the eclipses of the pair are left out. A small error in a deep eclipse looks like a new
    dip, but a cut can also remove a dip of the third star.
    """
    clean = []
    for times, flux in curves:
        for _, flat in flatten([(times, flux)], period):
            phase, shape = mean_shape(times, flat, period)
            middle = (np.arange(-1, len(shape) + 1) + 0.5) / len(shape)
            wrapped = np.concatenate([shape[-1:], shape, shape[:1]])
            deep = wrapped < 1 - max(0.1 * (1 - shape.min()), 0.0015)
            eclipsed = np.interp(phase, middle, np.convolve(deep, [1, 1, 1], "same") > 0) > 0
            keep = ~eclipsed if cut and eclipsed.mean() < _SHORT else np.ones(len(times), dtype=bool)
            clean.append((times[keep], (flux / np.interp(phase, middle, wrapped))[keep]))
    return clean


def pair_signal(curves: Curves, period: float) -> tuple[float, float]:
    """Depth of the dips of the pair, and the ratio to the depth that wrong periods give."""
    flat = flatten(curves, period)

    def depth(trial: float) -> float:
        return float(np.median([np.median(s) - np.sort(s)[1] for _, s in (mean_shape(t, x, trial) for t, x in flat)]))

    if not flat:
        return 0.0, 0.0
    real = depth(period)
    return real, real / max(1e-5, float(np.median([depth(period * f) for f in _WRONG])))


def pair_dips(curves: Curves, period: float) -> tuple[float, list[float]]:
    """Part of the observed cycles that show the dip, and the times of the dips."""
    present, times_seen = [], []
    for times, flat in flatten(curves, period):
        phase, shape = mean_shape(times, flat, period)
        middle = (int(np.argmin(shape)) + 0.5) / len(shape)
        depth = 1 - shape.min()
        near = np.abs((phase - middle + 0.5) % 1 - 0.5) * period < 0.08
        cycle = np.round(times / period - middle)
        for number in np.unique(cycle[near]):
            here = near & (cycle == number)
            if here.sum() < 2:
                continue
            lowest = float(flat[here].min())
            present.append(lowest < 1 - 0.5 * depth)
            inside = times[0] + 1 < (number + middle) * period < times[-1] - 1
            if present[-1] and lowest > 1 - 2 * depth and inside:
                times_seen.append(float(times[here][np.argmin(flat[here])]))
    if not present:
        return 0.0, []
    return float(np.mean(present)), times_seen


def all_dips(curves: Curves) -> list[float]:
    """Times of all short dips, with or without a period."""
    found = []
    for times, flux in curves:
        flat = flux / running_median(times, flux, 0.65)
        noise = 1.4826 * float(np.median(np.abs(flat - np.median(flat))))
        low = np.flatnonzero(flat < 1 - max(4 * noise, 0.001))
        for dip in np.split(low, np.flatnonzero(np.diff(low) > 3) + 1):
            if len(dip) >= 2 and times[0] + 0.5 < times[dip[0]] and times[dip[-1]] < times[-1] - 0.5:
                found.append(float(times[dip].mean()))
    return found


def strays(times: list[float], period: float) -> list[float]:
    """The dips that are not the two eclipses of the long orbit.

    The two eclipses can fit a short period by chance. They always occur at the same two phases of the long orbit.
    """
    left = np.array(times)
    for _ in range(2):
        if len(left) == 0:
            break
        phase = left / period % 1.0
        near = np.abs((phase[:, None] - phase[None, :] + 0.5) % 1 - 0.5) < 0.04
        left = left[~near[np.argmax(near.sum(axis=1))]]
    return [float(t) for t in left]


def find_pair(curves: Curves) -> tuple[float, float] | None:
    """Period of short dips that repeat inside a TESS sector, and their depth in units of the noise."""
    sectors = []
    for times, flux in curves:
        flat = flux / running_median(times, flux, 0.65)
        noise = 1.4826 * float(np.median(np.abs(flat - np.median(flat))))
        if noise == 0:
            continue
        flat = np.minimum(flat, 1 + 3 * noise)
        low = np.flatnonzero(flat < 1 - max(4 * noise, 0.001))
        dips = np.split(low, np.flatnonzero(np.diff(low) > 3) + 1)
        sectors.append((sum(len(d) >= 2 for d in dips), times, flat, noise))
    # The sectors with the most dips decide.
    sectors = sorted(sectors, key=lambda s: -s[0])[:_SECTORS]
    periods: list[float] = []
    for count, times, flat, noise in sectors:
        if count < 3:
            continue
        span = times[-1] - times[0]
        trial = 1 / np.arange(_CYCLES / span, 1 / _SHORTEST, 0.02 / span)
        power = BoxLeastSquares(times, flat, dy=noise).power(trial, [0.08, 0.16, 0.3], objective="snr").power
        peaks = np.flatnonzero((power[1:-1] > power[:-2]) & (power[1:-1] >= power[2:])) + 1
        periods += trial[peaks[np.argsort(power[peaks])[-_PEAKS:]]].tolist()

    def score(period: float) -> float:
        # The dip of a third star can give a high peak in one sector. The median light curve of all sectors ignores it.
        sizes = []
        for _, times, flat, noise in sectors:
            if times[-1] - times[0] >= _CYCLES * period:
                shape = mean_shape(times, flat, period)[1]
                sizes.append(float(np.median(shape) - np.sort(shape)[1]) / noise)
        return float(np.mean(sizes)) if sizes else 0.0

    if not periods:
        return None
    ordered = np.sort(periods)
    ordered = ordered[np.append(True, np.diff(ordered) > 0.002 * ordered[1:])]
    sizes = np.array([score(p) for p in ordered])
    # Fractions and multiples of the true period also fit. Take the period that shows its dip in the most cycles, and the
    # shortest one of these.
    good = ordered[sizes >= 0.85 * sizes.max()]
    first = max(good, key=lambda p: (round(pair_dips(curves, p)[0], 1), -p))
    best = max(first * np.linspace(0.996, 1.004, 9), key=score)
    return float(best), score(best)


def scan_star(job: tuple[dict[str, Any], Path]) -> list[dict[str, Any]]:
    """Find a close pair in TESS alone, then look for the third star. One row without a shift stands for the pair."""
    orbit, path = job
    curves = load_raw(path)
    found = find_pair(curves)
    if found is None or found[1] < _CLEAR or float(orbit["period"]) < _RATIO * found[0]:
        return []
    inner, size = found
    depth, ratio = pair_signal(curves, inner)
    if ratio < _REAL or depth < 0.001:
        return []
    present, dips = pair_dips(curves, inner)
    others = strays(all_dips(curves), float(orbit["period"]))
    if present < _PRESENT or not dips or len(others) < _STRAYS:
        return []
    # The image test uses dips that were seen, not dips from the period, because the period can be wrong.
    tested = others[:: max(1, len(others) // (3 * _PAIR_DIPS))]
    pair = {"source_id": orbit["source_id"], "inner_period": inner, "pair_size": size, "pair_depth": depth}
    pair |= {
        "pair_ratio": ratio,
        "pair_present": present,
        "strays": len(others),
        "pair_dips": " ".join(f"{t:.3f}" for t in tested),
    }
    tries = [survey(orbit, without_pair(curves, inner, cut), smallest=0.0) for cut in (False, True)]
    # Both ways test the same shifted dates, so the control stays fair.
    return [pair] + [row | pair for rows in tries for row in rows]


def third_star(rows: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The strongest dip of a third star on a predicted date, if the search found one."""
    dips = [r for r in rows if r.get("shift") == 0 and r["passes"]]
    return max(dips, key=lambda r: r["dip_significance"]) if dips else None


def depth_at(curves: Curves, when: float) -> float:
    """Depth of one dip. The mean light curve of the pair is too shallow for this if the period is not exact."""
    for times, flux in curves:
        near = np.abs(times - when) < 0.1
        if near.any():
            return float(1 - np.min((flux / running_median(times, flux, 1.0))[near]))
    raise ValueError(f"no data at {when}")


def places(orbit: dict[str, Any], row: dict[str, Any], curve: Path, images: Path) -> dict[str, str]:
    """Which star makes the dips? A pair next to the star of the long orbit looks like a triple star."""

    def test(when: float, width: float, depth: float) -> str:
        dip = {"dip_bjd": when, "dip_width_d": width, "dip_depth": depth}
        return str(eclipse_pixels.check(({**orbit, **dip}, curve, images))["verdict"])

    curves = load_raw(curve)
    # The third star can make a group of dips, which lasts a few days.
    dips = [t for t in map(float, str(row["pair_dips"]).split()) if abs(t - row["dip_time"]) > 3]
    dips = dips[:: max(1, len(dips) // _PAIR_DIPS)][:_PAIR_DIPS]
    pair = [test(t, 0.15, depth_at(curves, t)) for t in dips]
    return {"outer": test(row["dip_time"], row["dip_width"], row["dip_depth"]), "pair": ", ".join(pair)}


def on_star(found: dict[str, str]) -> bool:
    """True if the third star and at least two dips of the pair are on the star, and no dip points to another place."""
    pair = [v for v in found["pair"].split(", ") if v != "too few images"]
    return found["outer"] == "target" and len(pair) >= 2 and set(pair) == {"target"}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stars", type=Path, required=True, help="Census table with m1, m2 and the orbit")
    parser.add_argument("--curves", type=Path, required=True, nargs="+", help="Folders written by tess_fetch.py")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    paths = {p.stem: p for folder in args.curves for p in folder.glob("*.npz")}
    stars = pd.read_csv(args.stars, dtype={"source_id": str}, low_memory=False)
    stars = stars[stars["source_id"].isin(paths) & (stars["period"] > _RATIO * _SHORTEST)]
    work = [(s, paths[s["source_id"]]) for s in stars.to_dict("records")]
    with ProcessPoolExecutor(args.workers) as pool:
        table = pd.DataFrame([row for rows in pool.map(scan_star, work, chunksize=32) for row in rows])
    table.to_csv(args.out, index=False)
    print(f"{len(work)} stars, {table['source_id'].nunique()} with a close pair")
    print(table.groupby("shift").agg(searched=("source_id", "nunique"), passed=("passes", "sum")).to_string())
    print(table[table["passes"].eq(True) & (table["shift"] == 0)]["source_id"].drop_duplicates().to_string(index=False))


if __name__ == "__main__":
    main()
