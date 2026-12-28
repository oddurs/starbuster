"""Fetch TESS full-frame light curves for a list of Gaia stars and keep a compact copy of each."""

from __future__ import annotations

import argparse
import io
import json
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import requests

_MAST = "https://mast.stsci.edu"
_FILE = f"{_MAST}/api/v0.1/Download/file/?uri=mast:HLSP"
_BIN_SECONDS = 1800.0


def light_curve_urls(tic: int, sector: int) -> list[str]:
    """Addresses of the QLP and TESS-SPOC products, in order of preference."""
    t = f"{tic:016d}"
    folder = f"{t[0:4]}/{t[4:8]}/{t[8:12]}/{t[12:16]}"
    s = f"s{sector:04d}"
    return [
        f"{_FILE}/qlp/{s}/{folder}/hlsp_qlp_tess_ffi_{s}-{t}_tess_v01_llc.fits",
        f"{_FILE}/tess-spoc/{s}/target/{folder}/hlsp_tess-spoc_tess_phot_{t}-{s}_tess_v1_lc.fits",
    ]


def bin_curve(
    time_days: np.ndarray, flux: np.ndarray, width: float = _BIN_SECONDS / 86400.0
) -> tuple[np.ndarray, np.ndarray]:
    """Average samples into bins of at least ``width`` days. Slower cadences pass through unchanged."""
    if len(time_days) < 2 or np.median(np.diff(time_days)) >= width * 0.99:
        return time_days, flux
    index = np.floor((time_days - time_days[0]) / width).astype(int)
    _, inverse, count = np.unique(index, return_inverse=True, return_counts=True)
    return np.bincount(inverse, time_days) / count, np.bincount(inverse, flux) / count


def read_light_curve(content: bytes, bin_seconds: float = _BIN_SECONDS) -> tuple[np.ndarray, np.ndarray]:
    """Barycentric times (BJD) and relative simple-aperture flux of the good cadences."""
    from astropy.io import fits

    with fits.open(io.BytesIO(content)) as hdus:
        table = hdus[1].data
        zero = float(hdus[1].header.get("BJDREFI", 2457000)) + float(hdus[1].header.get("BJDREFF", 0.0))
        times = np.asarray(table["TIME"], dtype=float)
        flux = np.asarray(table["SAP_FLUX"], dtype=float)
        good = (np.asarray(table["QUALITY"]) == 0) & np.isfinite(times) & np.isfinite(flux) & (flux > 0)
    times, flux = bin_curve(times[good], flux[good], bin_seconds / 86400.0)
    return times + zero, flux / np.median(flux) if len(flux) else flux


def get_file(session: requests.Session, url: str, **kwargs: Any) -> requests.Response | None:
    """Return the response, or None when the file does not exist."""
    for attempt in range(4):
        try:
            response = session.get(url, timeout=45, **kwargs)
            if response.status_code == 404:
                return None
            response.raise_for_status()
            return response
        except requests.RequestException:
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))
    raise AssertionError("unreachable")


def rows_of(get: Callable[[], requests.Response | None], key: str, wait: float = 3.0) -> list[dict[str, Any]]:
    """Rows of an archive reply. When the archive is busy, it sends status 200 and a message without rows."""
    message = ""
    for attempt in range(3):
        if attempt:
            time.sleep(wait * attempt)
        response = get()
        if response is None:
            return []
        reply = response.json()
        if key in reply:
            return list(reply[key])
        message = f"{reply.get('status')}: {reply.get('msg')}"
    raise requests.RequestException(f"The TESS archive sent no {key}. {message:.200}")


def find_tic(session: requests.Session, ra: float, dec: float, g_mag: float) -> dict[str, Any] | None:
    """The TIC star within 10 arcsec whose brightness fits. Returns its ID, magnitude and contamination ratio."""
    request = {"service": "Mast.Catalogs.Tic.Cone", "params": {"ra": ra, "dec": dec, "radius": 10 / 3600}}
    params = {"request": json.dumps({**request, "format": "json"})}
    rows = rows_of(lambda: get_file(session, f"{_MAST}/api/v0/invoke", params=params), "data")
    # TESS sees red light: a star is up to 1.5 mag brighter there than in Gaia G.
    rows = [r for r in rows if r["Tmag"] is not None and -1.8 < r["Tmag"] - g_mag < 0.5]
    if not rows:
        return None
    best = min(rows, key=lambda r: r["dstArcSec"])
    return {"tic": int(best["ID"]), "tmag": best["Tmag"], "contamination": best["contratio"]}


def fetch_star(star: dict[str, Any], out: Path, max_sectors: int, bin_seconds: float) -> dict[str, Any]:
    record: dict[str, Any] = {"source_id": star["source_id"]}
    target = out / f"{star['source_id']}.npz"
    with requests.Session() as session:
        match = find_tic(session, star["ra"], star["dec"], star["phot_g_mean_mag"])
        if match is None:
            return {**record, "sectors": 0}
        place = {"ra": star["ra"], "dec": star["dec"]}
        listing = rows_of(lambda: get_file(session, f"{_MAST}/tesscut/api/v0.1/sector", params=place), "results")
        sectors = sorted({int(r["sector"]) for r in listing})
        if len(sectors) > max_sectors:
            # Spread the choice over the whole mission: the outer orbit needs a long baseline.
            sectors = [sectors[i] for i in np.unique(np.linspace(0, len(sectors) - 1, max_sectors).round().astype(int))]
        curves: dict[str, np.ndarray] = {}
        for sector in sectors:
            for url in light_curve_urls(match["tic"], sector):
                response = get_file(session, url)
                if response is None:
                    continue
                times, flux = read_light_curve(response.content, bin_seconds)
                if len(times) > 200:
                    # Offsets from the sector start keep sub-second precision in four bytes.
                    curves[f"z{sector}"] = times[:1]
                    curves[f"t{sector}"] = (times - times[0]).astype(np.float32)
                    curves[f"f{sector}"] = flux.astype(np.float32)
                    break
    if curves:
        np.savez_compressed(target, **curves)  # type: ignore[arg-type]
    return {**record, **match, "sectors": len(curves) // 3}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stars", type=Path, required=True, help="CSV with source_id, ra, dec, phot_g_mean_mag")
    parser.add_argument("--out", type=Path, required=True, help="Folder for one .npz file per star")
    parser.add_argument("--max-sectors", type=int, default=16)
    parser.add_argument("--bin-seconds", type=float, default=_BIN_SECONDS, help="Use 1 to keep the original cadence")
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--limit", type=int)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    index_path = args.out / "index.csv"
    done = pd.read_csv(index_path, dtype={"source_id": str}) if index_path.exists() else pd.DataFrame()
    stars = pd.read_csv(args.stars, dtype={"source_id": str})
    if len(done):
        stars = stars[~stars["source_id"].isin(done["source_id"])]
    jobs = stars.head(args.limit).to_dict("records")
    rows, failed = done.to_dict("records"), 0

    def attempt(star: dict[str, Any]) -> dict[str, Any] | None:
        try:
            return fetch_star(star, args.out, args.max_sectors, args.bin_seconds)
        except (requests.RequestException, OSError, ValueError) as error:
            print(f"{star['source_id']}: {error!r}", flush=True)
            return None

    with ThreadPoolExecutor(args.workers) as pool:
        for n, row in enumerate(pool.map(attempt, jobs), 1):
            if row is None:
                failed += 1
            else:
                rows.append(row)
            if n % 50 == 0 or n == len(jobs):
                pd.DataFrame(rows).to_csv(index_path, index=False)
                print(f"{n}/{len(jobs)} stars, {failed} failed", flush=True)
    if failed:
        raise SystemExit(f"{failed} stars failed. Run the command again to retry them.")


if __name__ == "__main__":
    main()
