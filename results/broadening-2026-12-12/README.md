# Broadening discovery run on 12 December 2026

This run repairs the four broadened Gaia DR4 TAP target queries, harvests 66 fresh targets across those four niches, fits all 66 targets with the exact-observation solver, and audits every passing candidate against prior catalogs. Twelve candidates pass primary screening (`BH-039` through `BH-050`). Six of the twelve are blind recoveries or 3D upgrades of Gaia DR3 non-single-star orbits that Gaia DR4 NSS dropped. Six have no prior orbit in the checked Gaia DR4, Gaia DR3, SIMBAD, or SB9 catalogs. Every candidate remains unconfirmed pending independent spectroscopy or photometry.

The work branches from commit `7b27a34`. The main catalog (`results/discoveries.json`), orbit plots (`results/plots/`), paper bundle (`results/paper/`), and submission bundle (`results/submission/`) now reflect all 167 screened targets, 50 passing candidates (`BH-001` through `BH-050`), and 65 sources with competing RV-mode rankings (`0` errors).

## Code fixes to broadened TAP queries

Before this run, all four broadened niche queries in `starnoodle/sources/gaia_tap.py` failed with ESA TAP HTTP 400 timeouts because each query scanned the full 2.8-billion-row `gaiadr4.gaia_source` table without an indexed `source_id` partition. In addition, `query_wd_companion_candidates` lacked a SQL color-magnitude cut, `verify_unmodeled_batch` sent unbounded `IN (...)` clauses, `_attach_ap_xp_params` renamed overlapping `teff_gspphot` columns to `_x`/`_y`, and `starnoodle/cli.py` omitted three broadened niches from `--fetch-hunt`.

This change applies five targeted fixes:

1. Add `_query_sliced_gaia_source` over 12 evenly spaced indexed `source_id BETWEEN` slices (`2.5e17` width, concurrency capped at 4 for ESA's 5-job limit, tolerating partial slice errors).
2. Move `visibility_periods_used`, IPD harmonic amplitude, `exclude_source_ids`, and overflow-safe SQL color-magnitude filters (`parallax > 100.0 * POWER(10.0, ...)`) into all four broadened TAP queries.
3. Chunk `verify_unmodeled_batch` into batches of 200 source IDs and coalesce overlapping columns in `_attach_ap_xp_params`.
4. Expose every `NICHE_REGISTRY` key in `--fetch-hunt` (`starnoodle/cli.py`).
5. Enable epoch RV fetching for `hunt_metal_poor_giant` and `hunt_unmodeled_rv_astro` in `fetch_and_hunt` (`starnoodle/hunt.py`).

## Epoch harvest via ESA Gaia DR4 CDN

ESA DataLink (`gea.esac.esa.int/data-server/data`) returned HTTP 502 errors and timeouts during this run. We fetched epoch astrometry and epoch radial velocities via HTTP Range reads from ESA's official Gaia DR4 CDN VOParquet repository (`Golden_sample/EpochAstrometryGoldenSample/` for `G < 16` astrometry and `Spectroscopy/RvsEpochParametersSingle/` for radial velocities).

A control check on benchmark `Gaia-4` (`1457486023639239296`) recovered all 824/824 CCD rows and 63/63 RV rows and reproduced the DataLink orbit to six significant digits (`P = 579.893773 d` vs `579.893698 d`, `e = 0.431674` vs `0.431671`, `a0 = 0.263898 mas` vs `0.263898 mas`). Re-fetching the seven 11 December baseline passes (`BH-032` through `BH-038`) through the CDN reproduced every designation, tier, fit mode, and verification verdict with 6th-to-8th significant-digit orbital agreement.

We harvested 66 fresh broadened targets across two waves with zero overlap against the 134 catalog targets or 8 benchmarks: 66/66 epoch astrometry files and 43/43 available epoch RV files downloaded cleanly. Every file's row count, HEALPix region, Parquet URL, and SHA-256 digest is recorded in [screening.csv](screening.csv).

## Per-niche screening yields

| Niche | Screened | With RV | Passed | Tiers | Max rejected `dBIC_single` | Summary |
| --- | ---: | ---: | ---: | --- | ---: | --- |
| `hunt_unmodeled_rv_astro` | 15 | 15 | 10 | 3 GOLD, 6 VERIFIED, 1 PROVISIONAL | 646.6 | High yield (`66.7%`). Two rejects (`1572059224062678528`, `4780051936183062528`) have strong `P > 4900 d` signals cut by `n_cycles < 0.4`. |
| `hunt_metal_poor_giant` | 15 | 12 | 2 | 2 VERIFIED | 451.0 | First passes in this niche, but both carry major caveats (`BH-047` is a B1Iab supergiant; `BH-049` fails 1-yr alias check). One near-miss (`1497343251426514560`, `P = 1034.2 d`, `dBIC_jerk = 449.2`) fails `tuwe_orbit = 3.48 > 3.0`. |
| `hunt_wd_companion` | 18 | 0 | 0 | — | 23.4 | Honest null across `G = 12.29–15.94`, `RUWE = 1.08–2.06`. Gaia DR4 NSS already modeled most bright high-RUWE white dwarfs; remaining sources show noise or `e = 0.99` boundary fits. |
| `hunt_mdwarf_planet` | 18 | 16 | 0 | — | 489.9 | Honest null across nearby M dwarfs (`d < 40 pc`). Strong signals exist (e.g., `2028065934962125184` at `d = 10.7 pc`, `dBIC_single = 489.9`; `1584088431025057792`, `dBIC_single = 201.5`), but their periods exceed the 5.5-year DR4 baseline so 7p acceleration or 9p jerk nulls already fit them (`dBIC_accel` or `dBIC_jerk < 0`). |
| **Total** | **66** | **43** | **12** | **3 GOLD, 8 VERIFIED, 1 PROVISIONAL** | — | Catalog grows from 101 to 167 screened and from 38 to 50 passed (`BH-001`–`BH-050`). |

## Prior-catalog audit of `BH-039` through `BH-050`

We audited all twelve passing candidates against 11 Gaia DR4 tables, `gaiadr4.dr3_neighbourhood`, all four Gaia DR3 NSS tables (`nss_solution_type`), SIMBAD cone searches, and six VizieR catalogs (SB9, WDS, TESS EB, ASAS-SN, DR3 EB, and Gentile Fusillo et al. 2021 WD). Because CDS Strasbourg (`cds.unistra.fr`) was offline and CfA timed out, VizieR queries ran against the official IDIA mirror (`https://vizier.idia.ac.za/viz-bin/asu-tsv`). All 11 DR4 tables, all 4 DR3 NSS tables, all 12 SIMBAD searches, and all 72 VizieR queries returned `COMPLETE` with zero errors. Full responses appear in [prior-audit.json](prior-audit.json) and [dr3-neighbourhood.csv](dr3-neighbourhood.csv).

Every target retains the same numeric `source_id` between Gaia DR3 and DR4 (`<= 0.86 mas`). Zero targets appear in any of the 11 checked Gaia DR4 NSS, black-hole, exoplanet, compact-companion, or eclipsing-binary tables. None of the 66 broadened targets appear in `gaiadr4.vari_eclipsing_binary`.

### Group A: Six new orbital leads (no DR4 NSS, DR3 NSS, or SB9 orbit)

| Desig. | Gaia DR4 `source_id` | SIMBAD ID (type) | Mode / Tier | `P` (d) | `e` | `a0` (mas) | `K1` (km/s) | `M1` / `M2` (`Msun`) | `dBIC_jerk` / `rv_dBIC` | LOTO / ESS | 10-pillar status | Notes |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `BH-048` | `2572477297664367360` | TYC 622-1301-1 (`PM*`) | joint / VERIFIED | `110.030 ± 0.091` | `0.771 ± 0.020` | `0.793 ± 0.022` | `26.64` | `1.69 / 0.79` | `155.6 / 72.7` | `1.32s / 81.4` | WARN (9P/0W/0F/1U) | Top new lead. Zero warnings or failures among tested checks (`nbref = 1`). |
| `BH-045` | `5383818303849948544` | HD 99409 (`*`, G6II/III) | triple / VERIFIED | `39.798 ± 0.029` | `0.112 ± 0.105` | `0.290 ± 0.016` | — | `1.81 / 0.70` | `225.5 / —` | `1.08s / 1208.1` | WARN (7P/1W/0F/2U) | Hierarchical triple lead (14p orbit + outer accel). Independent `--rv-only` check on 62 Gaia RVs recovers `P = 39.795 ± 0.006 d`, `e = 0.040 ± 0.011`, `K1 = 19.92 ± 0.21 km/s`, `rv_dBIC = 311.6`, `alias_dBIC = 282.6`. eRASS1 X-ray warning. |
| `BH-042` | `3044496711763420288` | HD 54621 (`*`, G6V) | joint / VERIFIED | `362.919 ± 0.216` | `0.652 ± 0.008` | `1.751 ± 0.017` | `12.68` | `1.90 / 0.87` | `698.5 / 285.3` | `0.47s / 81.7` | WARN (7P/2W/0F/1U) | Near 1-year period triggers alias and PSF warnings, but high eccentricity (`e = 0.652`) and strong RV support (`rv_dBIC = 285.3`) disfavor a circular parallax alias. |
| `BH-043` | `3559055818409932800` | BD-16 3194 (`PM*`) | joint / VERIFIED | `96.834 ± 0.010` | `0.357 ± 0.007` | `1.970 ± 0.011` | `15.95` | `0.83 / 0.37` | `477.5 / 184.5` | `1.04s / 84.9` | WARN (7P/2W/0F/1U) | WDS `11087-1732` (`UC 2088`) lists a `16.7"` visual companion, making this a hierarchical triple candidate. PSF and eRASS1 X-ray warnings. |
| `BH-047` | `2061024551888440064` | HD 194153 (`s*b`, B1Iab) | joint / VERIFIED | `1286.9 ± 18.5` | `0.055 ± 0.044` | `0.784 ± 0.017` | `12.23` | `3.76 / 2.01` | `166.2 / 28.5` | `0.75s / 75.1` | WARN (6P/3W/0F/1U) | **Supergiant caveat**: SIMBAD classifies HD 194153 as a B1Iab blue supergiant (`nbref = 42`), not a metal-poor halo giant. Gaia `[M/H] = -3.91` reflects reddened hot-star misclassification. Catalog mass estimates are unreliable; wind or pulsation variability must be tested. |
| `BH-049` | `2167341760020320128` | TYC 3583-690-1 (`*`) | joint / VERIFIED | `365.614 ± 0.573` | `0.302 ± 0.031` | `0.423 ± 0.013` | `6.49` | `2.18 / 0.99` | `374.5 / 1.7` | `0.85s / 78.4` | **FAIL** (6P/2W/1F/1U) | **Rejected by verification** (`cmd_and_degeneracy` FAIL): period sits `0.1%` from 1 year with strong parallax-orbit correlation and weak RV support (`rv_dBIC = 1.7`). |

### Group B: Six blind recoveries and 3D upgrades of Gaia DR3 NSS orbits

Gaia DR4 NSS dropped all six systems below (`0` rows across all 11 checked DR4 tables). Our pipeline recovered all six blindly with period agreement of `0.1–0.6%` against Gaia DR3 `nss_two_body_orbit`, and upgraded three DR3 spectroscopic-only (`SB1`) orbits to full 3D astrometry+RV orbits.

| Desig. | Gaia DR4 `source_id` | SIMBAD ID | DR3 NSS type | DR3 `P` (d) / `e` | This work `P` (d) / `e` | `a0` (mas) / `i` (deg) | `K1` (km/s) | 10-pillar status | Notes |
| --- | --- | --- | --- | --- | --- | --- | ---: | --- | --- |
| `BH-039` | `2019208922116329856` | HD 344394 | `AstroSpectroSB1` | `132.33 / 0.253` | `132.25 / 0.243` | `0.888 / 48.7` | `13.04` | WARN (9P/0W/0F/1U) | Clean DR3 recovery (GOLD). |
| `BH-040` | `3044593881103275392` | HD 54859 | `SB1` | `363.08 / 0.031` | `362.38 / 0.039` | `1.000 / 128.6` | `9.94` | WARN (7P/2W/0F/1U) | 3D upgrade of DR3 SB1 (GOLD); near-1-yr alias and PSF warnings. |
| `BH-041` | `2072349281162946176` | HD 189280 | `AstroSpectroSB1` | `150.41 / 0.309` | `150.62 / 0.303` | `0.401 / 140.1` | `4.86` | WARN (9P/0W/0F/1U) | Clean DR3 recovery (GOLD). |
| `BH-044` | `3019496566120733568` | HD 40351 | `SB1` | `226.27 / 0.577` | `226.49 / 0.570` | `0.783 / 75.3` | `11.87` | WARN (8P/1W/0F/1U) | 3D upgrade of DR3 SB1 (VERIFIED); eRASS1 X-ray warning. |
| `BH-046` | `3090447639143533952` | HD 69608 | `SB1` | `439.21 / 0.147` | `436.64 / 0.141` | `1.006 / 27.3` | `4.42` | WARN (9P/0W/0F/1U) | 3D upgrade of DR3 SB1 (VERIFIED). |
| `BH-050` | `5383315827036173696` | CD-41 6462 | `AstroSpectroSB1` | `142.20 / 0.928` | `142.02 / 0.936` | `1.485 / 84.1` | `44.48` | **FAIL** (8P/0W/1F/1U) | High-eccentricity DR3 recovery (`e = 0.936`); fails LOTO stability (`4.78s`) due to sparse periastron sampling. |

## Verification, eclipse scoring, and submission exclusion accounting

Across all 50 passed catalog entries (`BH-001` through `BH-050`), ten-pillar verification returns `6 PASS`, `31 WARN`, and `13 FAIL`. Every `BH-039` through `BH-050` candidate has `dark_companion_exclusion = UNAVAILABLE` because none has a Gaia DR4 SB1 dilution ratio. Under the strict publication gate in `starnoodle/export.py`, `UNAVAILABLE` checks mark verification coverage `INCOMPLETE` and exclude the candidate from `results/submission/catalog_publishable.ecsv`.

As a result, `results/submission/` holds 12 strictly publishable SB1-dilution-covered systems and 38 transparently excluded systems (`results/submission/excluded_systems.json`), including all twelve new candidates from this run (`BH-049` and `BH-050` carry explicit check failures in addition to `incomplete_verification_coverage`). All 50 vetted candidates appear in `results/discoveries.json`, `results/discoveries.md`, `results/plots/`, `results/paper/`, and the web portal. Eclipse-motion scoring covers all 200 catalog targets (`5 scored`, `194 excluded`, `1 error`), and competing RV-mode scoring covers all 200 targets (`65 scored`, `135 excluded`, `0 errors`).

## Verification commands

Run the offline artifact check from the repository root:

```sh
python3 results/broadening-2026-12-12/validate.py
```

Run the independent pure-RV check on `BH-045` (requires local `data/raw/`):

```sh
.venv/bin/python -m starnoodle.cli --rv-only data/raw/hunt_unmodeled_rv_astro/5383818303849948544.epoch_rv.csv --json
```
