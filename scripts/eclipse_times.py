"""Measure the middle of each eclipse, improve the period from repeated eclipses, and predict the next ones."""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from astropy.coordinates import SkyCoord, get_sun
from astropy.time import Time
from scipy.optimize import least_squares

from scripts.predicted_eclipses import load_raw


def trapezoid(
    times: np.ndarray, middle: float, width: float, slope: float, depth: float, exposure: float
) -> np.ndarray:
    """Light lost in an eclipse. ``width`` is the time at half depth, ``slope`` the time to go in. Mean of an exposure."""
    parts = middle + np.linspace(-0.4, 0.4, 5)[:, None] * exposure
    edge = np.abs(times - parts)
    return np.asarray(depth * np.clip((width / 2 + slope / 2 - edge) / slope, 0, 1).mean(axis=0))


def fit_eclipse(times: np.ndarray, flux: np.ndarray, guess: float, width: float) -> dict[str, float] | None:
    """Middle, error, depth and width. None if the data do not cover both sides of the eclipse."""
    near = np.abs(times - guess) < 1.6 * width + 0.3
    t, x = times[near] - guess, flux[near]
    if len(t) < 12:
        return None
    exposure = float(np.median(np.diff(t)))

    def baseline(lost: np.ndarray) -> np.ndarray:
        basis = np.vander(t, 3)
        out = lost < 1e-9
        if out.sum() < 6:
            out = np.ones(len(t), dtype=bool)
        return np.asarray(basis @ np.linalg.lstsq(basis[out], x[out], rcond=None)[0])

    def residual(p: np.ndarray) -> np.ndarray:
        lost = trapezoid(t, p[0], p[1], p[2] * p[1], p[3], exposure)
        return np.asarray(x - baseline(lost) * (1 - lost))

    low, high = [-1.2 * width, 0.05, 0.05, 1e-4], [1.2 * width, 3.0 * width + 0.2, 1.0, 1.0]
    depth = max(float(np.median(x) - x.min()), 1e-3)
    fits = [
        least_squares(residual, [m * width, w * width + 0.06, 0.4, min(depth, 0.9)], bounds=(low, high), x_scale="jac")
        for m in (-0.3, 0.0, 0.3)
        for w in (0.6, 1.0)
    ]
    best = min(fits, key=lambda f: f.cost)
    middle, full, share, lost = best.x
    noise = float(np.sqrt(2 * best.cost / max(len(t) - 7, 1)))
    error = noise * float(np.sqrt(max(np.linalg.inv(best.jac.T @ best.jac + 1e-12 * np.eye(4))[0, 0], 0.0)))
    # Both the way in and the way out must be in the data, or the middle is a guess.
    reach = share * full / 2 + exposure
    sides = [np.abs(t - (middle + s * full / 2)) < reach for s in (-1, 1)]
    if min(side.sum() for side in sides) < 2 or lost < 5 * noise / np.sqrt(max(full / exposure, 1)):
        return None
    # An eclipse with very few points leaves the middle free along the box. Such a time is worthless.
    if not error < 0.2 * full:
        return None
    return {"bjd": guess + middle, "bjd_error": max(error, 5e-4), "depth": lost, "width": full}


def period_fit(middles: np.ndarray, errors: np.ndarray, period: float, period_error: float) -> dict[str, Any]:
    """Period from repeated eclipses. The Gaia period must give the number of orbits between them without doubt."""
    order = np.argsort(middles)
    middles, errors = middles[order], errors[order]
    best = int(np.argmin(errors))
    single = {
        "epoch": float(middles[best]),
        "epoch_error": float(errors[best]),
        "period": period,
        "period_error": period_error,
        "period_from": "Gaia orbit",
    }
    cycles = np.zeros(len(middles))
    for n in range(1, len(middles)):
        step = (middles[n] - middles[n - 1]) / period
        slip = step * period_error / period
        if abs(step - np.round(step)) > max(3 * slip, 0.01) or 3 * slip > 0.5:
            return single | {"period_from": "Gaia orbit, eclipses disagree"}
        cycles[n] = cycles[n - 1] + np.round(step)
        if cycles[n] > cycles[0]:
            spans = cycles[1 : n + 1] > 0
            guess = float(np.median((middles[1 : n + 1] - middles[0])[spans] / cycles[1 : n + 1][spans]))
            period, period_error = guess, max(float(np.hypot(errors[n], errors[0]) / cycles[n]), 1e-6)
    if cycles[-1] == 0:
        return single
    weight = 1 / errors**2
    centre = float(np.round((cycles * weight).sum() / weight.sum()))
    basis = np.column_stack([np.ones(len(cycles)), cycles - centre])
    cover = np.linalg.inv(basis.T @ (basis * weight[:, None]))
    epoch, found = cover @ (basis.T @ (middles * weight))
    left = middles - basis @ np.array([epoch, found])
    scale = max(1.0, float((left**2 * weight).sum()) / max(len(middles) - 2, 1))
    return {
        "epoch": float(epoch),
        "epoch_error": float(np.sqrt(cover[0, 0] * scale)),
        "period": float(found),
        "period_error": float(np.sqrt(cover[1, 1] * scale)),
        "period_from": "eclipses",
    }


def measure(job: tuple[str, list[dict[str, Any]], dict[str, Any], Path]) -> tuple[list[Any], list[Any]]:
    star, rows, orbit, path = job
    curves = load_raw(path)
    times_out, elements = [], []
    for row in rows:
        found = []
        for guess in {round(float(v), 1): float(v) for v in str(row["dip_times"]).split()}.values():
            for t, x in curves:
                if t[0] <= guess <= t[-1]:
                    fit = fit_eclipse(t, x, guess, row["dip_width"])
                    if fit is not None:
                        found.append(fit)
        times_out += [{"source_id": star, "side": row["side"], **f} for f in found]
        if found:
            result = period_fit(
                np.array([f["bjd"] for f in found]),
                np.array([f["bjd_error"] for f in found]),
                float(orbit["period"]),
                float(orbit["period_error"]),
            )
            depth = float(np.median([f["depth"] for f in found]))
            elements.append({"source_id": star, "side": row["side"], "eclipses": len(found), "depth": depth, **result})
    return times_out, elements


def forecast(element: dict[str, Any], start: float, stop: float) -> list[dict[str, Any]]:
    first = int(np.ceil((start - element["epoch"]) / element["period"]))
    last = int(np.floor((stop - element["epoch"]) / element["period"]))
    return [
        {
            "source_id": element["source_id"],
            "side": element["side"],
            "bjd": element["epoch"] + n * element["period"],
            "error_d": float(np.hypot(element["epoch_error"], n * element["period_error"])),
            "depth": element["depth"],
        }
        for n in range(first, last + 1)
    ]


def with_sky(future: pd.DataFrame, stars: pd.DataFrame) -> pd.DataFrame:
    """Add the date, the position and the distance from the Sun. A star near the Sun cannot be observed."""
    out = future.merge(stars[["source_id", "ra", "dec", "phot_g_mean_mag"]], on="source_id").sort_values("bjd")
    when = Time(out["bjd"].to_numpy(), format="jd", scale="tdb")
    place = SkyCoord(out["ra"].to_numpy(), out["dec"].to_numpy(), unit="deg")
    out["sun_deg"] = get_sun(when).separation(place, origin_mismatch="ignore").deg.round(0)
    out.insert(1, "date", pd.to_datetime(out["bjd"] - 2440587.5, unit="D").dt.strftime("%Y-%m-%d %H:%M"))
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dips", type=Path, required=True, help="Table from predicted_eclipses.py")
    parser.add_argument("--orbits", type=Path, required=True)
    parser.add_argument("--stars", type=Path, required=True, help="Table with the source_id of the stars to measure")
    parser.add_argument("--curves", type=Path, required=True, nargs="+")
    parser.add_argument("--start", type=float, required=True, help="First date of the forecast (BJD)")
    parser.add_argument("--stop", type=float, required=True, help="Last date of the forecast (BJD)")
    parser.add_argument("--out", type=Path, required=True, help="Folder for times.csv, elements.csv and forecast.csv")
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    text = {"source_id": str}
    stars = set(pd.read_csv(args.stars, dtype=text)["source_id"])
    dips = pd.read_csv(args.dips, dtype=text)
    dips = dips[(dips["shift"] == 0) & dips["passes"] & dips["source_id"].isin(stars)]
    table = pd.read_csv(args.orbits, dtype=text)
    orbits = table.set_index("source_id")
    jobs = []
    for star, rows in dips.groupby("source_id"):
        path = next(p for f in args.curves if (p := f / f"{star}.npz").exists())
        jobs.append((star, rows.to_dict("records"), orbits.loc[star].to_dict(), path))
    with ProcessPoolExecutor(args.workers) as pool:
        results = list(pool.map(measure, jobs))
    times = pd.DataFrame([t for found, _ in results for t in found])
    elements = pd.DataFrame([e for _, found in results for e in found])
    future = pd.DataFrame([f for e in elements.to_dict("records") for f in forecast(e, args.start, args.stop)])
    times.round(5).to_csv(args.out / "times.csv", index=False)
    elements.round(6).to_csv(args.out / "elements.csv", index=False)
    with_sky(future, table).round(4).to_csv(args.out / "forecast.csv", index=False)
    print(f"{len(jobs)} stars, {elements['source_id'].nunique()} with a full eclipse, {len(times)} eclipses")
    print(elements["period_from"].value_counts().to_string())
    print(f"{len(future)} future eclipses of {future['source_id'].nunique()} stars")


if __name__ == "__main__":
    main()
