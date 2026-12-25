# Finding candidate orbits in Gaia velocity and position measurements

**Give the first ten fits to stars with moderate astrometric excess noise and strong radial velocity variation.** Check prior Gaia orbits before downloading observations. In the second sample, this order found four candidates that predicted later sky positions well. Sorting by velocity variation alone found two at the same cost. Both orders found four by fit 14.

The search tested 49 fresh targets. **No target passed full verification.** The two strongest leads for spectroscopy are HD 338428 and HD 337066. The public catalog and the submission bundle have not changed.

## Which targets to fit first

Start with the existing `hunt_unmodeled_rv_astro` query. Require at least 20 radial velocity (RV) transits. Keep the existing cuts, including RV renormalised goodness of fit above 15, RUWE above 1.6, parallax above 2 mas and G brighter than 11.5. RUWE measures the quality of the single-star astrometric fit.

Use the moderate range from the [existing priority rule](../../starnoodle/sources/priority.py) as the first sort key. The range is RUWE 1.5–4.0 and astrometric excess noise 0.15–0.50 mas, both inclusive. Within each group, sort by descending RV goodness of fit. Keep targets outside the range for comparison. Several large excursions cover too little of a cycle to constrain the period.

| Sample | Targets | Primary passes | Passed all three prediction blocks |
| --- | ---: | ---: | ---: |
| Pilot and wave 1, preferred | 15 | 11 | 7 |
| Pilot and wave 1, remaining | 10 | 2 | 0 |
| Wave 2, preferred | 14 | 10 | 4 |
| Wave 2, remaining | 10 | 0 | 0 |
| **Total** | **49** | **23** | **11** |

We chose the ranking after examining the first sample. We recorded the second ranking before downloading its epochs. We fitted all 24 targets in wave 2. The budget comparison below uses prefixes of the two orders on those same targets. The ten-fit cutoff is exploratory. The rates apply to these selected stars only.

| Wave 2 order | Fits | Primary passes | Prediction passes |
| --- | ---: | ---: | ---: |
| RV goodness of fit | 10 | 4 | 2 |
| Preferred range first | 10 | 9 | 4 |
| RV goodness of fit | 14 | 7 | 4 |
| Preferred range first | 14 | 10 | 4 |

The primary screen retained 19 joint fits and four orbits with an acceleration term. It rejected 23 fits. Three more fits failed numerically. All three count in the denominators. The prediction check refits the orbit and an acceleration model on earlier observations. A pass requires better log scores in all three later time blocks and lower pooled position error. Eight results were mixed and four failed. Only primary passes received the prediction check.

## Two leads for independent spectroscopy

Both stars passed the three prediction blocks and the separate astrometry screen. The primary search completed its alternative starts. All 12 RV starts converged on the fixed set of valid RV observations. Neither star had an additional warning beyond the sampling and dilution issues below. These criteria describe the follow-up choice. They do not change a verification decision.

| SIMBAD counterpart | Gaia DR4 source ID | Position only (d) | RV only (d) | Joint (d) | Held-out RMS, orbit / acceleration (mas) |
| --- | --- | ---: | ---: | ---: | ---: |
| HD 338428 | `2022873697473798016` | 104.210 | 104.300 | 104.231 | 0.048 / 1.158 |
| HD 337066 | `4538180715478814336` | 353.758 | 354.422 | 353.731 | 0.061 / 0.798 |

Start with **HD 338428**. The joint fit uses 158 astrometric transits and 33 RVs. The best RV-only fit gives a velocity semiamplitude of 19.10 km/s. The joint fit gives 15.77 km/s. Measure velocities at several phases and check for a second set of spectral lines. For **HD 337066**, test the proximity to one year and the amplitude difference of 17.21 versus 14.30 km/s. Both RV-only fits reach the lower jitter bound. The two channels share Gaia observations and cannot provide independent confirmation.

HD 183613 also passed the prediction test. SIMBAD already classifies the positional counterpart as an eclipsing binary. The [identifier and reference queries](references.json) cover HD 338428, HD 337066 and HD 167986. A reference title, a positional association or an empty orbit search cannot establish priority. A comprehensive literature search and independent observations remain open.

## Why no candidate qualified

Verification returned 20 failures and three warnings. All 23 candidates lack the SB1 dilution ratio needed by the dark-companion check. All 19 joint fits returned effective sample size (ESS) zero under the default 1,200-step calculation. The autocorrelation diagnostic could not establish adequate mixing.

We repeated each joint posterior calculation with the exact fitted observations, 32 walkers, 10,000 steps, 2,000 discarded steps and seeds 1 and 2. Both runs reached ESS 50 for 15 of 19 targets. The two median periods for HD 338428 were 104.2305 and 104.2309 days. The corresponding periods for HD 337066 were 353.7228 and 353.7279 days. These are local calculations around the fitted orbit. They cannot rule out separate modes. [The longer runs](sampling.csv) remain separate from the default decisions. No threshold changed.

## Scope and reproduction

The pilot tested 12 ranges starting at multiples of 550 × 10¹⁵ source IDs, each 5 × 10¹⁵ wide. It required 25 RV transits and an IPD harmonic amplitude below 0.05 when available. It supplied one target. Waves 1 and 2 used the ranges in [scout.py](../../scripts/scout.py), with 20 RV transits and the existing 0.08 IPD cut. Each wave requested up to 80 rows per slice and kept at most 40 candidates after the initial exclusions. The pilot and wave 1 excluded 200 local targets and the cached benchmarks. Wave 2 also excluded the first sample and all benchmark IDs. The archive does not guarantee complete coverage with bounded queries.

The [Gaia search receipts](priors.json) cover 57 sources after the initial DR4 exclusions. The [DR3 neighbourhood](https://gaia.aip.de/metadata/gaiadr4/dr3_neighbourhood/) gave one unique probable match per source. Six systems had a [DR3 orbit](https://gaia.aip.de/metadata/gaiadr3/nss_two_body_orbit/). Two had orbits in the [DR4 supplement](https://gaia.aip.de/metadata/gaiadr4/nss_two_body_orbit_supp/). None appeared in the [DR4 main orbit table](https://gaia.aip.de/metadata/gaiadr4/nss_two_body_orbit/). We excluded all eight before fitting. No primary pass matched SB9 within 10 arcseconds. The multiwavelength search used the IDIA VizieR mirror and the [APOGEE DR17 catalog](https://vizier.cds.unistra.fr/cgi-bin/VizieR-3?-source=III%2F286). SIMBAD names came from a 3-arcsecond search. Positional matches require review.

DataLink reset the control request. We used HTTP range requests to read the Gaia DR4 golden sample and single-source RV Parquet products. Both CSVs for control source `2019208922116329856` matched the earlier cached files byte for byte. [Epoch records](epochs.csv) list the archive files, zero-based row groups, transit counts and SHA-256 digests of the extracted CSVs.

Run the following from the repository root after setup. The validator recounts the [manifest](manifest.csv) and [screening results](screening.csv) offline. It does not repeat the fits. Preserve source IDs as decimal strings when importing the tables.

```sh
uv run --no-sync python results/scout-2026-12-14/validate.py
```

For another wave, choose a new directory. Include each previous database with a separate `--db`. Use the second database below when the local 49-target run is present. The scout opens those catalogs read-only and writes a separate selection. A failed prior query stops the download list. Ambiguous matches stay in the audit. Omit `--limit` to keep the comparison group.

```sh
run=data/scout-wave-3
uv run --no-sync python -m scripts.scout --wave 3 --limit 10 \
  --db data/discoveries.db --db data/scout-2026-12-14/scout.db --out "$run"
uv run --no-sync --with pyarrow==26.0.1 python -m scripts.scout_epochs "$run"
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 uv run --no-sync python -m starnoodle.cli \
  --db "$run/scout.db" --ingest "hunt_unmodeled_rv_astro:$run" \
  --screen --sample-posteriors --score-rv-modes --workers 4 --json-out "$run/screened.json"
```

The bulk reader downloads selected column chunks and can transfer many megabytes per star. It validates both products and resumes from intact files. Run the ingest step only after both products finish. To replay the original screen, start with a new directory and copy the recorded `manifest.csv` into it in place of the scout command. Run the [verification workflow](../../README.md#verification-and-writing) with matching external data before interpreting a screening pass.

This work used data from the ESA Gaia mission processed by DPAC, and the SIMBAD and VizieR services operated at CDS, Strasbourg.
