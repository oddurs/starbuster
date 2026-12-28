"""Search Gaia orbits for eclipses in small steps, without an end.

``fill`` builds the queue once. ``run`` takes the best stars from the queue, reads their TESS light curves and looks for
a dip on the predicted dates. A timer calls ``run``. ``status`` shows the progress. All results are in one SQLite file.
"""

from __future__ import annotations

import argparse
import fcntl
import json
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor
from itertools import pairwise, zip_longest
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import requests
from scipy.stats import norm

from scripts import census_fetch, eclipse_pixels, tess_fetch, triple_eclipses, ztf_check
from scripts.eclipse_figure import sheet
from scripts.orbit_census import companion_masses
from scripts.pair_clock import _GAIA_EPOCH, velocity_node
from scripts.predicted_eclipses import _CHANCE, _SHIFTS, _SUN_AU, crossing, load_raw, radius, survey_star, windows

_TESS_START = 2458325.0  # BJD of the first sector
_FAINTEST = 14.5  # Gaia G; TESS light curves of fainter stars are rare
_UNSEEN = 0.8  # chance that TESS did not observe a star on one given date
_AGAIN_DAYS = 45  # TESS adds a sector each month
_TRIES = 5
_CATALOGUES = (
    "B/vsx/vsx",
    "J/ApJS/258/16/tess-ebs",
    "J/ApJS/279/50/table3",
    "J/ApJS/279/50/table4",
    "J/A+A/652/A120/eb-cat",
    "J/A+A/691/A242/obaf-eb1",
)
_VIZIER = "https://vizier.cfa.harvard.edu/viz-bin/asu-tsv"
_VELOCITY = ("SB1", "SB2")
_MASS_UNKNOWN = 1.2  # solar masses, for a star without a mass in the archive
# Periods of the velocity lanes in days. Below 1.5 days a search window covers too much of the orbit.
_BANDS = [1.5, 5.0, 20.0, 100.0, np.inf]
# The eclipses of 665 Gaia binaries lie 1.4 times farther from the predicted dates than the archive errors say.
_ERROR_SCALE = 1.5
_SHALLOW = 0.005  # dip depth that is hard to see
_RECENT = 400  # searches that decide how many places a lane gets
_ECLIPSING = ("EclipsingBinary", "EclipsingSpectroSB1", "EclipsingSpectroSB2")
# Absolute G magnitude of a main-sequence star against its mass. It only sets the order of the queue.
_MASS = np.log10([0.2, 0.5, 0.7, 0.85, 1.0, 1.2, 1.5, 2.0, 3.0, 5.0, 10.0])
_ABSOLUTE_G = [13.0, 9.0, 7.0, 5.8, 4.7, 3.8, 2.8, 1.6, 0.3, -1.2, -3.0]
_KEEP = ["source_id", "solution_type", "ra", "dec", "m1", "m2", "v_arg_periastron"]
_KEEP += ["semi_amplitude_primary", "periastron_correlation"]
_KEEP += [
    c + s
    for c in ("period", "eccentricity", "t_periastron", "inclination", "arg_periastron", "parallax")
    for s in ("", "_error")
]

# States of a star: guess (brightness unknown), ready, waiting (no data on a predicted date yet),
# done, find, rejected, listed (a Gaia eclipsing binary), failed.
_SCHEMA = """
CREATE TABLE IF NOT EXISTS stars (
    source_id TEXT PRIMARY KEY, lane TEXT NOT NULL, state TEXT NOT NULL, rank REAL NOT NULL, orbit TEXT NOT NULL,
    sectors INTEGER, tries INTEGER NOT NULL DEFAULT 0, checked REAL);
CREATE INDEX IF NOT EXISTS queue ON stars (state, rank DESC);
CREATE TABLE IF NOT EXISTS searches (
    source_id TEXT, shift REAL, passed INTEGER, PRIMARY KEY (source_id, shift));
CREATE TABLE IF NOT EXISTS finds (source_id TEXT PRIMARY KEY, found REAL NOT NULL, detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS triples (source_id TEXT PRIMARY KEY, found REAL NOT NULL, detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS known (source_id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS runs (started REAL PRIMARY KEY, seconds REAL, searched INTEGER, found INTEGER, note TEXT);
"""


def connect(path: Path) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=60)
    db.executescript(_SCHEMA)
    return db


def value(table: pd.DataFrame, today: float) -> pd.Series:
    """Chance that a star eclipses and that TESS can see it on a date that the orbit predicts well enough."""
    r_sum = 1.5 * np.where(table["m1"] < 1, table["m1"] ** 0.9, table["m1"] ** 0.75) + table["m2"] ** 0.9
    axis = ((table["m1"] + table["m2"]) * (table["period"] / 365.25) ** 2) ** (1 / 3) * _SUN_AU
    limit = np.degrees(np.arcsin(np.clip(r_sum / axis, 0, 1)))
    error = table["inclination_error"].clip(lower=0.01)
    chance = norm.cdf((90 + limit - table["inclination"]) / error) - norm.cdf(
        (90 - limit - table["inclination"]) / error
    )
    # The search window grows with each orbit after the Gaia epoch, and predicted_eclipses.py has a limit for it.
    widest = np.minimum(0.08 * table["period"], 6.0) - 0.1
    last = np.minimum(
        np.floor((today - _GAIA_EPOCH) / table["period"]),
        np.floor(widest / (2 * table["period_error"].clip(lower=1e-6))),
    )
    dates = (last - np.ceil((_TESS_START - _GAIA_EPOCH) / table["period"]) + 1).clip(lower=0)
    return pd.Series(chance * (1 - _UNSEEN**dates), index=table.index)


def bright(table: pd.DataFrame) -> np.ndarray:
    """Weight from 0 to 1: is the star bright enough for TESS? From mass and distance, before the real magnitude."""
    guess = np.interp(np.log10(table["m1"]), _MASS, _ABSOLUTE_G) + 5 * np.log10(100 / table["parallax"])
    return np.asarray(1 / (1 + np.exp((guess - _FAINTEST) / 0.8)))


def new_orbits(orbits: pd.DataFrame, masses: pd.DataFrame, today: float) -> pd.DataFrame:
    """Stars with an astrometric orbit and no velocity orbit. The census has the stars with both."""
    velocity = set(orbits.loc[orbits["solution_type"].isin(census_fetch._SPECTRO), "source_id"])
    table = orbits[orbits["solution_type"].isin(census_fetch._ASTRO) & ~orbits["source_id"].isin(velocity)]
    table = table.sort_values("significance", ascending=False).drop_duplicates("source_id")
    table = table[(table["parallax"] > 0) & (table["significance"] > 5)]
    masses = masses[masses["combination_method"].astype(str).str.startswith("ORBITAL")]
    table = table.merge(masses[["source_id", "m1"]].dropna().drop_duplicates("source_id"), on="source_id")
    function = (table["semi_major_axis"] / table["parallax"]) ** 3 / (table["period"] / 365.25) ** 2
    # The light of the companion makes this mass too small. That lowers the chance a little and does not move the date.
    table["m2"] = companion_masses(function.to_numpy(), table["m1"].to_numpy())
    # Without a velocity the sides "front" and "behind" can be swapped. Both dates stay correct.
    table["v_arg_periastron"] = table["arg_periastron"]
    table["rank"] = value(table, today) * bright(table)
    return table[table["rank"] > 0.001]


def velocity_mass(orbit: dict[str, Any] | pd.DataFrame, m1: Any) -> np.ndarray:
    """Mass of the companion for an orbit that we see from the side. An eclipse needs that view."""
    function = 1.0361e-7 * orbit["semi_amplitude_primary"] ** 3 * orbit["period"]
    function = function * (1 - orbit["eccentricity"] ** 2) ** 1.5
    function, m1 = np.broadcast_arrays(np.atleast_1d(function), np.atleast_1d(m1))
    return np.asarray(companion_masses(function.astype(float), m1.astype(float)))


def velocity_orbits(orbits: pd.DataFrame, today: float) -> pd.DataFrame:
    """Stars with a velocity orbit only. The inclination is unknown, so each star gets the chance of a random view."""
    astro = set(orbits.loc[orbits["solution_type"].isin(census_fetch._ASTRO), "source_id"])
    table = orbits[orbits["solution_type"].isin(_VELOCITY) & ~orbits["source_id"].isin(astro)]
    table = table.sort_values("significance", ascending=False).drop_duplicates("source_id")
    table = table[(table["significance"] > 5) & (table["period"] > _BANDS[0])]
    table = table[(table["arg_periastron_error"] > 0) & (table["t_periastron_error"] > 0)].copy()
    # Order of the parameters: period, systemic velocity, amplitude, eccentricity, angle and time of periastron.
    # An SB2 orbit has a second amplitude. The last value is always the correlation of the last two.
    table["periastron_correlation"] = [float(np.clip(c[-1], -1, 1)) for c in table["correlations"]]
    for name in ("period", "eccentricity", "t_periastron", "arg_periastron"):
        table[f"{name}_error"] *= _ERROR_SCALE
    table["v_arg_periastron"] = table["arg_periastron"]
    table["inclination"], table["inclination_error"] = 90.0, 0.0
    table["m1"] = _MASS_UNKNOWN
    table["m2"] = velocity_mass(table, _MASS_UNKNOWN)
    axis = ((table["m1"] + table["m2"]) * (table["period"] / 365.25) ** 2) ** (1 / 3) * _SUN_AU
    size = radius(_MASS_UNKNOWN) + table["m2"] ** 0.9
    chance = (size / axis / (1 - table["eccentricity"] ** 2)).clip(upper=1)
    table["rank"] = chance * value(table, today)
    return table[table["rank"] > 0.001]


def add_stars(db: sqlite3.Connection, table: pd.DataFrame, lane: str, state: str, checked: float | None = None) -> int:
    before = db.total_changes
    rows = [
        (str(row["source_id"]), lane, state, float(row["rank"]), json.dumps({k: row[k] for k in extra}), checked)
        for extra in [[c for c in (*_KEEP, "phot_g_mean_mag", "radius_gspphot") if c in table.columns]]
        for row in table.astype({"source_id": str}).to_dict("records")
    ]
    db.executemany(
        "INSERT OR IGNORE INTO stars (source_id, lane, state, rank, orbit, checked) VALUES (?, ?, ?, ?, ?, ?)", rows
    )
    db.commit()
    return db.total_changes - before


def fill(db: sqlite3.Connection, today: float, workers: int, limit: int | None) -> None:
    """Read the orbit and mass tables of the Gaia archive and queue each orbit that can show an eclipse."""
    masses = {
        url.rsplit("NssMasses", 1)[-1]: (url, size) for url, size in census_fetch.archive_jobs(census_fetch._MASSES)
    }

    def part(job: tuple[str, int]) -> tuple[pd.DataFrame, pd.DataFrame, list[str]]:
        orbits = census_fetch.read(job, pair=False)
        weights = census_fetch.read_whole(
            masses[job[0].rsplit("NssTwoBodyOrbit", 1)[-1]], ["source_id", "combination_method", "m1"]
        )
        eclipsing = orbits.loc[orbits["solution_type"].isin(_ECLIPSING), "source_id"].astype(str)
        return new_orbits(orbits, weights, today), velocity_orbits(orbits, today), eclipsing.tolist()

    jobs = census_fetch.archive_jobs(census_fetch._ORBITS)[:limit]
    added = 0
    with ThreadPoolExecutor(workers) as pool:
        for table, velocity, eclipsing in pool.map(part, jobs):
            added += add_stars(db, table, "new orbit", "guess")
            for low, high in pairwise(_BANDS):
                band = velocity[velocity["period"].between(low, high, inclusive="left")]
                added += add_stars(db, band, f"velocity {low:g}-{high:g} d", "guess")
            db.executemany("INSERT OR IGNORE INTO known VALUES (?)", [(s,) for s in eclipsing])
        for table in pool.map(census_fetch.read_eclipses, census_fetch.archive_jobs(census_fetch._ECLIPSES)[:limit]):
            db.executemany("INSERT OR IGNORE INTO known VALUES (?)", [(str(s),) for s in table["source_id"]])
    db.commit()
    print(f"{added} orbits added to the queue")


def prospect(orbit: dict[str, Any], today: float) -> float:
    """Chance to see an eclipse in the TESS data. Zero if no date since the first sector is known well enough."""
    omega = velocity_node(orbit)
    if omega is None:
        return 0.0
    r_host = orbit["radius_gspphot"] or radius(orbit["m1"])
    span = np.array([_TESS_START, today])
    missed = 1.0
    for side in ("front", "behind"):
        event = crossing({**orbit, "omega": omega}, side, r_host)
        if event["chance"] >= _CHANCE:
            dates = len(windows(event, orbit["period"], orbit["period_error"], [(span, span)], 0.0))
            chance = event["chance"]
            if orbit["solution_type"] in _VELOCITY:
                # A small star in front of a giant makes no visible dip.
                depth = min(1.0, (radius(orbit["m2"]) / r_host) ** 2)
                chance = min(1.0, event["reach"] / event["distance"]) * depth / (depth + _SHALLOW)
            missed *= 1 - chance * (1 - _UNSEEN**dates)
    return 1 - missed


def vet(db: sqlite3.Connection, count: int, today: float) -> int:
    """Get the brightness, radius and place of the next stars, and the exact chance of an eclipse.

    One call serves the lane with the fewest stars that are ready.
    """
    short = "SELECT lane, SUM(state = 'ready') AS ready FROM stars GROUP BY lane HAVING SUM(state = 'guess') > 0"
    lane = db.execute(short + " ORDER BY ready LIMIT 1").fetchone()
    if lane is None:
        return 0
    rows = db.execute(
        "SELECT source_id, orbit FROM stars WHERE state = 'guess' AND lane = ? ORDER BY rank DESC LIMIT ?",
        (lane[0], count),
    )
    orbits = {source_id: json.loads(orbit) for source_id, orbit in rows}
    light = census_fetch.photometry(list(orbits), workers=1, absent=0.05)
    light.index = pd.Index(light["source_id"].astype(str))
    for source_id, orbit in orbits.items():
        if db.execute("SELECT 1 FROM known WHERE source_id = ?", (source_id,)).fetchone():
            db.execute("UPDATE stars SET state = 'listed' WHERE source_id = ?", (source_id,))
            continue
        if source_id not in light.index:
            # A few orbits have no row in the main table. They must not hold up the lane.
            db.execute("UPDATE stars SET state = 'failed' WHERE source_id = ?", (source_id,))
            continue
        star = light.loc[source_id]
        orbit["phot_g_mean_mag"] = float(star["phot_g_mean_mag"])
        size = float(star["radius_gspphot"])
        orbit["radius_gspphot"] = size if np.isfinite(size) else None
        if orbit["solution_type"] in _VELOCITY:
            mass = float(star["mass_flame"])
            orbit["ra"], orbit["dec"] = float(star["ra"]), float(star["dec"])
            orbit["m1"] = mass if np.isfinite(mass) else _MASS_UNKNOWN
            orbit["m2"] = float(velocity_mass(orbit, orbit["m1"])[0])
        rank = prospect(orbit, today) if orbit["phot_g_mean_mag"] < _FAINTEST else 0.0
        state = "ready" if rank > 0 else "rejected"
        db.execute(
            "UPDATE stars SET state = ?, rank = ?, orbit = ? WHERE source_id = ?",
            (state, rank, json.dumps(orbit), source_id),
        )
    db.commit()
    return len(orbits)


def places(db: sqlite3.Connection, count: int) -> dict[str, int]:
    """Divide the places of a run between the lanes. A lane that gave more new eclipses lately gets more places."""
    lanes = [lane for (lane,) in db.execute("SELECT DISTINCT lane FROM stars WHERE state = 'ready' ORDER BY lane")]
    rates = {}
    for lane in lanes:
        recent = db.execute(
            "SELECT detail FROM stars LEFT JOIN finds USING (source_id) WHERE lane = ? AND state IN "
            "('done', 'find', 'waiting') AND checked IS NOT NULL ORDER BY checked DESC LIMIT ?",
            (lane, _RECENT),
        ).fetchall()
        new = sum(text is not None and not json.loads(text)["listed"] for (text,) in recent)
        # A lane starts with the rate of 2 in 50, so that a few unlucky stars do not close it.
        rates[lane] = (new + 2) / (len(recent) + 50)
    total = sum(rates.values())
    return {lane: max(1, round(count * rate / total)) for lane, rate in rates.items()}


def next_stars(db: sqlite3.Connection, count: int, today: float) -> list[dict[str, Any]]:
    """The best new stars. One star in five is a star that waits for new TESS data, when one is due."""
    columns = "SELECT orbit, tries FROM stars WHERE state = "
    due = columns + "'waiting' AND checked < ? ORDER BY rank DESC LIMIT ?"
    best = columns + "'ready' AND lane = ? ORDER BY tries, rank DESC LIMIT ?"
    lanes = [db.execute(best, (lane, n)).fetchall() for lane, n in places(db, count).items()]
    # Take one star from each lane in turn, so that the stars that wait take places from all lanes.
    ready = [star for turn in zip_longest(*lanes) for star in turn if star is not None]
    room = max(count // 5, count - len(ready))
    old = db.execute(due, (today - _AGAIN_DAYS, room)).fetchall()
    return [json.loads(orbit) | {"tries": tries} for orbit, tries in [*old, *ready][:count]]


def entries(reply: str) -> list[str]:
    """Names of the tables in a VizieR reply that have a row. VizieR also names each table without a row."""
    found, name, data = [], "", False
    for line in reply.splitlines():
        if line.startswith("#"):
            data = False
            if line.startswith("#Name:"):
                name = line.split(":", 1)[1].strip()
        elif line.startswith("---"):
            data = True
        elif data and line.strip() and name not in found:
            found.append(name)
    return found


def catalogues(orbit: dict[str, Any]) -> list[str]:
    """Catalogues of variable and eclipsing stars that have an entry within 5 arcseconds."""
    query = {
        "-source": ",".join(_CATALOGUES),
        "-c": f"{orbit['ra']:.6f}{orbit['dec']:+.6f}",
        "-c.rs": "5",
        "-out.max": "5",
    }
    reply = requests.get(_VIZIER, params=query, timeout=60)
    reply.raise_for_status()
    silent = [c for c in _CATALOGUES if f"#Name: {c}" not in reply.text]
    if silent:
        # A catalogue that did not answer must not count as a catalogue without the star.
        raise requests.RequestException(f"no answer from {silent}")
    return entries(reply.text)


def record(
    db: sqlite3.Connection, orbit: dict[str, Any], rows: list[dict[str, Any]], curves: Path, today: float
) -> str:
    """Store one search. Returns the new state of the star."""
    source_id = orbit["source_id"]
    shifts = {r["shift"] for r in rows}
    for shift in shifts:
        passed = any(r["passes"] for r in rows if r["shift"] == shift)
        db.execute("INSERT OR REPLACE INTO searches VALUES (?, ?, ?)", (source_id, shift, int(passed)))
    if 0.0 not in shifts:
        return "waiting"
    dips = [r for r in rows if r["passes"] and r["shift"] == 0]
    if not dips:
        return "done"
    best = max(dips, key=lambda r: r["dip_significance"])
    detail = {k: orbit.get(k) for k in ("ra", "dec", "phot_g_mean_mag", "period", "eccentricity", "m1", "m2")}
    detail |= {
        "dip_bjd": best["dip_time"],
        "dip_depth": best["dip_depth"],
        "dip_width_d": best["dip_width"],
        "dip_significance": best["dip_significance"],
        "predicted_bjd": best["predicted"],
        "epoch_error_d": best["epoch_error"],
        "dips": sum(r["dips"] for r in dips),
        "sides": len(dips),
        "listed": None,
        "pixels": None,
    }
    db.execute("INSERT OR REPLACE INTO finds VALUES (?, ?, ?)", (source_id, today, json.dumps(detail)))
    return "find"


def examine(db: sqlite3.Connection, curves: Path) -> None:
    """Look up each find in the catalogues and test its pixels. A step that fails is tried again in the next run."""
    for source_id, text in db.execute("SELECT source_id, detail FROM finds").fetchall():
        detail = json.loads(text)
        if detail["listed"] is not None and detail["pixels"] is not None:
            continue
        if detail["listed"] is None:
            try:
                listed = catalogues(detail)
                if db.execute("SELECT 1 FROM known WHERE source_id = ?", (source_id,)).fetchone():
                    listed.append("Gaia DR4 eclipsing binaries")
                detail["listed"] = listed
            except requests.RequestException as error:
                print(f"{source_id}: catalogues not available: {error!r}")
        if detail["pixels"] is None:
            images = curves.parent / "images"
            images.mkdir(exist_ok=True)
            try:
                test = eclipse_pixels.check(({**detail, "source_id": source_id}, curves / f"{source_id}.npz", images))
                detail["pixels"], detail["offset_px"] = test["verdict"], test.get("offset_px")
            except (requests.RequestException, OSError) as error:
                print(f"{source_id}: images not available: {error!r}")
            except ValueError as error:
                detail["pixels"] = f"not possible: {error}"
            for image in images.glob(f"{source_id}-*.fits"):
                image.unlink()
        db.execute("UPDATE finds SET detail = ? WHERE source_id = ?", (json.dumps(detail), source_id))
        db.commit()


def record_triple(db: sqlite3.Connection, orbit: dict[str, Any], path: Path, today: float) -> bool:
    """Look for a close pair with a third star. The rule for eclipses rejects such a star, because it has other dips."""
    best = triple_eclipses.third_star(triple_eclipses.scan_star((orbit, path)))
    if best is None:
        return False
    detail = {k: orbit.get(k) for k in ("source_id", "ra", "dec", "phot_g_mean_mag", "period")} | best
    detail |= {"listed": None, "places": None}
    db.execute("INSERT OR REPLACE INTO triples VALUES (?, ?, ?)", (orbit["source_id"], today, json.dumps(detail)))
    return True


def examine_triples(db: sqlite3.Connection, curves: Path) -> None:
    """Test which star makes the dips of the pair and of the third star. Most candidates fail here."""
    for source_id, text in db.execute("SELECT source_id, detail FROM triples").fetchall():
        detail = json.loads(text)
        if detail["places"] is not None and detail["listed"] is not None:
            continue
        images = curves.parent / "images"
        images.mkdir(exist_ok=True)
        try:
            detail["listed"] = catalogues(detail)
            detail["places"] = triple_eclipses.places(detail, detail, curves / f"{source_id}.npz", images)
        except (requests.RequestException, OSError) as error:
            print(f"{source_id}: triple star not tested: {error!r:.100}")
        except ValueError as error:
            detail["places"] = {"outer": f"not possible: {error}", "pair": ""}
        for image in images.glob(f"{source_id}-*.fits"):
            image.unlink()
        db.execute("UPDATE triples SET detail = ? WHERE source_id = ?", (json.dumps(detail), source_id))
        db.commit()


def confirm(db: sqlite3.Connection) -> None:
    """Look for more eclipses of one unlisted find in ZTF. The archive is slow, so each run takes one star.

    The star with the fewest tries is first, so a star that always fails does not hold up the others.
    """
    table = unlisted(finds(db))
    if table.empty:
        return
    details = {row["source_id"]: row for row in table.to_dict("records") if ztf_check.visible(row)}
    stored = {s: json.loads(d) for s, d in db.execute("SELECT source_id, detail FROM finds") if s in details}
    queue = [s for s, d in stored.items() if "ztf" not in d]
    if not queue:
        return
    source_id = min(queue, key=lambda s: stored[s].get("ztf_tries", 0))
    detail = stored[source_id]
    orbit = json.loads(db.execute("SELECT orbit FROM stars WHERE source_id = ?", (source_id,)).fetchone()[0])
    try:
        light = ztf_check.fetch(detail["ra"], detail["dec"])
        detail["ztf"] = ztf_check.repeats(
            light["hjd"].to_numpy(),
            light["fainter"].to_numpy(),
            detail["dip_bjd"],
            detail["period"],
            orbit["period_error"],
            detail["dip_depth"],
            1.5 * detail["dip_width_d"],
        )
        print(f"{source_id}: ZTF {detail['ztf']['verdict']}")
    except requests.RequestException as error:
        detail["ztf_tries"] = detail.get("ztf_tries", 0) + 1
        print(f"{source_id}: ZTF not available: {error!r:.100}")
    db.execute("UPDATE finds SET detail = ? WHERE source_id = ?", (json.dumps(detail), source_id))
    db.commit()


def run(db: sqlite3.Connection, folder: Path, count: int, vet_count: int, workers: int, today: float) -> None:
    started = time.time()
    curves = folder / "curves"
    curves.mkdir(exist_ok=True)
    notes = []
    lanes = "SELECT 1 FROM stars GROUP BY lane HAVING SUM(state = 'guess') > 0 AND SUM(state = 'ready') < ? LIMIT 1"
    if db.execute(lanes, (5 * count,)).fetchone():
        try:
            vet(db, vet_count, today)
        except (requests.RequestException, RuntimeError, ValueError) as error:
            notes.append(f"Gaia archive not available: {error!r:.80}")
    batch = next_stars(db, count, today)

    def fetch(orbit: dict[str, Any]) -> dict[str, Any] | None:
        try:
            return tess_fetch.fetch_star(orbit, curves, 40, 1800.0)
        except (requests.RequestException, OSError, ValueError) as error:
            print(f"{orbit['source_id']}: {error!r}")
            return None

    searched = found = 0
    failed = []
    with ThreadPoolExecutor(workers) as pool:
        for orbit, reply in zip(batch, pool.map(fetch, batch), strict=True):
            source_id = orbit["source_id"]
            path = curves / f"{source_id}.npz"
            if reply is None:
                failed.append(orbit)
                continue
            rows = survey_star((orbit, path)) if path.exists() else []
            state = record(db, orbit, rows, curves, today)
            triple = path.exists() and record_triple(db, orbit, path, today)
            db.execute(
                "UPDATE stars SET state = ?, sectors = ?, checked = ?, tries = 0 WHERE source_id = ?",
                (state, reply["sectors"], today, source_id),
            )
            db.commit()
            searched += 1
            found += state == "find"
            if state != "find" and not triple:
                path.unlink(missing_ok=True)
    if failed:
        notes.append(f"{len(failed)} stars not fetched")
    # When most stars fail, the archive is down. That must not remove good stars from the queue.
    if 2 * len(failed) <= len(batch):
        for orbit in failed:
            given_up = "failed" if orbit["tries"] + 1 >= _TRIES else None
            db.execute(
                "UPDATE stars SET tries = tries + 1, state = COALESCE(?, state) WHERE source_id = ?",
                (given_up, orbit["source_id"]),
            )
        db.commit()
    examine(db, curves)
    examine_triples(db, curves)
    note = "; ".join(notes)
    db.execute("INSERT INTO runs VALUES (?, ?, ?, ?, ?)", (started, time.time() - started, searched, found, note))
    db.commit()
    print(f"{searched} stars searched, {found} finds. {note}")
    confirm(db)
    if batch and len(failed) == len(batch):
        raise SystemExit("No star could be fetched.")


def finds(db: sqlite3.Connection) -> pd.DataFrame:
    rows = [
        {"source_id": s, **json.loads(d)} for s, d in db.execute("SELECT source_id, detail FROM finds ORDER BY found")
    ]
    return pd.DataFrame(rows)


def unlisted(table: pd.DataFrame) -> pd.DataFrame:
    """Finds on the correct star that are in no catalogue that we search."""
    if table.empty:
        return table
    return table[table["listed"].map(lambda x: x == []) & (table["pixels"] == "target")]


def draw(db: sqlite3.Connection, curves: Path, count: int) -> str:
    """The light curves of the newest unlisted finds, for a person to look at."""
    table = unlisted(finds(db)).tail(count).rename(columns={"period": "period_d"})
    return sheet([(row, load_raw(curves / f"{row['source_id']}.npz")) for row in table.to_dict("records")])


def status(db: sqlite3.Connection) -> None:
    print("Queue")
    for lane, state, n in db.execute(
        "SELECT lane, state, COUNT(*) FROM stars GROUP BY lane, state ORDER BY lane, state"
    ):
        print(f"  {lane:10} {state:9} {n:8,}")
    counts = dict(db.execute("SELECT shift, SUM(passed) FROM searches GROUP BY shift"))
    on_time = db.execute("SELECT COUNT(*) FROM searches WHERE shift = 0").fetchone()[0]
    wrong = sum(counts.get(s, 0) for s in _SHIFTS[1:]) / len(_SHIFTS[1:])
    print(f"Stars with data on a predicted date: {on_time:,}")
    print(f"Eclipses on the predicted date: {counts.get(0.0, 0)}. On wrong dates: {wrong:.1f}")
    print("Places in a run of 100: " + ", ".join(f"{lane} {n}" for lane, n in places(db, 100).items()))
    table = finds(db)
    if len(table):
        clean = unlisted(table)
        print(f"Finds: {len(table)}. On the correct star and in no catalogue that we search: {len(clean)}")
        again = [z for z in clean.get("ztf", pd.Series(dtype=object)) if isinstance(z, dict)]
        seen = sum(z["verdict"] == "seen again" for z in again)
        print(
            f"Eclipses seen again by ZTF: {seen} of {sum(z['verdict'] != 'not possible' for z in again)} tested stars"
        )
        for row in clean.tail(10).itertuples():
            print(
                f"  {row.source_id:>19}  G {row.phot_g_mean_mag:4.1f}  P {row.period:7.1f} d  dip {row.dip_depth:5.1%}"
            )
    print("Triple star candidates with all tested dips on the star")
    for text, *_ in db.execute("SELECT detail FROM triples ORDER BY found"):
        row = json.loads(text)
        if row["places"] and triple_eclipses.on_star(row["places"]):
            print(
                f"  {row['source_id']:>19}  G {row['phot_g_mean_mag']:4.1f}  pair {row['inner_period']:.2f} d  "
                f"third star {row['period']:.1f} d  listed in {row['listed']}"
            )
    print("Last runs (UTC)")
    for started, seconds, searched, found, note in db.execute("SELECT * FROM runs ORDER BY started DESC LIMIT 5"):
        when = time.strftime("%Y-%m-%d %H:%M", time.gmtime(started))
        print(f"  {when}  {seconds:4.0f} s  {searched} stars  {found} finds  {note}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--folder", type=Path, default=Path("data/drip"))
    commands = parser.add_subparsers(dest="command", required=True)
    filler = commands.add_parser("fill", help="Queue the orbits of the Gaia archive. Needs pyarrow")
    filler.add_argument("--workers", type=int, default=8)
    filler.add_argument("--limit", type=int, help="Read only this many archive files")
    waiter = commands.add_parser("wait", help="Queue census stars that had no TESS data on a predicted date")
    waiter.add_argument("--orbits", type=Path, required=True)
    waiter.add_argument("--searched", type=Path, required=True, help="Table from predicted_eclipses.py")
    runner = commands.add_parser("run", help="Search the next stars")
    runner.add_argument("--stars", type=int, default=100)
    runner.add_argument("--vet", type=int, default=1000, help="Stars to look up in the Gaia archive")
    runner.add_argument("--workers", type=int, default=3)
    commands.add_parser("status", help="Show the progress")
    drawer = commands.add_parser("draw", help="Draw the light curves of the newest unlisted finds")
    drawer.add_argument("--stars", type=int, default=40)
    drawer.add_argument("--out", type=Path, required=True)
    exporter = commands.add_parser("export", help="Write the finds to a CSV file")
    exporter.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    db = connect(args.folder / "drip.db")
    today = time.time() / 86400 + 2440587.5
    if args.command == "status":
        status(db)
        return
    if args.command == "export":
        finds(db).to_csv(args.out, index=False)
        return
    if args.command == "draw":
        args.out.write_text(draw(db, args.folder / "curves", args.stars), encoding="utf-8")
        return
    with open(args.folder / "lock", "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit("Another run is active.") from None
        if args.command == "fill":
            fill(db, today, args.workers, args.limit)
        elif args.command == "wait":
            text = {"source_id": str}
            stars = pd.read_csv(args.orbits, dtype=text)
            rows = pd.read_csv(args.searched, dtype=text, usecols=["source_id", "shift"])
            on_time = set(rows.loc[rows["shift"] == 0, "source_id"])
            stars["rank"] = stars["chance"]
            seen = stars["source_id"].isin(on_time)
            print(add_stars(db, stars[~seen], "census", "waiting", today), "stars wait for new data")
        else:
            run(db, args.folder, args.stars, args.vet, args.workers, today)


if __name__ == "__main__":
    main()
