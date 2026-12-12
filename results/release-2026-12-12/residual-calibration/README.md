# Primary and residual calibration on 91 Gaia DR4 cadences

**Scan-angle bias triggered 22 false alerts in 91 trials.** The primary search flagged 15. The residual search flagged another seven. The standard scan-law alias check returned PASS on 19 of the 22, including signals near 54 and 76 days. A list of period aliases alone cannot reject this artifact. Test a competing scan-angle fit on the same transits before promoting a residual alert.

The expanded run on 12 December 2026 took 588.59 seconds for 728 trials. Each row below uses all 91 cadences. The first four null cases produced no alerts, but each left at least four trials unresolved.

| Null case | Complete | Primary alerts | Residual alerts | Possible alerts including failures | 95% binomial upper limit |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low jitter | 87 | 0 | 0 | 4 | 9.78% |
| High jitter | 85 | 0 | 0 | 6 | 12.60% |
| Acceleration | 85 | 0 | 0 | 6 | 12.60% |
| Jerk | 86 | 0 | 0 | 5 | 11.21% |
| Scan-angle bias | 86 | 15 | 7 | 27 | 38.52% |

Across the five null cases, 22 distinct cadences triggered alerts. Six others had incomplete trials. Across all eight cases, 24 primary fits lacked enough transits. Another 17 primary fits and one acceleration fit failed the mass-function input checks. The [stage counts](summary.json) separate failures, blocked searches and ineligible fallbacks.

| Injection | Complete | Any alert | 620 d primary recovered | Inner recovered in residuals | Inner recovered after primary rejection | Both recovered |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 620 d only | 86 | 85 | 85 | — | — | — |
| Add 115 d | 85 | 71 | 32 | 41 | 36 | 5 |
| Add 94.5 d | 86 | 65 | 50 | 23 | 14 | 9 |

No residual alert fired in the 620-day-only control. With a 115-day companion, restricting residual searches to accepted primaries would have missed 36 of 41 inner recoveries. Only five trials recovered both signals. The residual search can recover a short period while the longer orbit remains unsupported.

## What the existing scan checks catch

We [replayed](verify_alerts.py) the 22 alerts after freezing the search results. Input hashes and reconstructed fit records matched in every case. The [audit](alerts.json) applies two existing diagnostics without changing their thresholds. The first checks period aliases and phase gaps. The second compares the orbit with the second and third harmonics of scan angle.

| Alert stage | Alerts | Alias check FAIL | Scan-angle FAIL | Scan-angle WARN | Scan-angle PASS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Primary orbit | 12 | 2 | 12 | 0 | 0 |
| Acceleration fallback | 3 | 1 | 3 | 0 | 0 |
| Residual | 7 | 0 | 1 | 2 | 4 |

**All seven residual cases failed the scan-angle check on the original positions using the rejected primary fit.** After subtracting that fit and testing the residual orbit, only one failed. Four passed both checks. Subtracting a fitted orbit can hide a scan artifact. Retain the original diagnostic and test competing models on the original measurements. A future experiment should check how often this affects true paired injections before changing selection rules.

The primary rows use the simulated transit positions. The residual rows use the same transit sequence after subtracting the primary orbital terms. The diagnostics use no external image-quality metadata. These are screen alerts followed by two checks. Other verification checks could still reject the signals. The source IDs identify cadences only. No result here diagnoses a real star.

## How to read the counts

One trial uses one real Gaia DR4 cadence and one simulated displacement series. The inputs preserve observation times, scan directions, parallax factors, CCD errors and transit grouping. They replace the measured displacements. All eight cases reuse the same 91 selected sources. The sources span 9–201 transits. These development cases cannot establish a survey false-alarm rate or candidate purity.

The [calibration](../../../starnoodle/residual_calibration.py) fits a 12-parameter astrometric orbit. After a rejection with more than 14 fitted transits, the code also tries an acceleration term. Only a passing 14-parameter fit replaces the primary. The residual search runs after every usable primary, including rejections. Both searches use the [default orbit cuts](../../../starnoodle/hunt.py). A residual alert has no effect on the primary verdict. This experiment excludes the eclipse and joint RV branches, subsequent verification and publication decisions.

Within each case, count one alert if either search passes. An orbit fit error blocks both downstream fits. An acceleration fit error leaves the rejected primary available for subtraction. A failure in any eligible stage marks the trial incomplete. The conservative count includes incomplete trials as possible alerts, counting an observed alert just once. Each class has its own one-sided 95% Clopper–Pearson upper limit under a binomial model. Cadence sensitivity can vary. The limits are diagnostics for individual simulations. There is no pooled limit or simultaneous coverage claim.

The nulls include single stars with 0.025 or 0.25 mas of transit jitter, acceleration, jerk and a scan-angle offset of 0.45 cos(2θ) + 0.25 sin(2θ) mas. We used the [existing stress-test harmonics](../../../starnoodle/verify.py) with low jitter and measured CCD errors. [El-Badry et al.](https://arxiv.org/abs/2411.00088) motivate testing the fitting sequence and scan-dependent biases. [Baluev](https://arxiv.org/abs/1308.6463) discusses significance when searching multiple periods. We record the union of fitted alerts directly. A sequential residual score does not give the significance of a simultaneous two-orbit fit.

The three injection cases share noise within each cadence. They follow the [two-orbit regression](../../../tests/integration/test_orbit_recovery.py) with a 620-day, 1.2 mas outer signal. Two cases add a 0.22 mas inner signal. One uses 115 days and the other uses 94.5 days. Only these fixed geometries were tested. Recovery requires a passing fit with relative period error below 15% and angular semimajor axis error below 30%. Two recoveries require distinct fits and allow either order. All 91 attempts stay in each denominator.

## Development controls

The [real-data replays](controls.json) use the [two archived controls](../../creative-2026-12-12/residuals/README.md). Both primary fits and both acceleration fits failed vetting.

- Gaia DR4 6071009669625828224 produced a 50.293-day residual. The [known spectroscopic period](../../creative-2026-12-12/physics/sample.csv) is 50.226 days. This recovers the known signal. The longer fitted orbit remains uncertain.
- Gaia DR4 2077494755035436416 produced a 94.406-day residual after a joint astrometric and RV fit. This replay is separate from the simulations. The signal lies 0.094 days from 1.5 times the nominal 63-day precession period. The standard alias check returns PASS because its list omits 94.5 days. The [previous profile fits](../../creative-2026-12-12/residuals/README.md) leave only 2.96 BIC units between the free and fixed-period astrometric models. The velocity evidence is sensitive to blended measurements. The distance is diagnostic and leaves this interpretation open.

The output records the best distinct alternative fit's likelihood margin as `alias_dbic`. A null value means no finite margin was available. The [tests](../../../tests/integration/test_residual_calibration.py) reproduce the two periods directly from the cached observations.

## Replay

Use Python 3.13.18, NumPy 2.5.5, SciPy 1.18.1 and pandas 3.1.2. Supply a raw directory containing exactly the 91 epoch astrometry CSVs in the archived manifest. The loader scans subdirectories. Source IDs remain decimal strings. Seeds follow filename order. The timed pilot used only the seven benchmark cadences and did not set the cuts.

```sh
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 .venv/bin/python -m starnoodle.residual_calibration \
  data/raw data/residual-calibration.json --workers 6 --seed 42
```

The [full record](outcomes.json.gz) includes relative paths, SHA-256 input hashes, seeds, criteria and stage outcomes. Compare the cadence hashes and the [summary](summary.json) first. Elapsed time and timestamps will change. Small numerical differences can change marginal fits.

Run `sha256sum -c SHA256SUMS.txt` in this directory to check the archived files. The simulation and fit functions ran before the summary writer was added. The writer then processed the saved trials. An independent recount checked all case totals and two-orbit recoveries.


To rerun the scan checks from the repository root, use the same raw inputs.

```sh
gzip -dc results/release-2026-12-12/residual-calibration/outcomes.json.gz | \
  OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 PYTHONPATH=. .venv/bin/python \
  results/release-2026-12-12/residual-calibration/verify_alerts.py data/raw > data/alerts.json
```
