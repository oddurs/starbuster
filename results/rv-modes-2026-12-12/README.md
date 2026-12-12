# Keep the competing radial-velocity orbits

The engine now retains alternate RV solutions on identical observations.
A new `/velocities` page shows those solutions even when the primary
astrometric fit was rejected. The branch changes no primary tier and
claims no new confirmed system.

The [previous release](../release-2026-12-12/README.md) retained exact
observations and checked independent orbit predictions. This run advances
the [research strategy's](../../docs/research-2026-12-12/inference.md)
alternate-period test. It does not replace posterior sampling or establish
global probabilities.

## Catalog replay

The [complete outcomes](catalog-rv-modes.json.gz) cover 134 targets.
Twenty-two have scored RV comparisons. The other 112 have no cached RV
file. All 22 files have exact matching source IDs. The comparison retains
803 observations after the existing loader applies finite-value,
positive-error and Gaia validity checks. It applies no blend filter or
residual clipping. Every competing fit uses those same observations.

The search retains 222 distinct fits. Of 264 starts, 244 converge and 20
exhaust their budgets. Eight source searches are incomplete in this sense.
A scored source has at least one usable fit; it does not mean every start
finished or that the search found every mode. The search completed in
47.64 seconds. A second call cached all 134 outcomes. Every field in all
101 primary fit records remained unchanged.

Six sources have a gap below two BIC units between the leading periods:

| Gaia DR4 source | First period (d) | Next period (d) | BIC gap |
| --- | ---: | ---: | ---: |
| 106051542927008128 | 5.3231 | 1.5686 | 0.039 |
| 114832620743735808 | 2.7056 | 6.2598 | 0.247 |
| 1409536042377187072 | 5.1631 | 2.5125 | 1.453 |
| 2103564828559484544 | 2.2514 | 2.0174 | 0.586 |
| 4009121799224513280 | 6.3383 | 3587.9792 | 1.234 |
| 5406865785567348480 | 1.5140 | 2.1160 | 1.777 |

These gaps compare RV-only orbit fits. They do not measure the probability
of a companion, validate the original joint orbit, or identify the emitting
component. The page also reports the comparison against constant velocity.

## What the search measures

A finite period grid supplies up to 12 starts. Each local optimization fits
period, eccentricity, phase and nonnegative jitter. Weighted least squares
solves the three linear velocity coefficients at each step. The objective
includes both the residual term and the Gaussian log variance. The solver
also compares the zero-jitter boundary with re-solved linear coefficients.

The recorded BIC is `−2 log L + k ln N`, with seven fitted parameters for
an orbit and two for constant velocity. The jitter counts in both models.
Each orbit's displayed gap subtracts the best retained orbit's BIC.
The constant comparison subtracts the orbit BIC from the constant BIC.
These are nominal scores. Boundaries and weak parameter identification
limit their interpretation. No BIC weights or posterior probabilities are
assigned.

The [configuration](search-config.json) fixes the minimum period at 1.5
days. Each source's maximum is the greater of 1,000 days and three observed
baselines. Eccentricity lies between zero and 0.98. The evaluation budget
is 300 per local fit. The archive records effective bounds, grid size,
failed starts, converged duplicates, masks and active boundaries. Two fits
are distinct when their frequency differs by more than 0.01 cycles over
the baseline or eccentricity differs by more than 0.01. This numerical rule
is not a separation test based on posterior uncertainty.

A 181-epoch grid spans 1 January through 1 July 2027 in TCB. Predictions
are fixed fitted curves, not predictive intervals. The full grid stays in
the compressed branch record. The public catalog retains only the largest
top-two gap and states the original grid size. This keeps unused curves
out of each page payload. Neither the grid nor its maximum is an observing
schedule: visibility, exposure length and parameter uncertainty are absent.
One runner-up reaches eccentricity 0.98 and amplitude 1,172 km/s. Such
extreme extrapolations warn about the fit, not a measured physical velocity.

## Real ambiguity and controlled recovery

The [calibration report](calibration.md) reproduces the known TYC
3143-2169-1 ambiguity without period seeds. Twenty blend-filtered
observations favor 93.6399 days over 8.0443 days by only 0.175 BIC units.
Removing one further observation with nonzero outlier status reverses that
ranking. The all-valid 27-row fit has different alternatives. The portal
shows that all-valid comparison; it does not present a filtered result as
if it used every observation.

The frozen experiment contains 90 searches on 18 cadences. Under added
jitter, the injected period ranks first in 8 of 18 cases and appears
somewhere in 13. With nine visits, those counts are 2 and 7. All searches
return at least one score, but 105 of 1,080 starts fail to converge within
the budget. The complete denominators, pairing and limitations remain in
the report. These selected cadences do not establish survey completeness
or false-alert rates.

## Persistence and verification

The RV branch has its own table. Its cache includes raw bytes, search
configuration and model version. Each source commits separately.
Interruptions resume after completed sources. Errors retry up to three
times per input signature. Explicit refresh can retry again. A failed
refresh retains the last success as historical evidence while the current
outcome remains an error. Queries and exports check current file hashes;
changed or missing data cannot display an old ranking as current evidence.
Malformed files and missing or mismatched source IDs fail that source,
without stopping the rest of the batch.

Independent calculations checked all 222 orbit fits, 22 constant fits and
40,182 velocities. A separate bracketed Kepler solve gives a largest BIC
difference of 4.90 × 10⁻¹¹ and a largest velocity difference of
1.86 × 10⁻⁷ km/s. A second bisection calculation agrees with every public
prediction maximum. All 22 source hashes and 803 exact selected identities
match. The [independent replay](audit_brent.py) reproduces the [saved audit](audit_brent.json). The manifest records the final source and artifact hashes.

The portal lists 22 ranked sources and 79 exclusions among 101 screened
sources. The 33 queued targets are counted separately. Desktop and mobile
inspection used actual run data. Existing navigation borders, monospace
source IDs and primary status text remain for consistency and exact
identity. The new comparison uses plain text, tables and disclosure rows.

## Release checks

The full check passed formatting, strict lint, types, 191 tests and the
production web build. The strict release gate executed all 191 tests with
zero skips in 134.575 seconds. An earlier strict run ended on SIGTERM; its
partial log is archived. The independent Kepler replay matched the saved audit
exactly. Desktop and expanded 390-pixel views were inspected through the
local portal. The old scientific results stay fixed; no manuscript was
submitted.

## Replay

```sh
uv sync --locked --python 3.13.18
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 .venv/bin/python -m starnoodle.cli \
  --db /path/to/copied/engine.db --score-rv-modes \
  --rv-mode-config results/rv-modes-2026-12-12/search-config.json \
  --json-out /path/to/discoveries.json --plots-dir /path/to/plots
./scripts/task check
./scripts/task test:release
.venv/bin/python results/rv-modes-2026-12-12/validate.py
```

The catalog database must already contain the intended target paths.
`--refresh-rv-modes` repeats cached searches. The calibration report gives
the separate frozen experiment command. Raw files remain in the local run
archive. No new epochs were downloaded. The Joker was used as a research
reference, not executed as a sampler. Posterior mode weights, uncertainty
coverage, blended-line models and joint-mode inference remain open work.
