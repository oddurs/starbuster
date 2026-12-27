"""Time the photometric signal of a hidden pair against the light-travel delay of its Gaia orbit.

The velocity orbit gives the delay of the visible star, d(t). A signal from its companion must arrive with the delay
-r d(t), where r = M1/M2. A signal from the visible star has r = -1. An unrelated background star has r = 0.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any, NamedTuple

import numpy as np
import pandas as pd

_C_KM_S = 299792.458
_GAIA_EPOCH = 2457936.875  # J2017.5, the reference epoch of Gaia DR4 orbits
_HARMONICS = 6
_CHUNK_DAYS = 2.0
_RATIOS = np.round(np.arange(-2.5, 2.5001, 0.05), 2)
_AU_KM = 149597870.7


class Chunks(NamedTuple):
    time: np.ndarray  # (chunk,)
    total: np.ndarray  # (harmonic, chunk): weighted Fourier sums at the base frequency, phased to the chunk time
    weight: np.ndarray  # (chunk,)
    sector: np.ndarray  # (chunk,)


def host_delay(times: np.ndarray, orbit: dict[str, Any]) -> np.ndarray:
    """Light-travel delay of the visible star in days. Positive when it is behind the centre of mass."""
    period, ecc = float(orbit["period"]), float(orbit["eccentricity"])
    omega = np.radians(float(orbit["omega"]))
    mean = 2 * np.pi * ((times - _GAIA_EPOCH - float(orbit["t_periastron"])) / period % 1.0)
    big_e = mean + ecc * np.sin(mean)
    for _ in range(50):
        big_e -= (big_e - ecc * np.sin(big_e) - mean) / (1 - ecc * np.cos(big_e))
    size = float(orbit["v_semi_amplitude_primary"]) * period / (2 * np.pi) * np.sqrt(1 - ecc**2) / _C_KM_S
    return np.asarray(
        size * (np.sin(omega) * (np.cos(big_e) - ecc) + np.cos(omega) * np.sqrt(1 - ecc**2) * np.sin(big_e))
    )


def velocity_node(orbit: dict[str, Any]) -> float | None:
    """The argument of periastron of the visible star in degrees.

    Astrometry alone leaves a 180 degree ambiguity. The velocity orbit settles it, unless the two disagree.
    """
    omega = float(orbit["arg_periastron"])
    if orbit["solution_type"] == "AstroSpectroSB1":
        return omega
    gap = abs((float(orbit["v_arg_periastron"]) - omega + 180) % 360 - 180)
    if min(gap, 180 - gap) > 45:
        return None
    return omega if gap < 90 else (omega + 180) % 360


def clean(times: np.ndarray, flux: np.ndarray, window: float = 2.0) -> tuple[np.ndarray, np.ndarray]:
    """Subtract a running mean, then drop upward spikes and edges next to gaps."""
    order = np.argsort(times)
    times, flux = times[order], flux[order].astype(float)
    total = np.concatenate([[0.0], np.cumsum(flux)])
    low = np.searchsorted(times, times - window / 2)
    high = np.searchsorted(times, times + window / 2)
    step = np.median(np.diff(times))
    full = (high - low) > 0.8 * window / step
    x = flux - (total[high] - total[low]) / (high - low)
    sigma = 1.4826 * np.median(np.abs(x[full] - np.median(x[full]))) if full.any() else np.nan
    keep = full & (x < 6 * sigma)
    return times[keep], x[keep]


def spectrum(curves: list[tuple[np.ndarray, np.ndarray]], freqs: np.ndarray) -> np.ndarray:
    """Sum over sectors of the normalised power at each frequency."""
    power = np.zeros(len(freqs))
    step = freqs[1] - freqs[0]
    block = 64
    for t, x in curves:
        since = t - t[0]
        # Single precision halves the time and changes the power by one part in 10,000 at most.
        near = np.exp(-2j * np.pi * step * np.arange(block)[:, None] * since).astype(np.complex64)
        for i in range(0, len(freqs), block):
            sums = near[: len(freqs) - i] @ (np.exp(-2j * np.pi * freqs[i] * since) * x).astype(np.complex64)
            power[i : i + block] += 2 * abs(sums) ** 2 / (len(t) * np.var(x))
    return power


def fold_chunks(curves: list[tuple[np.ndarray, np.ndarray]], freq: float) -> Chunks:
    """Fourier sums of the harmonics of ``freq`` in short stretches of data."""
    mids, sums, weights, sectors = [], [], [], []
    orders = np.arange(1, _HARMONICS + 1)
    for sector, (t, x) in enumerate(curves):
        index = np.floor((t - t[0]) / _CHUNK_DAYS).astype(int)
        for j in np.unique(index):
            use = index == j
            if use.sum() < 24:
                continue
            mid = t[use].mean()
            phase = np.exp(-2j * np.pi * freq * orders[:, None] * (t[use] - mid))
            mids.append(mid)
            sums.append((phase * x[use]).sum(axis=1) / np.var(x))
            weights.append(use.sum() / np.var(x))
            sectors.append(sector)
    return Chunks(np.array(mids), np.array(sums).T, np.array(weights), np.array(sectors))


def coherent_power(chunks: Chunks, freq: float, offsets: np.ndarray, delay: np.ndarray) -> np.ndarray:
    """Power of one steady signal over all chunks, for each frequency offset. ``delay`` is the assumed lateness."""
    power = np.zeros(len(offsets))
    zero = chunks.time.mean()
    emitted = chunks.time - delay - zero
    # A chunk sum has phase k f (mid - delay); remove it for a common signal.
    turns = freq * emitted + offsets[:, None] * emitted
    unit = np.exp(-2j * np.pi * (turns % 1.0))
    rotated = np.ones_like(unit)
    for k in range(len(chunks.total)):
        rotated = rotated * unit
        power += 2 * np.abs(rotated @ chunks.total[k]) ** 2 / chunks.weight.sum()
    return power


def harmonic_power(chunks: Chunks, freq: float, late: np.ndarray, offsets: np.ndarray) -> np.ndarray:
    """Power in each harmonic at the best frequency. Power in odd harmonics shows that alternate minima differ."""
    offset, _ = best_offset(chunks, freq, offsets, late)
    single = [
        chunks._replace(total=np.where(np.arange(_HARMONICS)[:, None] == k, chunks.total, 0)) for k in range(_HARMONICS)
    ]
    return np.array([coherent_power(c, freq, np.array([offset]), late)[0] for c in single])


def offset_grid(chunks: Chunks) -> np.ndarray:
    """Frequency offsets fine enough for the highest harmonic over the whole time span."""
    width = 0.15 / 27.0
    return np.arange(-width, width, 1.0 / (3 * _HARMONICS * float(np.ptp(chunks.time))))


def best_offset(chunks: Chunks, freq: float, offsets: np.ndarray, late: np.ndarray) -> tuple[float, float]:
    """The best frequency offset and its power: a scan of the grid, then a finer scan between its points."""
    centre = float(offsets[np.argmax(coherent_power(chunks, freq, offsets, late))])
    near = centre + np.linspace(-1.0, 1.0, 41) * (offsets[1] - offsets[0])
    power = coherent_power(chunks, freq, near, late)
    return float(near[np.argmax(power)]), float(power.max())


def sector_arrivals(
    chunks: Chunks, freq: float, late: np.ndarray, offsets: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray] | None:
    """Mean time of each sector, and how late its signal is against a steady clock, with the noise error, in days.

    Returns None when a sector is more than a tenth of a cycle off: then the signal is not steady enough to time.
    """
    offset, _ = best_offset(chunks, freq, offsets, late)
    f = freq + offset
    orders = np.arange(1, _HARMONICS + 1)
    zero = chunks.time.mean()
    emitted = chunks.time - late - zero
    rotated = chunks.total * np.exp(-2j * np.pi * ((orders[:, None] * (freq * emitted + offset * emitted)) % 1.0))
    template = rotated.sum(axis=1) / chunks.weight.sum()
    times, shifts, errors = [], [], []
    for j in np.unique(chunks.sector):
        use = chunks.sector == j
        total, weight = rotated[:, use].sum(axis=1), chunks.weight[use].sum()
        slope = 2 * np.pi * f * orders
        cross = np.conj(template) * total
        information = 2 * weight * (slope**2 * abs(template) ** 2).sum()
        # The phase of a late signal falls. One Newton step is enough: the coherent fit already found the cycle.
        shift = -(slope * cross.imag).sum() / (slope**2 * cross.real).sum()
        if not abs(shift) < 0.1 / f:
            return None
        times.append(np.average(chunks.time[use], weights=chunks.weight[use]))
        shifts.append(shift + np.average(late[use], weights=chunks.weight[use]))
        errors.append(information**-0.5)
    return np.array(times), np.array(shifts), np.array(errors)


def fit_ratio(times: np.ndarray, lateness: np.ndarray, errors: np.ndarray, delay: np.ndarray) -> dict[str, float]:
    """Fit a steady clock plus -r d(t) to the arrival times.

    Contact binaries wander by tens of seconds. A jitter term is added until the residuals match their errors.
    """
    columns = np.column_stack([np.ones_like(times), (times - times.mean()) / 1000.0, -delay])
    dof = len(times) - 3

    def solve(jitter: float, use: int = 3) -> tuple[np.ndarray, np.ndarray, float]:
        weight = 1 / np.hypot(errors, jitter)
        design = columns[:, :use] * weight[:, None]
        # Scale the columns so that the inversion is stable.
        norm = np.linalg.norm(design, axis=0)
        inverse = np.linalg.pinv(design / norm)
        value = inverse @ (lateness * weight)
        chi2 = float((((lateness * weight) - design / norm @ value) ** 2).sum())
        return value / norm, (inverse @ inverse.T).diagonal() ** 0.5 / norm, chi2

    low, high = 0.0, 0.05
    if solve(low)[2] > dof:
        for _ in range(40):
            middle = (low + high) / 2
            low, high = (middle, high) if solve(middle)[2] > dof else (low, middle)
    jitter = high if low > 0 else 0.0
    value, error, chi2 = solve(jitter)
    return {
        "r": float(value[2]),
        "r_error": float(error[2]),
        "jitter_s": jitter * 86400,
        "timing_gain": solve(jitter, 2)[2] - chi2,
    }


def fake_orbit(orbit: dict[str, Any], rng: np.random.Generator) -> dict[str, Any]:
    """An orbit of the same size with another period, shape and phase."""
    return {
        **orbit,
        "period": float(orbit["period"]) * np.exp(rng.uniform(-0.6, 0.6)),
        "eccentricity": rng.uniform(0.0, 0.6),
        "omega": rng.uniform(0.0, 360.0),
        "t_periastron": rng.uniform(0.0, 1.0) * float(orbit["period"]),
    }


def orbit_draw(orbit: dict[str, Any], rng: np.random.Generator) -> dict[str, Any]:
    """The orbit moved within its errors. A phase error close to that of the velocity curve stands for the correlated
    errors of periastron time and angle."""
    amplitude, error = float(orbit["v_semi_amplitude_primary"]), float(orbit["v_semi_amplitude_primary_error"])
    period = float(orbit["period"])
    return {
        **orbit,
        "period": period + rng.normal(0.0, float(orbit["period_error"])),
        "v_semi_amplitude_primary": amplitude + rng.normal(0.0, error),
        "t_periastron": float(orbit["t_periastron"]) + rng.normal(0.0, error / amplitude) * period / (2 * np.pi),
    }


def dynamic_masses(ratio: float, orbit: dict[str, Any]) -> tuple[float, float]:
    """Masses of the visible star and the pair in solar units, from the two arms of the orbit and Kepler's third law."""
    period, ecc = float(orbit["period"]), float(orbit["eccentricity"])
    sine = np.sin(np.radians(float(orbit["inclination"])))
    speed = float(orbit["v_semi_amplitude_primary"]) * np.sqrt(1 - ecc**2) / sine
    arm = speed * period * 86400.0 / (2 * np.pi) / _AU_KM
    total = (arm * (1 + ratio)) ** 3 / (period / 365.25) ** 2
    return total * ratio / (1 + ratio), total / (1 + ratio)


def time_signal(
    curves: list[tuple[np.ndarray, np.ndarray]], freq: float, orbit: dict[str, Any], fakes: int = 200, draws: int = 100
) -> dict[str, float]:
    """Compare the places that the signal can come from, and measure r = M1/M2 when it is free."""
    chunks = fold_chunks(curves, freq)
    span = float(np.ptp(chunks.time))
    offsets = offset_grid(chunks)
    expected = float(orbit["m1"]) / float(orbit["m2"])

    def best_power(ratio: float, late: np.ndarray) -> float:
        return best_offset(chunks, freq, offsets, -ratio * late)[1]

    delay = host_delay(chunks.time, orbit)
    static, host = best_power(0.0, delay), best_power(-1.0, delay)
    pair, mirror = best_power(expected, delay), best_power(-expected, delay)
    available = float((2 * np.abs(chunks.total) ** 2 / chunks.weight).sum())
    dof = 2 * chunks.total.size - 2 * _HARMONICS - 2
    # Scatter between chunks beyond the noise (spots, residual trends) weakens every comparison equally.
    scale = max(1.0, (available - max(static, host, pair, mirror)) / dof)
    row = {
        "power": static / scale,
        "scale": scale,
        "pair_over_static": (pair - static) / scale,
        "pair_over_host": (pair - host) / scale,
        "mirror_over_static": (mirror - static) / scale,
        "r_expected": expected,
        "delay_range_s": float(np.ptp(delay)) * expected * 86400,
        "span_days": span,
    }
    # The detailed fits matter only where an orbit helps, with either sign.
    if max(host, pair, mirror) - static < 9 * scale:
        return row

    # A light companion has a large ratio. The scan must reach beyond it.
    reach = max(_RATIOS[-1], round(1.5 * expected, 1))
    ratios = np.round(np.arange(-reach, reach + 0.0001, 0.05), 2)
    scan = np.array([best_power(r, delay) for r in ratios])
    top = float(ratios[np.argmax(scan)])
    fine = np.arange(top - 0.06, top + 0.0601, 0.01)
    detail = np.array([best_power(r, delay) for r in fine])
    ratio, highest = float(fine[np.argmax(detail)]), float(detail.max())
    # Another cycle count can fit almost as well. Then the mass ratio is not unique.
    others = scan[abs(ratios - ratio) > 0.3]
    rng = np.random.default_rng(int(orbit["source_id"]) % 2**32)
    fake = [best_power(expected, host_delay(chunks.time, fake_orbit(orbit, rng))) for _ in range(fakes)]
    harmonics = harmonic_power(chunks, freq, -ratio * delay, offsets)
    row |= {
        "coherence": highest / available,
        "odd_power": float(harmonics[0::2].sum()) / scale,
        "best_over_static": (highest - static) / scale,
        "best_over_other": (highest - float(others.max())) / scale,
        "fake_rate": (1 + sum(p >= pair for p in fake)) / (1 + fakes),
        "mirror_fake_rate": (1 + sum(p >= mirror for p in fake)) / (1 + fakes),
        "r_coherent": ratio,
    }
    arrivals = sector_arrivals(chunks, freq, -ratio * delay, offsets)
    if arrivals is None or len(arrivals[0]) < 5:
        return row
    times, lateness, errors = arrivals
    fit = fit_ratio(times, lateness, errors, host_delay(times, orbit))
    moved = [orbit_draw(orbit, rng) for _ in range(draws)]
    spread = [fit_ratio(times, lateness, errors, host_delay(times, m))["r"] for m in moved]
    fit["r_error"] = float(np.hypot(fit["r_error"], np.std(spread)))
    row |= fit
    if fit["r"] > 3 * fit["r_error"]:
        size = np.array([dynamic_masses(1.0, m)[0] for m in moved])
        r = np.clip(fit["r"] + rng.normal(0.0, fit["r_error"], draws), 0.01, None)
        sample = np.array([size / 4 * r * (1 + r) ** 2, size / 4 * (1 + r) ** 2])
        m1, m2 = dynamic_masses(fit["r"], orbit)
        row |= {"m1_clock": m1, "m1_clock_error": float(np.std(sample[0]))}
        row |= {"m2_clock": m2, "m2_clock_error": float(np.std(sample[1]))}
    return row


def grade(row: dict[str, Any]) -> str:
    """Grade a timed star.

    The rule for companions was fixed on the hidden-pair list, before the other heavy companions were timed.
    """
    pair = row["pair_over_static"]
    host = pair - row["pair_over_host"]
    ratio, error = row.get("r", np.nan), row.get("r_error", np.nan)
    if host > 25 and host - pair > 25 and ratio < -3 * error and abs(ratio + 1) < 2 * error:
        return "visible star signal"
    if not (pair > 16 and row["pair_over_host"] > 16 and pair > row["mirror_over_static"]):
        return ""
    timed = row.get("r", 0.0) > 3 * row.get("r_error", np.inf)
    if not (pair > 25 and row["pair_over_host"] > 25 and row["fake_rate"] <= 0.05 and timed):
        return "candidate"
    # A pulsating star repeats every photometric cycle. A pair of unequal stars repeats every second one.
    return "confirmed pair" if row["odd_power"] > 25 else "confirmed companion signal"


def reversed_passes(table: pd.DataFrame) -> int:
    """Stars that would pass if the orbit ran backwards: an estimate of the false detections.

    Signals of the visible star also have a negative ratio, so they do not count.
    """
    mirror = table["mirror_over_static"]
    wrong = (mirror > 25) & (mirror > table["pair_over_static"]) & (table["r"] < -3 * table["r_error"])
    return int((wrong & (table["grade"] != "visible star signal")).sum())


def load_curves(path: Path) -> list[tuple[np.ndarray, np.ndarray]]:
    """Cleaned light curves of one star, one per sector."""
    with np.load(path) as data:
        sectors = [k[1:] for k in data.files if k[0] == "t"]
        curves = [clean(data["t" + k] + (data["z" + k][0] if "z" + k in data else 0.0), data["f" + k]) for k in sectors]
    return [(t, x) for t, x in curves if len(t) > 200 and np.var(x) > 0]


def survey_star(job: tuple[dict[str, Any], Path]) -> dict[str, Any]:
    orbit, folder = job
    row: dict[str, Any] = {"source_id": orbit["source_id"]}
    path = folder / f"{orbit['source_id']}.npz"
    omega = velocity_node(orbit)
    if omega is None or not path.exists():
        return {**row, "status": "no light curve" if omega is not None else "orbits disagree"}
    curves = load_curves(path)
    if len(curves) < 3:
        return {**row, "status": "fewer than 3 sectors", "sectors": len(curves)}
    freqs = np.arange(0.3, 14.0, 1 / (27.0 * 5))
    power = spectrum(curves, freqs)
    peak = float(freqs[np.argmax(power)])
    if orbit.get("inner_eclipse_period") and np.isfinite(orbit["inner_eclipse_period"]):
        peak = 2.0 / float(orbit["inner_eclipse_period"])
    # A pair of similar stars repeats twice per orbit, so the base frequency is half the strongest one.
    timed = time_signal(curves, peak / 2, {**orbit, "omega": omega})
    noise = float(np.median(power))
    amplitude = float(np.sqrt(2 * power.max() / np.mean([len(t) / np.var(x) for t, x in curves]) / len(curves)))
    return {
        **row,
        "status": "timed",
        "grade": grade(timed),
        "sectors": len(curves),
        "photometric_period": 1 / peak,
        "peak_over_median": float(power.max()) / noise,
        "amplitude": amplitude,
        **timed,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--orbits", type=Path, required=True, help="Classified census table")
    parser.add_argument("--stars", type=Path, required=True, help="CSV whose source_id column selects the stars")
    parser.add_argument("--curves", type=Path, required=True, help="Folder written by tess_fetch.py")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    wanted = set(pd.read_csv(args.stars, dtype={"source_id": str})["source_id"])
    orbits = pd.read_csv(args.orbits, dtype={"source_id": str})
    orbits = orbits[orbits["source_id"].isin(wanted)]
    jobs = [(row, args.curves) for row in orbits.to_dict("records")]
    with ProcessPoolExecutor(args.workers) as pool:
        table = pd.DataFrame(pool.map(survey_star, jobs, chunksize=4))
    table.to_csv(args.out, index=False)
    print(table["status"].value_counts().to_string())
    print(table["grade"].value_counts().to_string())
    print(f"Would pass with the orbit reversed: {reversed_passes(table)}")


if __name__ == "__main__":
    main()
