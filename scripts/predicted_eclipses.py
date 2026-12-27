"""Predict from the Gaia orbit when one star crosses the other, and look for the dip in TESS on those dates."""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from scripts.pair_clock import _GAIA_EPOCH, velocity_node

_SUN_AU = 215.03  # solar radii in one au
_SIDES = {
    "front": np.pi / 2,
    "behind": -np.pi / 2,
}  # true longitude when the companion is in front of or behind the star


_CHANCE = 0.05  # smallest geometric probability of an eclipse that is worth a search
_LIMIT = 20.0  # significance of a dip
_SHIFTS = (0.0, 0.17, 0.29, 0.41, 0.59, 0.71, 0.83)  # orbital phase added to the epoch

Curves = list[tuple[np.ndarray, np.ndarray]]


def radius(mass: float) -> float:
    """Main-sequence radius in solar units."""
    return float(mass ** (0.9 if mass < 1 else 0.75))


def crossing(orbit: dict[str, Any], side: str, r_host: float, draws: int = 2000) -> dict[str, float]:
    """Date, date error, geometry and duration of a crossing. ``chance`` is the probability that the discs touch."""
    rng = np.random.default_rng(int(orbit["source_id"]) % 2**32)

    def around(value: str, error: str) -> np.ndarray:
        return np.append(float(orbit[value]), rng.normal(float(orbit[value]), float(orbit[error]), draws))

    period = around("period", "period_error")
    ecc = np.clip(around("eccentricity", "eccentricity_error"), 0, 0.95)
    start = around("t_periastron", "t_periastron_error")
    omega = np.radians(around("arg_periastron", "arg_periastron_error") - float(orbit["arg_periastron"]))
    omega += np.radians(float(orbit["omega"]))
    correlation = orbit.get("periastron_correlation")
    if correlation is not None and np.isfinite(correlation):
        # The archive gives the correlation of periastron angle and time. Most of the two errors cancels.
        joint = correlation * (omega - omega[0]) / np.radians(float(orbit["arg_periastron_error"]))
        joint += np.sqrt(1 - correlation**2) * (start - start[0]) / float(orbit["t_periastron_error"])
        start = start[0] + joint * float(orbit["t_periastron_error"])
    elif float(orbit["eccentricity_error"]) > 0.3 * max(float(orbit["eccentricity"]), 0.01):
        # On a nearly circular orbit the errors of periastron time and angle cancel. Keep the well-measured sum.
        omega = np.full(draws + 1, omega[0])
        start = start[0] + np.append(0.0, rng.normal(0, 0.01, draws)) * period
    tilt = np.radians(around("inclination", "inclination_error"))
    total = float(orbit["m1"]) + float(orbit["m2"])
    axis = (total * (period / 365.25) ** 2) ** (1 / 3) * _SUN_AU
    anomaly = _SIDES[side] - omega
    eccentric = 2 * np.arctan2(np.sqrt(1 - ecc) * np.sin(anomaly / 2), np.sqrt(1 + ecc) * np.cos(anomaly / 2))
    mean = ((eccentric - ecc * np.sin(eccentric)) / (2 * np.pi)) % 1.0
    distance = axis * (1 - ecc**2) / (1 + ecc * np.cos(anomaly))
    impact = distance * np.abs(np.cos(tilt))
    reach = r_host + radius(float(orbit["m2"]))
    speed = 2 * np.pi * axis**2 * np.sqrt(1 - ecc**2) / period / distance
    phase = (start / period + mean) - (start[0] / period[0] + mean[0])
    phase = (phase + 0.5) % 1.0 - 0.5
    return {
        "epoch": _GAIA_EPOCH + start[0] + mean[0] * period[0],
        "epoch_error": float(np.std(phase * period[0])),
        "impact": float(impact[0]),
        "reach": reach,
        "distance": float(distance[0]),
        "chance": float((impact[1:] < reach).mean()),
        "duration": float(2 * reach / speed[0]),
    }


def dip_grid(times: np.ndarray, flux: np.ndarray, duration: float) -> pd.DataFrame:
    """Test a box dip at every moment of a light curve, for three widths up to the longest possible duration.

    A straight line through the data on both sides of the box gives the level, so slow trends do not matter.
    """
    start = times[0]
    t, x = times - start, flux - 1.0
    sums = [np.concatenate([[0.0], np.cumsum(v)]) for v in (np.ones_like(t), t, t * t, x, t * x, x * x)]

    def between(low: np.ndarray, high: np.ndarray) -> np.ndarray:
        first, last = np.searchsorted(t, low), np.searchsorted(t, high)
        return np.array([s[last] - s[first] for s in sums])

    tables = []
    for width in np.unique(np.clip(duration * np.array([0.35, 0.6, 1.0]), 0.1, 2.0)):
        middle = np.arange(0.0, t[-1], max(1 / 24, width / 6))
        inside = between(middle - width / 2, middle + width / 2)
        before = between(middle - 1.5 * width - 0.25, middle - 0.6 * width)
        after = between(middle + 0.6 * width, middle + 1.5 * width + 0.25)
        use = (inside[0] >= 3) & (before[0] >= 4) & (after[0] >= 4)
        inside, middle = inside[:, use], middle[use]
        n, st, stt, sx, stx, sxx = (before + after)[:, use]
        slope = (stx - st * sx / n) / (stt - st * st / n)
        level = (sx - slope * st) / n
        spread = np.maximum(sxx - level * sx - slope * stx, 0.0) / n
        depth = level + slope * inside[1] / inside[0] - inside[3] / inside[0]
        # Red noise: the points in a dip count as nine independent ones at most.
        size = depth / np.maximum(np.sqrt(spread), 1e-4) * np.sqrt(np.minimum(inside[0], 9))
        tables.append(pd.DataFrame({"time": middle + start, "width": width, "depth": depth, "significance": size}))
    return pd.concat(tables, ignore_index=True)


def load_raw(path: Path) -> Curves:
    """Light curves of one star as stored, one per sector, in time order."""
    with np.load(path) as data:
        sectors = [k[1:] for k in data.files if k[0] == "t"]
        curves = [(data["t" + k] + (data["z" + k][0] if "z" + k in data else 0.0), data["f" + k]) for k in sectors]
    return [(t[order], x[order].astype(float)) for t, x in curves for order in [np.argsort(t)] if len(t) > 200]


def windows(
    event: dict[str, float], period: float, error: float, curves: Curves, shift: float
) -> list[tuple[float, float]]:
    """Centre and half width of each search window that touches a light curve."""
    found = []
    for times, _ in curves:
        first = np.ceil((times[0] - event["epoch"]) / period - shift)
        last = np.floor((times[-1] - event["epoch"]) / period - shift)
        for cycle in np.arange(first, last + 1):
            half = 2 * float(np.hypot(event["epoch_error"], cycle * error)) + 0.1
            if half < min(0.08 * period, 6.0):
                found.append((event["epoch"] + (cycle + shift) * period, half))
    return found


def survey_star(job: tuple[dict[str, Any], Path]) -> list[dict[str, Any]]:
    """Search the stored light curves of one star."""
    orbit, path = job
    return survey(orbit, load_raw(path))


def survey(orbit: dict[str, Any], curves: Curves, smallest: float = _CHANCE) -> list[dict[str, Any]]:
    """The strongest dip in the windows of each crossing, for the true epoch and for shifted epochs.

    The shifted epochs are the control: the same star and the same search on the wrong dates.
    """
    omega = velocity_node(orbit)
    if omega is None:
        return []
    orbit = {**orbit, "omega": omega}
    known = float(orbit.get("radius_gspphot") or np.nan)
    r_host = known if np.isfinite(known) else radius(float(orbit["m1"]))
    period, error = float(orbit["period"]), float(orbit["period_error"])
    events = {side: crossing(orbit, side, r_host) for side in _SIDES}
    if max(e["chance"] for e in events.values()) < smallest or not curves:
        return []

    def close(times: np.ndarray, places: list[tuple[float, float]], margin: float) -> np.ndarray:
        near = np.zeros(len(times), dtype=bool)
        for centre, half in places:
            near |= np.abs(times - centre) < half + margin
        return near

    true = {side: windows(e, period, error, curves, 0.0) for side, e in events.items()}
    rows = []
    for side, event in events.items():
        if event["chance"] < smallest:
            continue
        grid = pd.concat([dip_grid(t, x, event["duration"]) for t, x in curves], ignore_index=True)
        times = grid["time"].to_numpy()
        real = close(times, true["front"] + true["behind"], event["duration"])
        for shift in _SHIFTS:
            places = windows(event, period, error, curves, shift)
            here = close(times, places, 0.0) & (~real if shift else True)
            if not here.any():
                continue
            best = grid[here].loc[grid.loc[here, "significance"].idxmax()]
            away = grid[~real & ~close(times, places, event["duration"])]
            strong = grid[here & (grid["significance"] > _LIMIT) & (grid["depth"] > best["depth"] / 2)]
            seen = [
                strong.loc[strong["significance"].where(np.abs(strong["time"] - c) < h).idxmax(), "time"]
                for c, h in places
                if (np.abs(strong["time"] - c) < h).any()
            ]
            row = {"source_id": orbit["source_id"], "side": side, "shift": shift, "windows": len(places)}
            row |= {f"dip_{k}": float(best[k]) for k in ("time", "width", "depth", "significance")}
            row["dips"] = len(np.unique(np.round(np.array(seen), 1)))
            row["dip_times"] = " ".join(f"{t:.2f}" for t in seen)
            row["away_significance"] = float(away["significance"].max()) if len(away) else np.nan
            row["away_depth"] = float(away["depth"].max()) if len(away) else np.nan
            row["predicted"] = min((c for c, _ in places), key=lambda c: abs(c - best["time"]))
            row |= event
            row["passes"] = passes(row)
            rows.append(row)
    return rows


def passes(row: dict[str, Any]) -> bool:
    """A strong dip on a predicted date, with nothing like it on other dates."""
    return bool(
        row["dip_significance"] > _LIMIT
        and row["dip_depth"] > 0.002
        and row["dip_depth"] > 2 * row["away_depth"]
        and row["dip_significance"] > 2 * row["away_significance"]
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--orbits", type=Path, required=True, help="Census table with m1, m2 and the orbit")
    parser.add_argument("--curves", type=Path, required=True, nargs="+", help="Folders written by tess_fetch.py")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    orbits = pd.read_csv(args.orbits, dtype={"source_id": str})
    jobs = []
    for row in orbits.to_dict("records"):
        paths = [p for f in args.curves if (p := f / f"{row['source_id']}.npz").exists()]
        if paths:
            jobs.append((row, paths[0]))
    with ProcessPoolExecutor(args.workers) as pool:
        table = pd.DataFrame([row for rows in pool.map(survey_star, jobs, chunksize=8) for row in rows])
    table.to_csv(args.out, index=False)
    print(f"{len(jobs)} stars with light curves, {table[table['shift'] == 0]['source_id'].nunique()} with data on time")
    counts = table.groupby("shift").agg(searched=("source_id", "nunique"), passed=("passes", "sum"))
    print(counts.to_string())


if __name__ == "__main__":
    main()
