# Hidden companions with several clocks

The [first timing run](../pair-clock-2026-12-25/README.md) followed the strongest flicker of each star. It found 101 hidden
companions whose signal arrives early and late as the Gaia orbit requires. This run follows up to six signals per star. A
pulsating companion has several frequencies, and each one is a separate clock on the same orbit.

> **Correction, 27 December 2026.** A later [phase test](../deep-timing-2026-12-27/README.md) makes 5 of the 31 new
> companions doubtful: `5229828706785568000`, `5258403643912366464`, `5504223073427974272`, `5523999508042091648` and
> `5604780623039220864`. Their signals fit the orbit better at another phase. The 18 companions with several clocks are not
> in this list.

## Results

1. **18 companions have two to six clocks that agree.** Each clock gives its own ratio of the two masses. No system has a
   significant disagreement between its clocks.
2. **31 more companions have a confirmed signal.** 30 of them are in the 10,147 stars where the first run confirmed nothing.
   The signal was often weaker than a signal from another star, or faster than the first run could follow.
3. **31 other companions pass only when their signals are added.** No single signal is strong enough in these stars.
4. **22 of the 31 new companions look like pulsating stars beside giants.** With the first run, the list has 42 of them.

![Mass ratio from each signal of 18 companions, compared with the ratio expected from light.](weighed.svg)

Each point uses one signal. The blue line comes from the brightness of the stars and not from the timing.

## The best cases

The timing gives the ratio of the masses. The orbit then gives both masses without a stellar model.

| Gaia DR4 | G | Clocks | Mass ratio | Visible star (Msun) | Companion (Msun) |
| --- | --- | --- | --- | --- | --- |
| `2283713727094226944` (TYC 4603-1480-1) | 10.3 | 6 | 1.220 ± 0.033 | 2.29 ± 0.20 | 1.88 ± 0.13 |
| `5537912212792483328` (TYC 7659-2519-1) | 10.5 | 5 | 1.172 ± 0.048 | 2.00 ± 0.19 | 1.71 ± 0.10 |
| `2083295228631383808` (TYC 3572-1551-1) | 10.0 | 2 | 1.090 ± 0.053 | 1.64 ± 0.18 | 1.50 ± 0.11 |
| `167041796519518208` (HD 281342) | 10.7 | 2 | 0.952 ± 0.039 | 2.18 ± 0.21 | 2.29 ± 0.14 |
| `5297074739164989568` (TYC 8944-1235-1) | 11.4 | 2 | 0.952 ± 0.093 | 2.07 ± 0.40 | 2.18 ± 0.25 |

HIP 111046 (`2225183733852387328`, G = 7.5) is the heaviest. Its companion has 4.9 ± 0.5 Msun from two clocks. Its signals
are slow, with periods of 5 to 8 hours. Such periods can belong to a close pair or to a pulsating B star. We cannot tell
which one it is.

[weighed.csv](weighed.csv) has all 18 systems.

## Method

1. We measure the strongest signal and test it as in the first run.
2. We remove the signal and all its harmonics from each TESS sector. We also exclude the mirror images of the harmonics,
   which the 30-minute sampling creates.
3. We repeat the search up to six times, between 1 and 23.5 cycles per day.
4. A signal is confirmed if it passes the limits of the first run. Its mass ratio must also be within a factor of 2.5 of
   the ratio from the census.
5. For the sum of all signals, the same limits apply. At least two signals must each prefer the companion.

We fixed these limits on the 641 hidden-pair candidates and the known systems. We then opened the other 10,147 stars.

| Stars | Confirmed | Pass with the orbit reversed |
| --- | --- | --- |
| Hidden-pair candidates (641) | 28 | 0 |
| Stars without a result in the first run (10,147) | 30 | 9 |

## Checks

- **False detections.** 9 stars pass with the orbit reversed. A visible star that pulsates also passes this reversed test,
  because its delay has the opposite sign. If the reversed signal must beat the visible star by the same margin as a
  companion signal must, 4 stars remain, and three of them were known from the first run. We set this stricter count after
  we saw the result. Thus a few of the 30 can be false, and up to 9 if all reversed cases are errors.
- **Sum of signals.** 43 of the 10,147 stars pass, and 16 of these also have a single confirmed signal. With the orbit
  reversed and the same margin over the visible star, 2 stars pass. We also made this count after the result.
- **True frequencies.** A signal above 24 cycles per day can appear at a false lower frequency and with a reversed delay.
  TESS sectors with short exposures show the true frequency. All 169 confirmed signals are real. Each has at least 12 times
  more power than its mirror image.
- **Visible stars.** The visible star pulsates in 13 stars, by the same test.
- **Agreement with light.** 28 of the 31 new ratios are within 2 standard errors of the ratio from the census.

## Changes to the first run

99 of the 101 systems pass again. Two do not:

- `5534054370086140160` changes from a ratio of 1.06 to -2.00 after a small change of its frequency. Its cycle count is
  ambiguous. We withdraw this detection.
- `5846570101930751104` has a ratio of 2.3 ± 0.6, which is outside the new limit. The signal still prefers the companion.

The first run gave quoted errors that do not include a wrong cycle count. The column `ratio_unique` marks this risk, and
only 5 of the 31 new systems pass it. Do not use the masses of the others.

## Earlier work

[Murphy and others (2021)](https://arxiv.org/abs/2105.13577) timed the pulsations of KIC 9773821, a Kepler binary of a red
giant and a Delta Scuti star. Several other pulsating binaries are known from timing. The method is not new. The new parts
are the search of all heavy Gaia companions and the test against the Gaia orbit.

17 of the 18 systems with several clocks have no earlier timing record and no entry in the variable star index (VSX) in our
search. The same is true for 25 of the 31 new companions and for 25 of the 31 joint cases. We searched 41 timing records and
all of Zenodo by Gaia number, five public code repositories, and VSX. Six of these 50 are in public lists of
dark-companion candidates without a timing result. SIMBAD did not answer. Our search is not complete.

## Limits

- The label "pulsator-like" uses a period below 0.12 d, a giant host and equal cycles. A spectrum must confirm it.
- Signals in one star share the errors of the same orbit. The error of the common ratio includes this part once.
- Combination frequencies are not separate pulsations, but they come from the same star. We did not identify them.
- TESS pixels are large. A background star does not follow the orbit, but it can hide a signal.

## Reproduce

```bash
export PYTHONPATH=.
.venv/bin/python scripts/multi_clock.py --orbits classes.csv --stars heavy.csv --curves curves --out signals.csv
.venv/bin/python scripts/common_ratio.py --signals signals.csv --orbits classes.csv --curves curves --out .
```

[confirmed.csv](confirmed.csv) has the 31 new companions. [joint.csv](joint.csv) has the 31 that need the sum of signals.
[signals.csv](signals.csv) has all 169 confirmed signals in 130 stars.
