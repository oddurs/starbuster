"""Look for more eclipses of a TESS find in the ZTF survey. ZTF observes each star for years, but only once per night."""

from __future__ import annotations

import io
from typing import Any

import numpy as np
import pandas as pd
import requests

_URL = "https://irsa.ipac.caltech.edu/cgi-bin/ZTF/nph_light_curves"
_SHIFTS = np.linspace(0.05, 0.95, 91)  # wrong orbit phases, as the control
_SOUTH = -28.0  # degrees; ZTF does not see farther south
_SATURATED = 11.8  # Gaia G


def visible(find: dict[str, Any]) -> bool:
    return bool(find["dec"] > _SOUTH and find["phot_g_mean_mag"] > _SATURATED)


def fetch(ra: float, dec: float, timeout: float = 280) -> pd.DataFrame:
    """Good measurements, with the distance below the usual brightness in magnitudes."""
    query: dict[str, Any] = {"POS": f"CIRCLE {ra:.6f} {dec:.6f} 0.0005", "BAD_CATFLAGS_MASK": 32768, "FORMAT": "csv"}
    reply = requests.get(_URL, params=query, timeout=timeout)
    reply.raise_for_status()
    if not reply.text.startswith("oid,"):
        raise requests.RequestException(f"unexpected reply: {reply.text[:80]!r}")
    table = pd.read_csv(io.StringIO(reply.text))
    table["fainter"] = table["mag"] - table.groupby("oid")["mag"].transform("median")
    return table[(table["catflags"] == 0) & (table["chi"] < 2)]


def repeats(
    times: np.ndarray, fainter: np.ndarray, epoch: float, period: float, error: float, depth: float, width: float
) -> dict[str, Any]:
    """Orbits other than the TESS one with an eclipse, at the best period inside the error of the Gaia period.

    ``chance`` is the part of the wrong epochs that gives the same number of orbits or more.
    """
    noise = max(0.012, 1.4826 * float(np.median(np.abs(fainter))))
    low = fainter > max(4 * noise, 0.4 * -2.5 * np.log10(1 - depth))
    if len(times) < 50 or 1.0857 * depth < 4 * noise:
        return {"verdict": "not possible"}
    # The step moves the farthest eclipse by a small part of its width.
    far = np.abs(times - epoch).max() / period
    trial = np.arange(period - 3 * error, period + 3 * error, 0.1 * width / far)

    def orbits(start: float) -> tuple[int, float, float]:
        cycle = np.round((times[None, :] - start) / trial[:, None])
        near = np.abs(times[None, :] - start - cycle * trial[:, None])
        hits = np.array([len(np.unique(c[low & (d < width / 2) & (c != 0)])) for c, d in zip(cycle, near, strict=True)])
        # A point at full brightness in the middle of an eclipse is evidence against the period.
        misses = ((near < width / 8) & (fainter < 2 * noise) & (cycle != 0)).sum(axis=1)
        score = np.where(misses > 0, 0, hits)
        best = np.flatnonzero(score == score.max())
        return int(score.max()), float(trial[best].mean()), float(np.ptp(trial[best]) / 2)

    count, best, spread = orbits(epoch)
    chance = float(np.mean([orbits(epoch + s * period)[0] >= count for s in _SHIFTS])) if count else 1.0
    result: dict[str, Any] = {"verdict": "seen again" if count and chance < 0.05 else "not seen"}
    if result["verdict"] == "seen again":
        result |= {"orbits": count, "period": best, "period_error": max(spread, 0.1 * width / far)}
    return result | {"chance": chance}
