"""SIMBAD TAP literature cross-matching with mirror failover and cone-search fallback."""

from __future__ import annotations

import sys
from collections.abc import Mapping, Sequence
from urllib.parse import urlencode
from urllib.request import Request

import numpy as np
import pandas as pd

from starnoodle.sources.gaia_tap import parse_tap_csv
from starnoodle.sources.http import GaiaServiceError, finite_float, http_fetch
from starnoodle.sources.provenance import exact_source_id

SIMBAD_TAP_URL = "https://simbad.harvard.edu/simbad/sim-tap/sync"
SIMBAD_TAP_MIRRORS: tuple[str, ...] = (
    SIMBAD_TAP_URL,
    "https://simbad.cds.unistra.fr/simbad/sim-tap/sync",
)
_SIMBAD_BINARY_OTYPES: frozenset[str] = frozenset(
    {"SB*", "EB*", "**", "Or*", "Al*", "bL*", "WU*", "El*", "RS*", "CV*", "XB*", "LXB", "HXB", "Sy*", "IB*"}
)


def _is_simbad_binary(otype: object) -> bool:
    if otype is None or (isinstance(otype, float) and not np.isfinite(otype)):
        return False
    text = str(otype).strip()
    if not text:
        return False
    return text in _SIMBAD_BINARY_OTYPES or any(tok in _SIMBAD_BINARY_OTYPES for tok in text.split("|"))


def _simbad_tap_query(
    adql: str,
    *,
    timeout: float,
    retries: int,
    simbad_url: str,
) -> pd.DataFrame:
    urls = SIMBAD_TAP_MIRRORS if simbad_url == SIMBAD_TAP_URL else (simbad_url,)
    body = urlencode({"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "QUERY": adql}).encode()
    last_err: GaiaServiceError | None = None
    for url in urls:
        req = Request(
            url,
            data=body,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "User-Agent": "starnoodle/0.1",
            },
        )
        try:
            payload = http_fetch(req, timeout=timeout, retries=retries, backoff=1.5, label="SIMBAD TAP query")
            table = parse_tap_csv(payload)
            if not {"main_id", "otype_txt", "sp_type"}.issubset(table.columns):
                raise GaiaServiceError("Invalid SIMBAD table schema", transient=False)
            return table
        except GaiaServiceError as exc:
            last_err = exc
    assert last_err is not None
    raise last_err


_ORIG_SIMBAD_TAP_QUERY = _simbad_tap_query


def _active_simbad_tap_query():
    if _simbad_tap_query is not _ORIG_SIMBAD_TAP_QUERY:
        return _simbad_tap_query
    gaia_mod = sys.modules.get("starnoodle.gaia")
    if gaia_mod is not None:
        fn = getattr(gaia_mod, "_simbad_tap_query", _ORIG_SIMBAD_TAP_QUERY)
        if fn is not _ORIG_SIMBAD_TAP_QUERY:
            return fn
    return _simbad_tap_query


def crossmatch_simbad_batch(
    targets: Sequence[int | str | Mapping[str, object] | tuple[int | str, float, float]] | pd.DataFrame,
    *,
    radius_arcsec: float = 3.0,
    timeout: float = 30.0,
    retries: int = 2,
    simbad_url: str = SIMBAD_TAP_URL,
) -> dict[int, dict[str, object]]:
    """Cross-match Gaia source IDs (and optional RA/Dec coordinates) against SIMBAD TAP.

    Matches first by ``Gaia DR4 <source_id>`` identifier in
    ``ident JOIN basic``, then falls back to an ICRS cone search within ``radius_arcsec``
    for any unmatched target with finite ``(ra, dec)``.
    Returns ``{source_id: {"main_id": str | None, "otype": str | None, "sp_type": str | None,
    "known_binary": bool}}``.
    """
    if not (np.isfinite(radius_arcsec) and radius_arcsec > 0.0):
        raise ValueError(f"radius_arcsec must be finite and positive, got {radius_arcsec!r}")

    def _valid_coords(raw_ra: object, raw_dec: object) -> tuple[float | None, float | None]:
        ra_v = finite_float(raw_ra)
        dec_v = finite_float(raw_dec)
        if ra_v is None or dec_v is None:
            return (None, None)
        if not (0.0 <= ra_v <= 360.0 and -90.0 <= dec_v <= 90.0):
            return (None, None)
        return (ra_v, dec_v)

    coords: dict[int, tuple[float | None, float | None]] = {}
    if isinstance(targets, pd.DataFrame):
        for row in targets.to_dict(orient="records"):
            sid = exact_source_id(row["source_id"])
            coords[sid] = _valid_coords(row.get("ra"), row.get("dec"))
    else:
        for item in targets:
            if isinstance(item, (int, np.integer, str)):
                coords[exact_source_id(item)] = (None, None)
            elif isinstance(item, Mapping):
                sid = exact_source_id(item["source_id"])
                coords[sid] = _valid_coords(item.get("ra"), item.get("dec"))
            elif isinstance(item, tuple) and len(item) >= 3:
                coords[exact_source_id(item[0])] = _valid_coords(item[1], item[2])
            else:
                sid = exact_source_id(item.source_id)
                coords[sid] = _valid_coords(getattr(item, "ra", None), getattr(item, "dec", None))

    if not coords:
        return {}

    result: dict[int, dict[str, object]] = {
        sid: {"main_id": None, "otype": None, "sp_type": None, "known_binary": False} for sid in coords
    }

    def _clean_str(val: object) -> str | None:
        if val is None or (isinstance(val, float) and not np.isfinite(val)):
            return None
        text = str(val).strip()
        return text if text and text.lower() != "nan" else None

    query_fn = _active_simbad_tap_query()

    # Source IDs are release-specific. Equal DR2/DR3 numbers do not establish identity.
    sids = list(coords.keys())
    for i in range(0, len(sids), 200):
        batch = sids[i : i + 200]
        id_literals = [f"'Gaia DR4 {sid}'" for sid in batch]
        in_list = ",".join(id_literals)
        adql_id = (
            "SELECT i.id AS query_id, b.main_id, b.otype_txt, b.sp_type "
            "FROM ident i JOIN basic b ON i.oidref = b.oid "
            f"WHERE i.id IN ({in_list})"
        )
        df_id = query_fn(adql_id, timeout=timeout, retries=retries, simbad_url=simbad_url)
        if not df_id.empty:
            for row in df_id.to_dict(orient="records"):
                qid = str(row.get("query_id", "")).strip()
                parts = qid.split()
                if len(parts) == 3 and parts[:2] == ["Gaia", "DR4"] and parts[-1].isdigit():
                    sid = int(parts[-1])
                    if sid in result and result[sid]["main_id"] is None:
                        otype = _clean_str(row.get("otype_txt"))
                        result[sid] = {
                            "match_method": "Gaia DR4 identifier",
                            "main_id": _clean_str(row.get("main_id")),
                            "otype": otype,
                            "sp_type": _clean_str(row.get("sp_type")),
                            "known_binary": _is_simbad_binary(otype),
                        }

    # Step 2: cone-search fallback for unmatched targets with valid (ra, dec).
    rad_deg = float(radius_arcsec) / 3600.0
    unmatched = [
        (sid, ra, dec)
        for sid, (ra, dec) in coords.items()
        if result[sid]["main_id"] is None and ra is not None and dec is not None
    ]
    for i in range(0, len(unmatched), 200):
        batch_unmatched = unmatched[i : i + 200]
        clauses = [
            f"1=CONTAINS(POINT('ICRS', ra, dec), CIRCLE('ICRS', {ra:.7f}, {dec:.7f}, {rad_deg:.7f}))"
            for _, ra, dec in batch_unmatched
        ]
        adql_cone = f"SELECT main_id, otype_txt, sp_type, ra, dec FROM basic WHERE {' OR '.join(clauses)}"
        df_cone = query_fn(adql_cone, timeout=timeout, retries=retries, simbad_url=simbad_url)
        if not df_cone.empty:
            cone_ra = pd.to_numeric(df_cone["ra"], errors="coerce").to_numpy(dtype=float)
            cone_dec = pd.to_numeric(df_cone["dec"], errors="coerce").to_numpy(dtype=float)
            for sid, ra, dec in batch_unmatched:
                cos_d = np.cos(np.radians(dec))
                dra = ((cone_ra - ra + 180.0) % 360.0) - 180.0
                sep_deg = np.hypot(dra * cos_d, cone_dec - dec)
                best_idx = int(np.nanargmin(sep_deg)) if np.any(np.isfinite(sep_deg)) else -1
                if best_idx >= 0 and sep_deg[best_idx] <= rad_deg:
                    row = df_cone.iloc[best_idx]
                    otype = _clean_str(row.get("otype_txt"))
                    result[sid] = {
                        "match_method": "positional candidate",
                        "sep_arcsec": float(sep_deg[best_idx] * 3600),
                        "main_id": _clean_str(row.get("main_id")),
                        "otype": otype,
                        "sp_type": _clean_str(row.get("sp_type")),
                        "known_binary": _is_simbad_binary(otype),
                    }

    return result
