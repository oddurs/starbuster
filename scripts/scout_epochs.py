"""Read bright-star Gaia DR4 epoch pairs from ESA's Parquet archive when DataLink is down."""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

import requests

from starnoodle.integrity import atomic_write
from starnoodle.sources.datalink import validate_epoch_file
from starnoodle.sources.provenance import exact_source_id

_ROOT = "https://cdn.gea.esac.esa.int/Gaia/gdr4"
_PRODUCTS = {
    "epoch_astrometry": "Golden_sample/EpochAstrometryGoldenSample",
    "epoch_rv": "Spectroscopy/RvsEpochParametersSingle",
}
_COLUMNS = {
    "epoch_astrometry": [
        "solution_id",
        "source_id",
        "transit_id",
        "ra0",
        "dec0",
        "agis_source_excess_noise",
        "obs_time_tcb",
        "obs_time_bary_corr",
        "scan_pos_angle",
        "zeta",
        "parallax_factor_al",
        "parallax_factor_ac",
        "centroid_pos_al",
        "centroid_pos_error_al",
        "used_by_agis_al",
        "transit_proc_flags",
        "ccd_proc_flags",
        "multipeak",
        "blended",
        "ipd_error_al",
        "g_mag",
    ],
    "epoch_rv": [
        "solution_id",
        "source_id",
        "transit_id",
        "rv_validity_flag",
        "rv_invalid_reason",
        "radial_velocity",
        "radial_velocity_error",
        "radial_velocity_status",
        "rad_vel_bary_corr",
        "obs_time_bary_corr",
        "obs_time_rv",
        "raw_radial_velocity_error",
        "radial_velocity_mc_error",
        "rv_outlier_probability",
        "outlier_status",
        "grvs_mag",
        "grvs_mag_error",
        "expected_sig_to_noise",
        "rv_systematic_corr",
    ],
}
Index = dict[str, list[tuple[str, int]]]


def _index(product: str) -> Index:
    base = f"{_ROOT}/{_PRODUCTS[product]}"
    listing = requests.get(f"{base}/_data_file_sizes.txt", timeout=30)
    listing.raise_for_status()
    files: Index = defaultdict(list)
    for line in listing.text.splitlines():
        key, size = line.split()
        if not key.startswith("./data/region=") or not key.endswith(".parquet"):
            raise ValueError(f"Unexpected Gaia archive entry {key}")
        region = key.split("/")[2].removeprefix("region=")
        files[region].append((base + key[1:], int(size)))
    return files


def _region(sid: int, files: Index) -> str:
    # The region name encodes a HEALPix face followed by nested quadrant digits.
    cell = f"{sid >> 59:X}" + "".join(str((sid >> shift) & 3) for shift in range(57, 33, -2))
    matches = [key for key in files if cell.startswith(key)]
    if len(matches) != 1:
        raise ValueError(f"Expected one archive region for {sid}, got {matches}")
    return matches[0]


def _chunk(session: requests.Session, url: str, size: int, start: int, stop: int) -> bytes:
    span = f"{start}-{stop - 1}"
    with session.get(url, headers={"Range": f"bytes={span}"}, timeout=60, stream=True) as response:
        response.raise_for_status()
        if response.status_code != 206 or response.headers.get("Content-Range") != f"bytes {span}/{size}":
            raise ValueError(f"Unexpected byte range for {url}")
        data = response.content
        if len(data) != stop - start:
            raise ValueError(f"Truncated range for {url}")
        return data


def _rows(session: requests.Session, url: str, size: int, sid: int, columns: list[str]) -> list[dict[str, Any]]:
    import pyarrow.parquet as pq

    footer = _chunk(session, url, size, max(0, size - 65536), size)
    length = int.from_bytes(footer[-8:-4], "little") + 8
    if footer[-4:] != b"PAR1" or not 8 < length <= size:
        raise ValueError(f"Invalid Parquet footer for {url}")
    if length > len(footer):
        footer = _chunk(session, url, size, size - length, size)
    meta = pq.read_metadata(io.BytesIO(footer))
    source_col = meta.schema.names.index("source_id")
    rows = []
    for i in range(meta.num_row_groups):
        group = meta.row_group(i)
        stats = group.column(source_col).statistics
        if stats is None or not stats.has_min_max:
            raise ValueError(f"Missing source range for {url}")
        if not stats.min <= sid <= stats.max:
            continue

        # Coalesce adjacent column chunks. Keep original file offsets for the Parquet reader.
        blocks: list[tuple[int, int]] = []
        for j in range(group.num_columns):
            col = group.column(j)
            if col.path_in_schema.split(".")[0] in columns:
                start = col.dictionary_page_offset if col.has_dictionary_page else col.data_page_offset
                stop = start + col.total_compressed_size
                if blocks and start - blocks[-1][1] < 500_000:
                    start = blocks.pop()[0]
                blocks.append((start, stop))
        with io.BytesIO() as buffer:
            for start, stop in blocks:
                buffer.seek(start)
                buffer.write(_chunk(session, url, size, start, stop))
            table = pq.ParquetFile(buffer, metadata=meta).read_row_group(i, columns=columns)
            indices = [j for j, value in enumerate(table["source_id"].to_pylist()) if value == sid]
            rows.extend(table.take(indices).to_pylist())
    return rows


def _cell(value: Any) -> Any:
    if isinstance(value, float) and math.isnan(value):
        return "NaN"
    if isinstance(value, list):
        return "(" + ", ".join("NaN" if v is None else str(_cell(v)) for v in value) + ")"
    return str(value).lower() if isinstance(value, bool) else value


def _download(dest: Path, sid: int, product: str, files: Index) -> None:
    target = dest / f"{sid}.{product}.csv"
    receipt = target.with_suffix(".origin.json")
    rv = product == "epoch_rv"
    if target.exists():
        validate_epoch_file(target, sid, rv=rv)
        saved = json.loads(receipt.read_bytes())
        if saved["sha256"] != hashlib.sha256(target.read_bytes()).hexdigest():
            raise ValueError(f"Changed epoch file {target}")
        return
    columns = _COLUMNS[product]
    rows = []
    parts = []
    with requests.Session() as session:
        for url, size in files[_region(sid, files)]:
            # A transit series can span two files or row groups.
            matches = _rows(session, url, size, sid, columns)
            if matches:
                parts.append({"url": url, "rows": len(matches)})
                rows.extend(matches)
    if not rows or len({row["transit_id"] for row in rows}) != len(rows):
        raise ValueError(f"Missing or duplicate transits for {sid} in {product}")
    with TemporaryDirectory(dir=dest) as staging:
        candidate = Path(staging) / target.name
        with candidate.open("w", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(columns)
            writer.writerows([_cell(row[k]) for k in columns] for row in rows)
        validate_epoch_file(candidate, sid, rv=rv)
        digest = hashlib.sha256(candidate.read_bytes()).hexdigest()
        origin = {"source_id": str(sid), "sha256": digest, "rows": len(rows), "parts": parts}
        atomic_write(receipt, json.dumps(origin) + "\n")
        candidate.replace(target)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="Scout directory with manifest.csv")
    args = parser.parse_args()
    with (args.directory / "manifest.csv").open(newline="") as source:
        ids = [exact_source_id(row["source_id"]) for row in csv.DictReader(source)]
    if not ids or len(ids) != len(set(ids)):
        parser.error("Expected a nonempty manifest with unique source IDs")
    with ThreadPoolExecutor(max_workers=4) as pool:
        for product in _PRODUCTS:
            files = _index(product)
            jobs = [pool.submit(_download, args.directory, sid, product, files) for sid in ids]
            for job in jobs:
                job.result()
            print(f"{product}: {len(ids)} files validated")


if __name__ == "__main__":
    main()
