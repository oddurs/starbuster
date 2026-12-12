# RV alternatives under sparse sampling

**One extra deletion reverses the two leading periods for TYC 3143-2169-1.** The blind search finds the previously reported 8.044-day and 93.640-day alternatives in the same 20 observations. Neither is a unique period measurement.

## Gaia DR4 2077494755035436416

All 27 velocities have valid RV flags. The [original analysis](../creative-2026-12-12/residuals/README.md) found that both positive velocities had flags for blending. We matched the [Gaia status bits](https://gea.esac.esa.int/archive/documentation/GDR4/Gaia_archive/chap_datamodel/sec_dm_spectroscopy/ssec_dm_rvs_epoch_parameters_single.html) to exact transit IDs. We repeated the same search independently on each subset. No period seeds came from the earlier fits.

| Selection | Visits | Best period (d) | Next period (d) | BIC gap | Failed starts of 12 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Valid RVs | 27 | 94.1133 | 17.1251 | 21.621 | 1 |
| Remove bit 56 | 21 | 93.9240 | 4.5458 | 12.331 | 2 |
| Remove bits 55 and 56 | 20 | 93.6399 | 8.0443 | 0.175 | 0 |
| Also require zero outlier status | 19 | 8.0445 | 93.5938 | 1.117 | 1 |

Six transits carry bit 56 for deblending. One carries bit 55 for reblending. Transit 88650318457356382 passes both filters but has outlier status 3. Removing that transit changes the ranking. Compare BIC values only within a row. The [record](tyc3143.json) includes flag membership, masks, local fits and failures. Independent spectroscopy at times when the two models disagree would test the alternatives.

## Paired experiment

[The Joker](https://arxiv.org/abs/1610.07602) demonstrates how observing times and uncertainties can leave several distinct radial velocity solutions. The [APOGEE DR14 study](https://arxiv.org/abs/1804.04662) distinguishes evidence for a companion from identification of its orbit. We tested whether the injected period appears in the finite set of local solutions, even when another period ranks first. The solver uses likelihood optimization. It does not run The Joker or compute posterior weights.

The [frozen plan](calibration-plan.json) uses the 18 distinct RV files in the local development cache, separate from the full catalog replay. We checked raw source IDs and unique transit IDs. The 631 valid measurements give 17–64 visits per cadence. We replaced measured velocities and retained the observation times and reported errors.

Each cadence contributes one draw of independent Gaussian measurement noise shared by five cases. The constant velocity is −20 km/s. The reference signal adds a Keplerian with amplitude six times the median formal error. Periods span 8.044 to 2,400 days. Eccentricities are 0.05, 0.4 and 0.75. Three variants of that same signal add Gaussian jitter twice the median error, shift one visit by 12 of its own errors, or retain nine random visits. The period and eccentricity assignments are fixed by visit-count order. This design cannot separate eccentricity effects from cadence effects.

| Case | Lower orbit BIC | Gain ≥20 | Period first / anywhere | Period and amplitude first / anywhere | Failed starts of 216 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Constant | 8 | 0 | — | — | 47 |
| Reference signal | 18 | 18 | 16 / 16 | 15 / 15 | 4 |
| Added jitter | 18 | 12 | 8 / 13 | 4 / 10 | 7 |
| One outlier | 18 | 15 | 9 / 12 | 6 / 8 | 32 |
| Nine visits | 18 | 5 | 2 / 7 | 1 / 3 | 15 |

Each count uses 18 attempts. First means lowest BIC among the orbital fits. Anywhere includes that fit. A period match requires relative error below 15% and phase drift below half a cycle over the observed span. An amplitude match also requires relative error below 30% on that same solution. These diagnostics use all converged modes regardless of their gain over the constant fit. The gain of 20 is one existing RV screening criterion. It cannot identify the right period by itself.

All 90 searches produced scores. Of 1,080 local starts, 105 exceeded the evaluation budget. This affected 51 searches, including 17 of 18 constants. Retaining alternatives recovered six additional period-and-amplitude matches with added jitter. Even the reference case missed two injected periods completely. These repeated cadences, optimization failures and fixed injections preclude a survey false-alarm or completeness claim.

## Replay

The [runner](../../starnoodle/rv_calibration.py) verifies input hashes before fitting. The [summary](calibration-summary.json) identifies the plan and solver by SHA-256. The [complete trial record](calibration.json.gz) includes exact visit masks, constant fits, mode ranks and failed starts. The plan preceded the fits. We repeated the same experiment after the solver changed its numerical rank test and explicitly compared zero jitter at each fitted geometry. No recovery criterion changed.

```sh
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 .venv/bin/python -m starnoodle.rv_calibration \
  data/raw results/rv-modes-2026-12-12/calibration-plan.json data/rv-replay --workers 4
.venv/bin/python -m unittest tests.integration.test_rv_mode_recovery
```
