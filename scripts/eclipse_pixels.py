"""Find which star loses light in an eclipse. TESS images before and during the dip show where the light goes missing."""

from __future__ import annotations

import argparse
import io
import json
import time
import warnings
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import requests
from astropy.io import fits
from astropy.wcs import WCS
from scipy.optimize import least_squares

_CUT = "https://mast.stsci.edu/tesscut/api/v0.1/astrocut"
_TIC = "https://mast.stsci.edu/api/v0/invoke"
_SIZE = 11  # pixels on each side of an image
_SIGMA = 0.75  # width of a star in pixels
_PIXEL = 21.0  # arcseconds
_REACH = 3.0  # pixels; light from farther stars does not reach the aperture


def sector_of(path: Path, when: float) -> int:
    """TESS sector whose light curve contains the time."""
    with np.load(path) as data:
        for key in (k[1:] for k in data.files if k[0] == "t"):
            times = data["t" + key] + (data["z" + key][0] if "z" + key in data else 0.0)
            if times.min() <= when <= times.max():
                return int(key)
    raise ValueError(f"{path.stem} has no data at {when}")


def cutout(ra: float, dec: float, sector: int, path: Path) -> None:
    params: dict[str, Any] = {"ra": ra, "dec": dec, "y": _SIZE, "x": _SIZE, "sector": sector}
    for attempt in range(4):
        reply = requests.get(_CUT, params=params, timeout=120)
        if reply.ok:
            break
        time.sleep(5 * (attempt + 1))
    reply.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(reply.content)) as archive:
        path.write_bytes(archive.read(archive.namelist()[0]))


def neighbours(ra: float, dec: float) -> list[tuple[float, float, float]]:
    """Position and TESS magnitude of the stars in the TESS input catalogue near a position."""
    query = {
        "service": "Mast.Catalogs.Tic.Cone",
        "format": "json",
        "pagesize": 2000,
        "params": {"ra": ra, "dec": dec, "radius": _REACH * _PIXEL / 3600},
    }
    for attempt in range(4):
        reply = requests.get(_TIC, params={"request": json.dumps(query)}, timeout=60)
        if reply.ok:
            return [(r["ra"], r["dec"], r["Tmag"]) for r in reply.json()["data"] if r["Tmag"] is not None]
        time.sleep(5 * (attempt + 1))
    reply.raise_for_status()
    raise AssertionError("unreachable")


def missing_light(times: np.ndarray, images: np.ndarray, middle: float, width: float) -> tuple[np.ndarray, np.ndarray]:
    """Image before and after the dip minus the image in the dip, and its error. A slow trend cancels."""
    away = np.abs(times - middle)
    during = away < 0.3 * width
    before = (times < middle) & (away > 0.75 * width) & (away < 0.75 * width + max(width, 0.4))
    after = (times > middle) & (away > 0.75 * width) & (away < 0.75 * width + max(width, 0.4))
    if during.sum() < 2 or before.sum() < 3 or after.sum() < 3:
        raise ValueError("too few images")
    level = (images[before].mean(axis=0) + images[after].mean(axis=0)) / 2
    spread = np.concatenate([images[before] - images[before].mean(axis=0), images[after] - images[after].mean(axis=0)])
    error = spread.std(axis=0) * np.sqrt(1 / during.sum() + 1 / (2 * before.sum()) + 1 / (2 * after.sum()))
    return level - images[during].mean(axis=0), np.maximum(error, np.median(error))


def star_position(image: np.ndarray, error: np.ndarray, start: tuple[float, float]) -> tuple[float, float, float]:
    """Column, row and significance of one star near ``start``."""
    y, x = np.mgrid[: image.shape[0], : image.shape[1]]
    near = np.hypot(x - start[0], y - start[1]) < _REACH + 0.5
    x, y, z, e = x[near], y[near], image[near], error[near]

    def solve(col: float, row: float) -> tuple[np.ndarray, np.ndarray]:
        shape = np.exp(-((x - col) ** 2 + (y - row) ** 2) / (2 * _SIGMA**2))
        basis = np.column_stack([shape, np.ones_like(shape)]) / e[:, None]
        level = np.linalg.lstsq(basis, z / e, rcond=None)[0]
        return z / e - basis @ level, level

    peak = np.argmax(z)
    fits_ = [least_squares(lambda p: solve(*p)[0], p0) for p0 in (start, (float(x[peak]), float(y[peak])))]
    best = min(fits_, key=lambda f: f.cost)
    height = solve(*best.x)[1][0]
    return float(best.x[0]), float(best.x[1]), float(height / np.median(e))


def verdict(place: tuple[float, float], stars: list[tuple[float, float, float]], depth: float) -> dict[str, Any]:
    """Compare the place of the missing light with the target (first star) and the stars bright enough to make the dip."""
    target = stars[0]
    flux = [10 ** (-0.4 * (s[2] - target[2])) for s in stars]
    distance = [float(np.hypot(place[0] - s[0], place[1] - s[1])) for s in stars]
    # A star can make the dip only if its whole light covers the missing part of the total light.
    able = [n for n in range(1, len(stars)) if flux[n] > depth * sum(flux)]
    apart = [n for n in able if np.hypot(stars[n][0] - target[0], stars[n][1] - target[1]) > 0.5]
    rival = min((distance[n] for n in able), default=np.nan)
    if distance[0] < 0.6 and all(distance[n] > distance[0] + 0.3 for n in able):
        result = "target"
    elif apart and min(distance[n] for n in apart) + 0.3 < distance[0]:
        result = "neighbour"
    elif distance[0] < 1.0:
        result = "target or close neighbour" if able else "target"
    else:
        result = "unclear"
    return {"offset_px": distance[0], "rivals": len(able), "rival_offset_px": rival, "verdict": result}


def check(job: tuple[dict[str, Any], Path, Path]) -> dict[str, Any]:
    row, curve, folder = job
    result = {"source_id": row["source_id"]}
    sector = sector_of(curve, row["dip_bjd"])
    path = folder / f"{row['source_id']}-{sector}.fits"
    if not path.exists():
        cutout(row["ra"], row["dec"], sector, path)
    with fits.open(path) as hdus, warnings.catch_warnings():
        warnings.simplefilter("ignore")
        data = hdus[1].data
        good = (data["QUALITY"] == 0) & np.isfinite(data["FLUX"]).all(axis=(1, 2)) & np.isfinite(data["TIME"])
        times, images = data["TIME"][good] + 2457000.0, data["FLUX"][good].astype(float)
        # Stray light from the Earth and the Moon covers the whole image. The faint pixels measure it.
        images -= np.percentile(images, 20, axis=(1, 2))[:, None, None]
        wcs = WCS(hdus[2].header)
        listed = neighbours(row["ra"], row["dec"])
        gap = [np.hypot((s[0] - row["ra"]) * np.cos(np.radians(row["dec"])), s[1] - row["dec"]) * 3600 for s in listed]
        # The brightest entry within 4 arcseconds is the target.
        first = min((n for n in range(len(listed)) if gap[n] < 4), key=lambda n: listed[n][2])
        order = [first, *(n for n in range(len(listed)) if n != first)]
        places = [wcs.all_world2pix(listed[n][0], listed[n][1], 0) for n in order]
    stars = [(float(p[0]), float(p[1]), float(listed[n][2])) for p, n in zip(places, order, strict=True)]
    try:
        image, error = missing_light(times, images, row["dip_bjd"], row["dip_width_d"])
    except ValueError as problem:
        return result | {"sector": sector, "verdict": str(problem)}
    col, line, size = star_position(image, error, stars[0][:2])
    found = verdict((col, line), stars, row["dip_depth"])
    if size < 5:
        found["verdict"] = "too faint"
    return result | {"sector": sector, "significance": size, **found}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--eclipses", type=Path, required=True, help="Table with ra, dec, dip_bjd and dip_width_d")
    parser.add_argument("--curves", type=Path, required=True, nargs="+")
    parser.add_argument("--images", type=Path, required=True, help="Folder for the TESS images")
    parser.add_argument("--status", help="Check only the stars with this status")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--workers", type=int, default=6)
    args = parser.parse_args()
    table = pd.read_csv(args.eclipses, dtype={"source_id": str})
    if args.status:
        table = table[table["status"] == args.status]
    args.images.mkdir(parents=True, exist_ok=True)
    jobs = []
    for row in table.head(args.limit or len(table)).to_dict("records"):
        curve = next(p for f in args.curves if (p := f / f"{row['source_id']}.npz").exists())
        jobs.append((row, curve, args.images))
    with ThreadPoolExecutor(args.workers) as pool:
        result = pd.DataFrame(pool.map(check, jobs))
    result.to_csv(args.out, index=False)
    print(result["verdict"].value_counts().to_string())


if __name__ == "__main__":
    main()
