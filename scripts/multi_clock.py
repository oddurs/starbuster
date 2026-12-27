"""Time every periodic signal of a star against its Gaia orbit, not only the strongest one.

A pulsating star has several frequencies, and all of them must arrive with the same delay. The strongest signal can also
come from another star and hide a signal of the companion. Each signal is measured, removed, and the search repeats.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from scripts import pair_clock as clock

Curves = list[tuple[np.ndarray, np.ndarray]]

_MAX_SIGNALS = 6
_SAMPLING = 48.0  # samples per day; a frequency f above half of this appears at _SAMPLING - f
_MAX_ORDERS = 60
_MASK = 1.5 / 27.0  # a removed signal leaves traces this close in frequency
_FREQS = np.arange(1.0, 23.5, 1 / (27.0 * 4))
_PEAK_OVER_MEDIAN = 3.5


def refine(curves: Curves, freq: float) -> float:
    """The frequency of a peak on a grid fine enough to remove the signal."""
    near = freq + np.linspace(-1.0, 1.0, 41) * (_FREQS[1] - _FREQS[0])
    return float(near[np.argmax(clock.spectrum(curves, near))])


def harmonics(freq: float) -> np.ndarray:
    """All multiples of half the photometric frequency. An eclipse has power far beyond the harmonics that we time."""
    return np.arange(1, min(int(2 * _SAMPLING / freq), _MAX_ORDERS) + 1) * freq / 2


def independent(freqs: np.ndarray, freq: float) -> np.ndarray:
    """Frequencies that are neither a harmonic of ``freq`` nor the mirror image of one."""
    orders = harmonics(freq)
    traces = np.concatenate([orders, _SAMPLING - orders])
    return np.asarray((abs(freqs[:, None] - traces) > _MASK).all(axis=1))


def remove(curves: Curves, freq: float) -> Curves:
    """Subtract the harmonics of a signal. Each sector has its own phase, so no source is assumed."""
    left = []
    for t, x in curves:
        angle = 2 * np.pi * harmonics(freq)[:, None] * (t - t[0])
        design = np.vstack([np.ones_like(t), np.cos(angle), np.sin(angle)]).T
        left.append((t, x - design @ np.linalg.lstsq(design, x, rcond=None)[0]))
    return left


def find_signals(curves: Curves, first: float | None = None) -> list[tuple[float, Curves]]:
    """Frequencies in order of strength. Each comes with the light curves from which stronger signals are removed."""
    found: list[tuple[float, Curves]] = []
    allowed = np.ones(len(_FREQS), dtype=bool)
    while len(found) < _MAX_SIGNALS and allowed.any():
        if first is not None and not found:
            freq = first
        else:
            power = clock.spectrum(curves, _FREQS)
            best = int(np.argmax(np.where(allowed, power, 0.0)))
            if power[best] < _PEAK_OVER_MEDIAN * np.median(power):
                break
            freq = refine(curves, float(_FREQS[best]))
        found.append((freq, curves))
        curves = remove(curves, freq)
        allowed &= independent(_FREQS, freq)
    return found


def joint_fakes(signals: list[tuple[float, Curves, float]], orbit: dict[str, Any], count: int = 200) -> np.ndarray:
    """Gain of the companion over a background star, summed over all signals, for fake orbits of the same size."""
    rng = np.random.default_rng(int(orbit["source_id"]) % 2**32)
    fakes = [clock.fake_orbit(orbit, rng) for _ in range(count)]
    ratio = float(orbit["m1"]) / float(orbit["m2"])
    gain = np.zeros(count)
    for freq, curves, scale in signals:
        chunks = clock.fold_chunks(curves, freq / 2)
        offsets = clock.offset_grid(chunks)
        static = clock.best_offset(chunks, freq / 2, offsets, np.zeros_like(chunks.time))[1]
        for i, fake in enumerate(fakes):
            late = -ratio * clock.host_delay(chunks.time, fake)
            gain[i] += (clock.best_offset(chunks, freq / 2, offsets, late)[1] - static) / scale
    return gain


def joint_grade(row: dict[str, Any]) -> str:
    """The limits of the single-signal rule, applied to the sum over at least two signals that each prefer the
    companion. The grade "reversed" means that the reversed orbit passes the same limits."""
    pair, mirror, host = row["joint_static"], row["joint_mirror"], row["joint_static"] - row["joint_host"]
    if min(pair, pair - host) > 25 and pair > mirror:
        return "confirmed" if row["supporting"] >= 2 and row["joint_fake_rate"] <= 0.05 else ""
    if min(mirror, mirror - host) > 25 and mirror > pair:
        return "reversed" if row["opposing"] >= 2 and row["joint_mirror_fake_rate"] <= 0.05 else ""
    return ""


def passes(row: dict[str, Any], sign: int = 1) -> bool:
    """The single-signal rule, with a mass ratio near the one from the census.

    A sign of -1 applies the same limits to the reversed orbit, which estimates the false detections. That signal must
    also beat the visible star, because a visible star that pulsates has a negative ratio too.
    """
    ratio = sign * row.get("r", np.nan) / row["r_expected"]
    if not 0.4 < ratio < 2.5:
        return False
    if sign > 0:
        return str(row["grade"]).startswith("confirmed")
    mirror = row["mirror_over_static"]
    host = row["pair_over_static"] - row["pair_over_host"]
    return bool(
        mirror > 25
        and mirror - host > 25
        and mirror > row["pair_over_static"]
        and row["mirror_fake_rate"] <= 0.05
        and -row["r"] > 3 * row["r_error"]
    )


def survey_star(job: tuple[dict[str, Any], Path]) -> list[dict[str, Any]]:
    orbit, path = job
    omega = clock.velocity_node(orbit)
    curves = clock.load_curves(path)
    if omega is None or len(curves) < 3:
        return []
    orbit = {**orbit, "omega": omega}
    inner = float(orbit.get("inner_eclipse_period") or np.nan)
    rows: list[dict[str, Any]] = []
    used: list[tuple[float, Curves, float]] = []
    for rank, (freq, left) in enumerate(find_signals(curves, 2.0 / inner if inner < 5 else None), 1):
        timed = clock.time_signal(left, freq / 2, orbit)
        rows.append(
            {"source_id": orbit["source_id"], "rank": rank, "sectors": len(curves), "frequency": freq}
            | {"grade": clock.grade(timed), **timed}
        )
        rows[-1] |= {"confirmed": passes(rows[-1]), "reversed": passes(rows[-1], -1)}
        used.append((freq, left, timed["scale"]))
    joint: dict[str, Any] = {
        "signals": len(rows),
        "joint_static": sum(r["pair_over_static"] for r in rows),
        "joint_host": sum(r["pair_over_host"] for r in rows),
        "joint_mirror": sum(r["mirror_over_static"] for r in rows),
        "supporting": sum(r["pair_over_static"] > 6 and r["pair_over_host"] > 6 for r in rows),
        "opposing": sum(
            min(r["mirror_over_static"], r["mirror_over_static"] - r["pair_over_static"] + r["pair_over_host"]) > 6
            for r in rows
        ),
        "joint_fake_rate": np.nan,
        "joint_mirror_fake_rate": np.nan,
    }
    if len(rows) > 1 and max(joint["joint_static"], joint["joint_mirror"]) > 16:
        fakes = joint_fakes(used, orbit)
        joint["joint_fake_rate"] = float((1 + (fakes >= joint["joint_static"]).sum()) / (1 + len(fakes)))
        joint["joint_mirror_fake_rate"] = float((1 + (fakes >= joint["joint_mirror"]).sum()) / (1 + len(fakes)))
    joint["joint_grade"] = joint_grade(joint)
    return [{**row, **joint} for row in rows]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--orbits", type=Path, required=True, help="Classified census table")
    parser.add_argument("--stars", type=Path, required=True, help="CSV whose source_id column selects the stars")
    parser.add_argument("--curves", type=Path, required=True, nargs="+", help="Folders written by tess_fetch.py")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    wanted = set(pd.read_csv(args.stars, dtype={"source_id": str})["source_id"])
    orbits = pd.read_csv(args.orbits, dtype={"source_id": str})
    orbits = orbits[orbits["source_id"].isin(wanted)]
    jobs = []
    for row in orbits.to_dict("records"):
        paths = [folder / f"{row['source_id']}.npz" for folder in args.curves]
        jobs += [(row, path) for path in paths if path.exists()][:1]
    with ProcessPoolExecutor(args.workers) as pool:
        table = pd.DataFrame([row for rows in pool.map(survey_star, jobs, chunksize=4) for row in rows])
    table.to_csv(args.out, index=False)
    print(f"{table['source_id'].nunique()} stars, {len(table)} signals")
    print(table.groupby("rank")[["confirmed", "reversed"]].sum().to_string())
    print("Joint:", table.drop_duplicates("source_id")["joint_grade"].value_counts().to_dict())


if __name__ == "__main__":
    main()
