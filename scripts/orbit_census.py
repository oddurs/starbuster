"""Measure companion light for every Gaia DR4 orbit with a velocity amplitude and classify heavy companions.

The quality cuts and the class rule were fixed before the full table was read. The parallax offset, the error
scale, the second host mass, the blend test and the hidden-pair test were added after the first look.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

from starnoodle.solvers.dilution import _MS_MASS, _MS_MG
from starnoodle.solvers.kepler import AU_PER_DAY_TO_KM_S, campbell

G_SUN = 1.0361e-7  # P K^3 / (2 pi G) in solar masses for days and km/s
MAX_ETA_ERROR = 0.10
MIN_VELOCITIES = 15
MIN_K_SNR = 10.0
MIN_PARALLAX_SNR = 10.0
HEAVY = 1.2
# Calibrated on companions of 0.1-0.5 Msun, which add almost no light. Light only lowers eta, so the scatter
# above 1 is noise. The offset agrees with Gaia's tentative parallax bias of about -0.06 mas.
PARALLAX_OFFSET = 0.06
ERROR_SCALE = 1.0
ERROR_FLOOR = 0.015


def projected_axis(table: pd.DataFrame) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """a0 sin(i) with its error, and the inclination in degrees, from Campbell or Thiele-Innes columns."""
    a, i = table["semi_major_axis"].to_numpy(float), np.radians(table["inclination"].to_numpy(float))
    da, di = table["semi_major_axis_error"].to_numpy(float), np.radians(table["inclination_error"].to_numpy(float))
    value, error = a * np.sin(i), np.hypot(da * np.sin(i), a * np.cos(i) * di)
    ti = [table[f"{k}_thiele_innes"].to_numpy(float) for k in "abfg"]
    dti = [table[f"{k}_thiele_innes_error"].to_numpy(float) for k in "abfg"]

    def project(elements: list[np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
        axis, inclination = campbell(*elements)[:2]
        return axis * np.sin(np.radians(inclination)), inclination

    base, inclination = project(ti)
    variance = np.zeros(len(table))
    for k in range(4):
        shifted = [x + (dti[k] if j == k else 0.0) for j, x in enumerate(ti)]
        variance += (project(shifted)[0] - base) ** 2
    use = np.isfinite(ti[0])
    return (
        np.where(use, base, value),
        np.where(use, np.sqrt(variance), error),
        np.where(use, inclination, np.degrees(i)),
    )


def companion_masses(f: np.ndarray, m1: np.ndarray) -> np.ndarray:
    """Solve m2^3 / (m1 + m2)^2 = f by Newton steps from above."""
    m2 = f + 2.0 * m1 + 1.0
    for _ in range(60):
        total = m1 + m2
        m2 = m2 - (m2**3 - f * total**2) / (3.0 * m2**2 - 2.0 * f * total)
    return m2


def measure(table: pd.DataFrame) -> pd.DataFrame:
    """Add eta, its error, the true mass function and the companion mass. ``m1`` must be present."""
    asini, asini_error, inclination = projected_axis(table)
    p, e, k = (table[c].to_numpy(float) for c in ("v_period", "v_eccentricity", "v_semi_amplitude_primary"))
    plx = table["parallax"].to_numpy(float) + PARALLAX_OFFSET
    root = np.sqrt(1.0 - e**2)
    eta = AU_PER_DAY_TO_KM_S * 2.0 * np.pi * asini / plx / (p * root) / k
    terms = [
        asini_error / asini,
        table["parallax_error"].to_numpy(float) / plx,
        table["v_semi_amplitude_primary_error"].to_numpy(float) / k,
        e * table["v_eccentricity_error"].to_numpy(float) / root**2,
    ]
    formal = np.abs(eta) * np.sqrt(np.sum(np.square(terms), axis=0))
    f = G_SUN * p * k**3 * root**3 / np.sin(np.radians(inclination)) ** 3
    out = table.copy()
    out["inclination"], out["eta"] = inclination, eta
    out["eta_error"] = np.hypot(ERROR_SCALE * formal, ERROR_FLOOR)
    out["mass_function_true"], out["m2_dynamic"] = f, companion_masses(f, table["m1"].to_numpy(float))
    return out


def good(table: pd.DataFrame) -> pd.Series:
    return (
        (table["eta_error"] <= MAX_ETA_ERROR)
        & (table["v_rv_n_good_obs_primary"] >= MIN_VELOCITIES)
        & (table["v_semi_amplitude_primary"] >= MIN_K_SNR * table["v_semi_amplitude_primary_error"])
        & (table["parallax"] >= MIN_PARALLAX_SNR * table["parallax_error"])
    )


def companion_eta(m1: np.ndarray, m2: np.ndarray, host_g: np.ndarray, shares: np.ndarray) -> np.ndarray:
    """Largest eta when main-sequence stars with masses x*m2 and (1-x)*m2 emit the light. NaN off the mass table.

    ``host_g`` is the magnitude of the whole system. This makes the host too bright and eta too large, so both the
    dark class and the hidden-pair class are conservative.
    """
    q = m2 / m1
    best = np.full(len(m1), np.nan)
    for x in shares:
        light = np.zeros(len(m1))
        for part in (x, 1.0 - x):
            if part > 0:
                g = np.interp(part * m2, _MS_MASS, _MS_MG, left=np.nan, right=np.nan)
                light += 10.0 ** (-0.4 * (g - host_g))
        best = np.fmax(best, 1.0 - light / (1.0 + light) * (1.0 + q) / q)
    return best


def blend_fits(table: pd.DataFrame, m1: np.ndarray, host_g: np.ndarray, shares: np.ndarray) -> np.ndarray:
    """True where main-sequence light and unresolved double lines together can produce the measured orbit.

    Blended lines multiply the velocity amplitude by a factor between eta and 1. This raises the measured eta and
    lowers the measured mass function by the cube of the factor. A companion fits if one factor meets both values
    within 3 standard errors.
    """
    eta_low = (table["eta"] - 3.0 * table["eta_error"]).to_numpy(float)
    k_low = 1.0 - 3.0 * (table["v_semi_amplitude_primary_error"] / table["v_semi_amplitude_primary"]).to_numpy(float)
    f_low = table["mass_function_true"].to_numpy(float) * np.clip(k_low, 0.0, 1.0) ** 3
    fits = np.zeros(len(table), dtype=bool)
    for m2 in np.arange(0.2, 2.0 * max(_MS_MASS), 0.05):
        for x in shares:
            true_eta = companion_eta(m1, np.full(len(m1), m2), host_g, np.array([x]))
            factor = np.minimum(1.0, true_eta / eta_low)
            fits |= (true_eta > 0) & (factor**3 * m2**3 / (m1 + m2) ** 2 >= f_low)
    return fits


def classify(eta: pd.Series, error: pd.Series, pair: pd.Series) -> np.ndarray:
    low = (1.0 - eta) / error
    dark = (low <= 2.0) & (low >= -3.0) & ((eta - pair) / error > 3.0)
    return np.select([low < -3.0, low > 3.0, dark], ["unphysical", "luminous", "dark"], "undecided")


def classify_heavy(table: pd.DataFrame) -> pd.DataFrame:
    """Class of each heavy companion for Gaia's binary host mass, and again for the FLAME single-star host mass."""
    out = table.copy()
    distance_modulus = -5.0 * np.log10((out["parallax"] + PARALLAX_OFFSET) / 100.0)
    host_g = (out["phot_g_mean_mag"] - out["ag_gspphot"] - distance_modulus).to_numpy(float)
    for suffix, m1 in (("", out["m1"].to_numpy(float)), ("_flame", out["mass_flame"].to_numpy(float))):
        m2 = companion_masses(out["mass_function_true"].to_numpy(float), m1)
        out[f"pair{suffix}"] = companion_eta(m1, m2, host_g, np.linspace(0.1, 0.5, 21))
        out[f"single{suffix}"] = companion_eta(m1, m2, host_g, np.zeros(1))
        out[f"class{suffix}"] = classify(out["eta"], out["eta_error"], out[f"pair{suffix}"])
        out[f"m2{suffix}"] = m2
    out["host_g"] = host_g
    dark, hidden = out["class"] == "dark", out["class"] == "luminous"
    for m1 in (out["m1"].to_numpy(float), out["mass_flame"].to_numpy(float)):
        known = np.isfinite(m1) & np.isfinite(host_g)
        dark &= known & ~blend_fits(out, m1, host_g, np.linspace(0.0, 0.5, 11))
        hidden &= known & ~blend_fits(out, m1, host_g, np.zeros(1))
        # The table has no light for a heavier star, so the test cannot exclude one.
        hidden &= companion_masses(out["mass_function_true"].to_numpy(float), m1) <= max(_MS_MASS)
    out["dark_secure"] = dark & (out["class_flame"] == "dark")
    out["hidden_pair"] = hidden
    return out


def inner_eclipses(table: pd.DataFrame, eclipses: pd.DataFrame) -> pd.Series:
    """Eclipse period where it is below one fifth of the orbital period. Such an eclipse is not from the orbit."""
    frequency = eclipses.drop_duplicates("source_id").set_index("source_id")["frequency"]
    period = 1.0 / table["source_id"].map(frequency)
    return period.where(table["v_period"] > 5.0 * period)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    commands = ap.add_subparsers(dest="command", required=True)
    first = commands.add_parser("measure", help="write every star that passes the quality cuts")
    first.add_argument("orbits", type=Path, help="orbits table from census_fetch.py")
    first.add_argument("masses", type=Path, help="masses table from census_fetch.py")
    second = commands.add_parser("classify", help="write the class of every heavy companion")
    second.add_argument("good", type=Path, help="heavy stars from the measure step")
    second.add_argument("photometry", type=Path, help="photometry table from census_fetch.py")
    second.add_argument("eclipses", type=Path, help="eclipses table from census_fetch.py")
    first.add_argument("--heavy", type=Path, required=True, help="stars with a companion above the mass limit")
    for command in (first, second):
        command.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    if args.command == "measure":
        orbits = pd.read_csv(args.orbits, dtype={"source_id": str})
        masses = pd.read_csv(args.masses, dtype={"source_id": str}).drop_duplicates("source_id")
        table = measure(orbits.merge(masses[["source_id", "m1", "m1_ref", "flag", "fluxratio"]], on="source_id"))
        kept = table[good(table)]
        heavy = kept[kept["m2_dynamic"] >= HEAVY]
        kept.to_csv(args.out, index=False)
        heavy.to_csv(args.heavy, index=False)
        print(f"{len(orbits)} orbits, {len(table)} with a host mass, {len(kept)} good, {len(heavy)} heavy")
        return
    stars = pd.read_csv(args.good, dtype={"source_id": str})
    result = classify_heavy(stars.merge(pd.read_csv(args.photometry, dtype={"source_id": str}), on="source_id"))
    result["inner_eclipse_period"] = inner_eclipses(result, pd.read_csv(args.eclipses, dtype={"source_id": str}))
    result.to_csv(args.out, index=False)
    print(result["class"].value_counts().to_string())
    print("secure dark:", result["dark_secure"].sum())
    pairs = result[result["hidden_pair"]]
    print(f"hidden pairs: {len(pairs)}, {pairs['inner_eclipse_period'].notna().sum()} with an inner eclipsing binary")


if __name__ == "__main__":
    main()
