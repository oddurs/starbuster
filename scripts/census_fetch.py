"""Fetch the census inputs: orbits, masses and eclipses from ESA's bulk archive, photometry from the Gaia TAP service."""

from __future__ import annotations

import argparse
import io
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
import requests

from scripts.scout_epochs import _ROOT, _chunk
from starnoodle.sources.gaia_tap import tap_query

_ORBITS = f"{_ROOT}/Non-single_stars/NssTwoBodyOrbit"
_MASSES = f"{_ROOT}/Non-single_stars/NssMasses"
_ECLIPSES = f"{_ROOT}/Variability/VariEclipsingBinary"
_ASTRO = ("AstroSpectroSB1", "Orbital", "OrbitalAlternative")
_SPECTRO = ("AstroSpectroSB1", "SB1")
_MEASURED = ["period", "eccentricity", "t_periastron", "parallax", "semi_major_axis", "inclination", "arg_periastron"]
_TI = [f"{k}_thiele_innes" for k in "abfg"]
_VELOCITY = ["semi_amplitude_primary", "center_of_mass_velocity"]
_COLUMNS = [
    "source_id",
    "solution_type",
    "ra",
    "dec",
    "significance",
    "gof",
    "flags",
    "tuwe",
    "rv_n_good_obs_primary",
    "conf_spectro_period",
    *[c + s for c in [*_MEASURED, *_TI, *_VELOCITY] for s in ("", "_error")],
]


def pair_orbits(table: pd.DataFrame) -> pd.DataFrame:
    """One row per star: its photocentre orbit, with the velocity orbit in ``v_`` columns. Periods must agree to 5%."""
    velocity = ["period", "period_error", "eccentricity", "eccentricity_error", "arg_periastron"]
    velocity += [
        "semi_amplitude_primary",
        "semi_amplitude_primary_error",
        "rv_n_good_obs_primary",
        "conf_spectro_period",
    ]
    astro = table[table["solution_type"].isin(_ASTRO)]
    spectro = table[table["solution_type"].isin(_SPECTRO)][["source_id", "solution_type", *velocity]]
    pairs = astro.merge(spectro.add_prefix("v_"), left_on="source_id", right_on="v_source_id")
    pairs = pairs[(pairs["period"] / pairs["v_period"] - 1.0).abs() < 0.05]
    # A combined solution measures both channels together, so it comes before a match of two separate solutions.
    combined = (pairs["solution_type"] == "AstroSpectroSB1").astype(int) + (
        pairs["v_solution_type"] == "AstroSpectroSB1"
    )
    order = pairs.assign(_rank=-combined).sort_values(
        ["source_id", "_rank", "significance"], ascending=[True, True, False]
    )
    return order.drop_duplicates("source_id").drop(columns=["_rank", "v_source_id"])


def read(job: tuple[str, int], pair: bool = True) -> pd.DataFrame:
    """Orbits of one archive file: one row per star with both kinds of orbit, or all rows if ``pair`` is false.

    All rows also have the correlations between the errors of each orbit.
    """
    import pyarrow.parquet as pq

    url, size = job
    columns = _COLUMNS if pair else [*_COLUMNS, "correlations"]
    with requests.Session() as session:
        for attempt in range(4):
            try:
                start = max(0, size - 400_000)
                footer = _chunk(session, url, size, start, size)
                length = int.from_bytes(footer[-8:-4], "little") + 8
                if footer[-4:] != b"PAR1" or length > len(footer):
                    raise ValueError(f"Invalid Parquet footer for {url}")
                meta = pq.read_metadata(io.BytesIO(footer))
                blocks: list[tuple[int, int]] = []
                for i in range(meta.num_row_groups):
                    for j in range(meta.num_columns):
                        col = meta.row_group(i).column(j)
                        if col.path_in_schema.split(".")[0] in columns:
                            first = col.dictionary_page_offset if col.has_dictionary_page else col.data_page_offset
                            stop = first + col.total_compressed_size
                            if blocks and first - blocks[-1][1] < 500_000:
                                first = blocks.pop()[0]
                            blocks.append((first, stop))
                with io.BytesIO() as buffer:
                    for first, stop in blocks:
                        buffer.seek(first)
                        buffer.write(_chunk(session, url, size, first, stop))
                    table = pq.ParquetFile(buffer, metadata=meta).read(columns=columns).to_pandas()
                    return pair_orbits(table) if pair else table
            except (requests.RequestException, ValueError):
                if attempt == 3:
                    raise
    raise AssertionError("unreachable")


def read_whole(job: tuple[str, int], columns: list[str]) -> pd.DataFrame:
    import pyarrow.parquet as pq

    url, size = job
    with requests.Session() as session:
        for attempt in range(4):
            try:
                data = _chunk(session, url, size, 0, size)
                return pq.read_table(io.BytesIO(data)).select(columns).to_pandas()
            except (requests.RequestException, ValueError):
                if attempt == 3:
                    raise
    raise AssertionError("unreachable")


def read_masses(job: tuple[str, int]) -> pd.DataFrame:
    columns = ["source_id", "combination_method", "m1", "m1_lower", "m1_upper", "m1_ref", "m2", "fluxratio", "flag"]
    frame = read_whole(job, columns)
    # Solutions without velocities cannot enter the census.
    return frame[frame["combination_method"].astype(str).str.contains("Spectro|SB1", case=False)]


def read_eclipses(job: tuple[str, int]) -> pd.DataFrame:
    return read_whole(job, ["source_id", "frequency", "derived_primary_ecl_depth", "global_ranking"])


def photometry(source_ids: list[str], batch: int = 500, workers: int = 3, absent: float = 0.0) -> pd.DataFrame:
    """Magnitudes and stellar parameters. Fails if more than the fraction ``absent`` of the stars has no row."""

    def fetch(ids: list[str]) -> pd.DataFrame:
        query = (
            "SELECT s.source_id, s.ra, s.dec, s.phot_g_mean_mag, s.bp_rp, s.ipd_frac_multi_peak, a.ag_gspphot, a.logg_gspphot, "
            "a.teff_gspphot, a.radius_gspphot, a.mass_flame FROM gaiadr4.gaia_source AS s "
            "LEFT JOIN gaiadr4.ap_xp AS a ON a.source_id = s.source_id "
            f"WHERE s.source_id IN ({','.join(ids)})"
        )
        for attempt in range(4):
            try:
                return tap_query(query, timeout=60, retries=1)
            except (requests.RequestException, RuntimeError):
                if attempt == 3:
                    raise
                time.sleep(4)
        raise AssertionError("unreachable")

    ids = sorted({str(int(x)) for x in source_ids}, key=int)
    with ThreadPoolExecutor(workers) as pool:
        table = pd.concat(pool.map(fetch, [ids[i : i + batch] for i in range(0, len(ids), batch)]), ignore_index=True)
    missing = set(ids) - set(table["source_id"].astype(str))
    if len(missing) > absent * len(ids):
        raise ValueError(f"Gaia returned no photometry for {len(missing)} stars")
    return table


def archive_jobs(base: str) -> list[tuple[str, int]]:
    listing = requests.get(f"{base}/_data_file_sizes.txt", timeout=30)
    listing.raise_for_status()
    return [(base + key[1:], int(size)) for key, size in map(str.split, listing.text.splitlines())]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("table", choices=("orbits", "masses", "eclipses", "photometry"))
    ap.add_argument(
        "--stars", type=Path, help="CSV with a source_id column. Keep only these stars; photometry needs it"
    )
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--workers", type=int, default=12)
    ap.add_argument("--limit", type=int, help="bulk tables: read only this many archive files")
    args = ap.parse_args()
    stars = None if args.stars is None else pd.read_csv(args.stars, dtype={"source_id": str})["source_id"].tolist()
    if args.table == "photometry":
        if stars is None:
            ap.error("photometry needs --stars")
        table = photometry(stars)
    else:
        base, reader = {
            "orbits": (_ORBITS, read),
            "masses": (_MASSES, read_masses),
            "eclipses": (_ECLIPSES, read_eclipses),
        }[args.table]
        with ThreadPoolExecutor(args.workers) as pool:
            table = pd.concat(pool.map(reader, archive_jobs(base)[: args.limit]), ignore_index=True)
        if stars is not None:
            table = table[table["source_id"].astype(str).isin(stars)]
        if args.table == "orbits" and not table["source_id"].is_unique:
            raise ValueError("A star occurs in two archive files")
    table.to_csv(args.out, index=False)
    print(f"{len(table)} rows, {table['source_id'].nunique()} stars")


if __name__ == "__main__":
    main()
