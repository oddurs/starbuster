"""Gaia DR4 epoch astrometry & RV CSV loading and ESA DataLink downloads."""

from __future__ import annotations

import hashlib
import io
import json
import re
import time
import zipfile
from collections.abc import Callable, Sequence
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, overload
from urllib.parse import urlencode, urlsplit
from urllib.request import Request

import numpy as np
import pandas as pd

from starnoodle.sources.http import GaiaServiceError, http_fetch
from starnoodle.sources.provenance import exact_source_id, utc_now_iso

DEFAULT_RAW_DIR = Path(__file__).resolve().parent.parent.parent / "data" / "raw"
DATALINK_URL = "https://gea.esac.esa.int/data-server/data"
DATALINK_MIRRORS: tuple[str, ...] = (DATALINK_URL,)
NS_PER_YEAR = 1e9 * 86400.0 * 365.25
REF_EPOCH_YEARS_AFTER_J2010 = 7.5


@overload
def _parse_tuple(cell: object) -> list[float]: ...


@overload
def _parse_tuple[T](cell: object, cast: Callable[[str], T]) -> list[T]: ...


def _parse_tuple(cell: object, cast: Callable[[str], Any] = float) -> list[Any]:
    """Parse a Gaia DR4 parenthesized array cell like '(1.0, 2.0, NaN)'."""
    text = str(cell).strip()
    if (text.startswith("(") and text.endswith(")")) or (text.startswith("[") and text.endswith("]")):
        text = text[1:-1]
    if not text.strip():
        return []
    return [cast(v.strip()) for v in text.split(",")]


def _parse_bool(value: object) -> bool:
    if isinstance(value, (bool, np.bool_)):
        return bool(value)
    text = str(value).strip().lower()
    if text not in {"true", "1", "t", "false", "0", "f"}:
        raise ValueError("Invalid Gaia boolean flag")
    return text in {"true", "1", "t"}


def _parse_optional_bool(value: object) -> bool:
    if pd.isna(value):
        return False
    return _parse_bool(value)


def _parse_int_flag(value: object) -> int:
    if pd.isna(value):
        return 0
    if isinstance(value, (bool, np.bool_)):
        return int(value)
    if isinstance(value, (int, np.integer)):
        return int(value)
    if isinstance(value, (float, np.floating)):
        if not np.isfinite(value):
            return 0
        return int(value)
    text = str(value).strip()
    if not text or text.lower() in {"nan", "null", "none"}:
        return 0
    return int(float(text)) if "." in text else int(text)


def _resolve_csv_path(
    path_or_source_id: str | int | Path,
    raw_dir: Path | str = DEFAULT_RAW_DIR,
    *,
    suffix: str = ".epoch_astrometry.csv",
) -> Path:
    if isinstance(path_or_source_id, Path):
        return path_or_source_id
    text = str(path_or_source_id).strip()
    candidate = Path(text)
    if candidate.exists() or text.endswith(".csv") or "/" in text:
        return candidate
    return Path(raw_dir) / f"{text}{suffix}"


def list_local_sources(raw_dir: Path | str = DEFAULT_RAW_DIR) -> list[int]:
    """Return sorted Gaia source IDs with local epoch astrometry CSVs in raw_dir."""
    directory = Path(raw_dir)
    if not directory.is_dir():
        return []
    source_ids: list[int] = []
    for path in directory.glob("*.epoch_astrometry.csv"):
        stem = path.name.removesuffix(".epoch_astrometry.csv")
        if stem.isdigit():
            source_ids.append(int(stem))
    return sorted(source_ids)


def _epoch_frame(path: Path, requested: str | int | Path, *, rv: bool) -> pd.DataFrame:
    raw = path.read_bytes()
    frame = pd.read_csv(io.BytesIO(raw), comment="#", dtype={"source_id": str, "transit_id": str})
    receipt = path.with_suffix(".csv.json")
    if receipt.exists():
        meta = json.loads(receipt.read_bytes())
        if (
            not isinstance(meta, dict)
            or meta.get("sha256") != hashlib.sha256(raw).hexdigest()
            or meta.get("product") != ("EPOCH_PARAMETERS_RVS_SINGLE" if rv else "EPOCH_ASTROMETRY")
            or meta.get("release") != "Gaia DR4"
        ):
            raise ValueError("Inconsistent Gaia cache receipt")
        _check_source(frame, exact_source_id(meta.get("source_id")))
    if str(requested).isdigit():
        _check_source(frame, exact_source_id(requested))
    if not frame.empty:
        ids = frame["transit_id"]
        if not ids.str.fullmatch("[0-9]+", na=False).all():
            raise ValueError("Invalid Gaia transit ID")
        integers = ids.map(int)
        if (integers > 2**63 - 1).any():
            raise ValueError("Gaia transit ID exceeds signed 64-bit range")
        frame["transit_id"] = integers.astype("int64")
    return frame


def _check_source(frame: pd.DataFrame, sid: int) -> None:
    if frame.empty or "source_id" not in frame or not frame["source_id"].eq(str(sid)).fillna(False).all():
        raise ValueError(f"Missing or mismatched epoch source ID for {sid}")


def load_epoch_astrometry(
    path_or_source_id: str | int | Path,
    raw_dir: Path | str = DEFAULT_RAW_DIR,
    *,
    only_agis_used: bool = True,
    include_flags: bool = False,
) -> pd.DataFrame:
    """Load a local Gaia DR4 epoch astrometry CSV into one row per valid AL CCD measurement.

    Returns a DataFrame sorted by ``t`` (barycentric Julian years since J2017.5) with columns:
    ``t``, ``theta`` (rad), ``f_al``, ``w`` (mas), ``err`` (mas), ``transit_id``.
    When ``include_flags=True``, also includes ``used_by_agis_al``, ``ipd_error_al``,
    ``transit_proc_flags``, ``ccd_proc_flags``, ``blended``, and ``multipeak``.
    """
    path = _resolve_csv_path(path_or_source_id, raw_dir=raw_dir)
    if not path.is_file():
        raise FileNotFoundError(f"Epoch astrometry CSV not found: {path}")

    transits = _epoch_frame(path, path_or_source_id, rv=False)
    base_cols = ["t", "theta", "f_al", "w", "err", "transit_id"]
    flag_cols = [
        "used_by_agis_al",
        "ipd_error_al",
        "transit_proc_flags",
        "ccd_proc_flags",
        "blended",
        "multipeak",
    ]
    out_cols = base_cols + flag_cols if include_flags else base_cols
    if transits.empty:
        return pd.DataFrame(columns=out_cols)

    first_time = transits["obs_time_tcb"].iloc[0]
    is_tuple_format = isinstance(first_time, str) and (
        first_time.strip().startswith("(") or first_time.strip().startswith("[")
    )

    rows: list[tuple] = []
    if is_tuple_format:
        has_ipd = "ipd_error_al" in transits.columns
        has_ccd_flags = "ccd_proc_flags" in transits.columns
        for tr in transits.itertuples(index=False):
            used_vals = _parse_tuple(tr.used_by_agis_al, _parse_bool)
            t_vals = _parse_tuple(tr.obs_time_tcb, float)
            theta_vals = _parse_tuple(tr.scan_pos_angle, float)
            w_vals = _parse_tuple(tr.centroid_pos_al, float)
            err_vals = _parse_tuple(tr.centroid_pos_error_al, float)
            if include_flags:
                raw_ipd = getattr(tr, "ipd_error_al", np.nan) if has_ipd else np.nan
                ipd_vals = [np.nan] * len(t_vals) if pd.isna(raw_ipd) else _parse_tuple(raw_ipd, float)
                raw_ccd = getattr(tr, "ccd_proc_flags", np.nan) if has_ccd_flags else np.nan
                ccd_vals = [0] * len(t_vals) if pd.isna(raw_ccd) else _parse_tuple(raw_ccd, _parse_int_flag)
                t_proc = _parse_int_flag(getattr(tr, "transit_proc_flags", 0))
                blended = _parse_optional_bool(getattr(tr, "blended", False))
                multipeak = _parse_optional_bool(getattr(tr, "multipeak", False))
                iterable = zip(used_vals, t_vals, theta_vals, w_vals, err_vals, ipd_vals, ccd_vals, strict=True)
                for used, t_ns, theta_deg, w, err, ipd_err, ccd_flag in iterable:
                    if (not only_agis_used or used) and np.isfinite(w) and np.isfinite(err) and err > 0:
                        t = (t_ns + tr.obs_time_bary_corr) / NS_PER_YEAR - REF_EPOCH_YEARS_AFTER_J2010
                        rows.append(
                            (
                                t,
                                np.radians(theta_deg),
                                float(tr.parallax_factor_al),
                                w,
                                err,
                                int(tr.transit_id),
                                used,
                                ipd_err,
                                t_proc,
                                ccd_flag,
                                blended,
                                multipeak,
                            )
                        )
            else:
                for used, t_ns, theta_deg, w, err in zip(used_vals, t_vals, theta_vals, w_vals, err_vals, strict=True):
                    if (not only_agis_used or used) and np.isfinite(w) and np.isfinite(err) and err > 0:
                        t = (t_ns + tr.obs_time_bary_corr) / NS_PER_YEAR - REF_EPOCH_YEARS_AFTER_J2010
                        rows.append(
                            (
                                t,
                                np.radians(theta_deg),
                                float(tr.parallax_factor_al),
                                w,
                                err,
                                int(tr.transit_id),
                            )
                        )
    else:
        used_series = transits["used_by_agis_al"].map(_parse_bool)
        w_vals = pd.to_numeric(transits["centroid_pos_al"], errors="coerce")
        err_vals = pd.to_numeric(transits["centroid_pos_error_al"], errors="coerce")
        t_vals = pd.to_numeric(transits["obs_time_tcb"], errors="coerce")
        bary_vals = pd.to_numeric(transits["obs_time_bary_corr"], errors="coerce")
        theta_vals = np.radians(pd.to_numeric(transits["scan_pos_angle"], errors="coerce"))
        mask = np.isfinite(w_vals) & np.isfinite(err_vals) & (err_vals > 0)
        if only_agis_used:
            mask &= used_series
        df_flat = pd.DataFrame(
            {
                "t": (t_vals[mask] + bary_vals[mask]) / NS_PER_YEAR - REF_EPOCH_YEARS_AFTER_J2010,
                "theta": theta_vals[mask],
                "f_al": pd.to_numeric(transits.loc[mask, "parallax_factor_al"], errors="coerce"),
                "w": w_vals[mask],
                "err": err_vals[mask],
                "transit_id": transits.loc[mask, "transit_id"].astype(np.int64),
            }
        )
        if include_flags:
            df_flat["used_by_agis_al"] = used_series[mask].values
            df_flat["ipd_error_al"] = (
                pd.to_numeric(transits.loc[mask, "ipd_error_al"], errors="coerce").values
                if "ipd_error_al" in transits.columns
                else np.nan
            )
            df_flat["transit_proc_flags"] = (
                transits.loc[mask, "transit_proc_flags"].map(_parse_int_flag).to_numpy(dtype=np.int64)
                if "transit_proc_flags" in transits.columns
                else 0
            )
            df_flat["ccd_proc_flags"] = (
                transits.loc[mask, "ccd_proc_flags"].map(_parse_int_flag).to_numpy(dtype=np.int64)
                if "ccd_proc_flags" in transits.columns
                else 0
            )
            df_flat["blended"] = (
                transits.loc[mask, "blended"].map(_parse_optional_bool).values
                if "blended" in transits.columns
                else False
            )
            df_flat["multipeak"] = (
                transits.loc[mask, "multipeak"].map(_parse_optional_bool).values
                if "multipeak" in transits.columns
                else False
            )
        return _finite_geometry(df_flat.sort_values("t", ignore_index=True))

    return _finite_geometry(pd.DataFrame(rows, columns=out_cols).sort_values("t", ignore_index=True))


def _finite_geometry(frame: pd.DataFrame) -> pd.DataFrame:
    if not frame.empty and not np.isfinite(frame[["t", "theta", "f_al"]].to_numpy(dtype=float)).all():
        raise ValueError("Non-finite time, scan angle or parallax factor on a retained CCD")
    return frame


def load_epoch_rv(
    path_or_source_id: str | int | Path,
    raw_dir: Path | str = DEFAULT_RAW_DIR,
    *,
    only_valid: bool = True,
) -> pd.DataFrame:
    """Load a local Gaia DR4 epoch RV CSV (EPOCH_PARAMETERS_RVS_SINGLE) into one row per transit.

    Returns a DataFrame sorted by ``t`` (barycentric Julian years since J2017.5, matching
    ``load_epoch_astrometry``) with columns: ``t``, ``rv`` (km/s), ``rv_err`` (km/s), ``transit_id``.
    """
    path = _resolve_csv_path(path_or_source_id, raw_dir=raw_dir, suffix=".epoch_rv.csv")
    if not path.is_file():
        raise FileNotFoundError(f"Epoch RV CSV not found: {path}")

    df = _epoch_frame(path, path_or_source_id, rv=True)
    out_cols = ["t", "rv", "rv_err", "transit_id"]
    if df.empty:
        return pd.DataFrame(columns=out_cols)

    t_days = pd.to_numeric(df["obs_time_rv"], errors="coerce")
    rv = pd.to_numeric(df["radial_velocity"], errors="coerce")
    rv_err = pd.to_numeric(df["radial_velocity_error"], errors="coerce")
    mask = np.isfinite(t_days) & np.isfinite(rv) & np.isfinite(rv_err) & (rv_err > 0)
    if only_valid and "rv_validity_flag" in df.columns:
        mask &= df["rv_validity_flag"].map(_parse_bool)

    return pd.DataFrame(
        {
            "t": t_days[mask] / 365.25 - REF_EPOCH_YEARS_AFTER_J2010,
            "rv": rv[mask],
            "rv_err": rv_err[mask],
            "transit_id": df.loc[mask, "transit_id"].astype(np.int64),
        }
    ).sort_values("t", ignore_index=True)


def validate_epoch_file(path: Path, sid: int, *, rv: bool) -> None:
    """Check identity before pairing measurements, including rows rejected by quality cuts."""
    frame = _epoch_frame(path, path, rv=rv)
    _check_source(frame, sid)
    if rv:
        if "rv_validity_flag" not in frame or frame["transit_id"].duplicated().any():
            raise ValueError("Expected a validity flag and one RV row per transit")
        load_epoch_rv(path)
    else:
        load_epoch_astrometry(path, include_flags=True)


def _validate_product(path: Path, sid: int, suffix: str) -> None:
    try:
        validate_epoch_file(path, sid, rv=suffix == ".epoch_rv.csv")
    except (KeyError, ValueError, TypeError, AttributeError, OverflowError, OSError) as exc:
        raise GaiaServiceError(f"Invalid {suffix} product for Gaia source {sid}", transient=False) from exc


def _fetch_datalink_csv_batch(
    source_ids: Sequence[int | str],
    *,
    retrieval_type: str,
    suffix: str,
    dest_dir: Path | str = DEFAULT_RAW_DIR,
    overwrite: bool = False,
    timeout: float = 180.0,
    data_structure: str = "DATAMODEL_STANDARD",
    retries: int = 2,
    datalink_url: str = DATALINK_URL,
    datalink_urls: Sequence[str] | None = None,
    chunk_size: int = 1,
    pause: float = 0.0,
    ignore_errors: bool = False,
) -> dict[int, Path]:
    """Download Gaia DR4 DataLink CSV products for one or more source IDs."""
    out_dir = Path(dest_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    step = max(1, int(chunk_size))

    if datalink_urls is not None:
        urls = tuple(datalink_urls)
    elif datalink_url != DATALINK_URL:
        urls = (datalink_url,)
    else:
        urls = DATALINK_MIRRORS
    if not urls:
        raise ValueError("datalink_urls must contain at least one URL")

    normalized = [exact_source_id(sid) for sid in source_ids]
    result: dict[int, Path] = {}
    to_fetch: list[int] = []
    for sid in normalized:
        target_path = out_dir / f"{sid}{suffix}"
        if target_path.is_file() and not overwrite:
            try:
                _validate_product(target_path, sid, suffix)
            except GaiaServiceError:
                if not ignore_errors:
                    raise
                continue
            result[sid] = target_path
        elif sid not in to_fetch:
            to_fetch.append(sid)

    if not to_fetch:
        return result

    for idx in range(0, len(to_fetch), step):
        if idx > 0 and pause > 0:
            time.sleep(pause)
        chunk = to_fetch[idx : idx + step]
        body = urlencode(
            {
                "VALID_DATA": "false",
                "ID": ",".join(str(sid) for sid in chunk),
                "RELEASE": "Gaia DR4",
                "DATA_STRUCTURE": data_structure,
                "FORMAT": "csv",
                "RETRIEVAL_TYPE": retrieval_type,
                "USE_ZIP_ALWAYS": "true",
            }
        ).encode()

        last_err: GaiaServiceError | None = None
        for backend_url in urls:
            req = Request(
                backend_url,
                data=body,
                headers={
                    "Content-Type": "application/x-www-form-urlencoded",
                    "User-Agent": "starnoodle/0.1",
                },
            )
            try:
                raw = http_fetch(
                    req,
                    timeout=timeout,
                    retries=retries,
                    backoff=3.0,
                    label=f"Gaia DR4 DataLink {retrieval_type} ({len(chunk)} source(s))",
                )
                if not zipfile.is_zipfile(io.BytesIO(raw)):
                    raise GaiaServiceError("Unexpected non-ZIP DataLink response", transient=True)

                extracted: dict[int, bytes] = {}
                with zipfile.ZipFile(io.BytesIO(raw)) as zf:
                    for member in zf.infolist():
                        name = Path(member.filename).name
                        match = re.fullmatch(rf"{retrieval_type}[-_]Gaia[ _]DR4[ _]([0-9]+)\.csv", name)
                        if not match:
                            continue
                        sid = int(match[1])
                        if sid not in chunk or sid in extracted:
                            raise GaiaServiceError("Unexpected or duplicate source in DataLink bundle", transient=False)
                        extracted[sid] = zf.read(member)
                missing = [sid for sid in chunk if sid not in extracted]
                if missing:
                    raise GaiaServiceError(
                        f"DataLink {retrieval_type} bundle did not contain CSVs for source_id(s): {missing}",
                        transient=False,
                    )

                # Verify the complete chunk before replacing any existing CSV.
                with TemporaryDirectory(dir=out_dir) as staging:
                    for sid, content in extracted.items():
                        candidate = Path(staging) / f"{sid}{suffix}"
                        candidate.write_bytes(content)
                        _validate_product(candidate, sid, suffix)
                        endpoint = urlsplit(backend_url)
                        receipt = {
                            "release": "Gaia DR4",
                            "source_id": str(sid),
                            "product": retrieval_type,
                            "data_structure": data_structure,
                            "retrieved_utc": utc_now_iso(),
                            "endpoint": f"{endpoint.scheme}://{endpoint.hostname}{endpoint.path}",
                            "sha256": hashlib.sha256(content).hexdigest(),
                        }
                        candidate.with_suffix(".csv.json").write_text(json.dumps(receipt, sort_keys=True) + "\n")
                    for sid in extracted:
                        candidate = Path(staging) / f"{sid}{suffix}"
                        target_path = out_dir / candidate.name
                        candidate.replace(target_path)
                        candidate.with_suffix(".csv.json").replace(target_path.with_suffix(".csv.json"))
                        result[sid] = target_path
                last_err = None
                break
            except (zipfile.BadZipFile, RuntimeError) as exc:
                last_err = (
                    exc
                    if isinstance(exc, GaiaServiceError)
                    else GaiaServiceError("Unreadable DataLink archive", transient=True)
                )

        if last_err is not None and not ignore_errors:
            raise last_err

    return result


def fetch_epoch_astrometry_batch(
    source_ids: Sequence[int | str],
    *,
    dest_dir: Path | str = DEFAULT_RAW_DIR,
    overwrite: bool = False,
    timeout: float = 120.0,
    data_structure: str = "DATAMODEL_STANDARD",
    retries: int = 2,
    datalink_url: str = DATALINK_URL,
    datalink_urls: Sequence[str] | None = None,
    chunk_size: int = 1,
    pause: float = 0.0,
    ignore_errors: bool = False,
) -> dict[int, Path]:
    """Download Gaia DR4 epoch astrometry CSVs for one or more source IDs via ESA DataLink."""
    return _fetch_datalink_csv_batch(
        source_ids,
        retrieval_type="EPOCH_ASTROMETRY",
        suffix=".epoch_astrometry.csv",
        dest_dir=dest_dir,
        overwrite=overwrite,
        timeout=timeout,
        data_structure=data_structure,
        retries=retries,
        datalink_url=datalink_url,
        datalink_urls=datalink_urls,
        chunk_size=chunk_size,
        pause=pause,
        ignore_errors=ignore_errors,
    )


def fetch_epoch_astrometry(
    source_id: int | str,
    *,
    dest_dir: Path | str = DEFAULT_RAW_DIR,
    overwrite: bool = False,
    timeout: float = 120.0,
    data_structure: str = "DATAMODEL_STANDARD",
    retries: int = 2,
    datalink_url: str = DATALINK_URL,
    datalink_urls: Sequence[str] | None = None,
) -> Path:
    """Download a single Gaia DR4 epoch astrometry CSV into dest_dir via ESA DataLink."""
    sid = exact_source_id(source_id)
    paths = fetch_epoch_astrometry_batch(
        [sid],
        dest_dir=dest_dir,
        overwrite=overwrite,
        timeout=timeout,
        data_structure=data_structure,
        retries=retries,
        datalink_url=datalink_url,
        datalink_urls=datalink_urls,
    )
    return paths[sid]


def fetch_epoch_rv_batch(
    source_ids: Sequence[int | str],
    *,
    dest_dir: Path | str = DEFAULT_RAW_DIR,
    overwrite: bool = False,
    timeout: float = 120.0,
    data_structure: str = "DATAMODEL_STANDARD",
    retries: int = 2,
    datalink_url: str = DATALINK_URL,
    datalink_urls: Sequence[str] | None = None,
    chunk_size: int = 1,
    pause: float = 0.0,
    ignore_errors: bool = False,
) -> dict[int, Path]:
    """Download Gaia DR4 epoch RV CSVs (EPOCH_PARAMETERS_RVS_SINGLE) via ESA DataLink."""
    return _fetch_datalink_csv_batch(
        source_ids,
        retrieval_type="EPOCH_PARAMETERS_RVS_SINGLE",
        suffix=".epoch_rv.csv",
        dest_dir=dest_dir,
        overwrite=overwrite,
        timeout=timeout,
        data_structure=data_structure,
        retries=retries,
        datalink_url=datalink_url,
        datalink_urls=datalink_urls,
        chunk_size=chunk_size,
        pause=pause,
        ignore_errors=ignore_errors,
    )


def fetch_epoch_rv(
    source_id: int | str,
    *,
    dest_dir: Path | str = DEFAULT_RAW_DIR,
    overwrite: bool = False,
    timeout: float = 90.0,
    data_structure: str = "DATAMODEL_STANDARD",
    retries: int = 2,
    datalink_url: str = DATALINK_URL,
    datalink_urls: Sequence[str] | None = None,
) -> Path:
    """Download a single Gaia DR4 epoch RV CSV into dest_dir via ESA DataLink."""
    sid = exact_source_id(source_id)
    paths = fetch_epoch_rv_batch(
        [sid],
        dest_dir=dest_dir,
        overwrite=overwrite,
        timeout=timeout,
        data_structure=data_structure,
        retries=retries,
        datalink_url=datalink_url,
        datalink_urls=datalink_urls,
    )
    return paths[sid]
