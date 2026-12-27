# Timing the hidden companions of Gaia DR4 stars

The [orbit census](../orbit-census-2026-12-25/README.md) found 13,830 stars with a companion above 1.2 Msun. Many of these
companions emit light. This run asks if a companion also flickers, and if the flicker comes from the companion itself.

A steady signal is a clock. When its source moves away from us, the signal arrives late. Gaia measures the wide orbit, so
the delay of each star is known before we look. The visible star and its companion move in opposite directions. Their
delays therefore have opposite signs. This test needs no eclipse.

> **Correction, 27 December 2026.** The [follow-up run](../multi-clock-2026-12-27/README.md) withdraws one of the 101
> systems, `5534054370086140160`. Its cycle count is ambiguous, and its ratio changes sign after a small change of the
> frequency. The numbers below are those of the first run.
>
> The [phase test](../deep-timing-2026-12-27/README.md) makes 8 more systems doubtful: `1404013779586943488`,
> `1971407619728314496`, `2066093953320470784`, `3342219064417130496`, `4714104568778128256`, `5364879559665964416`,
> `5437474574366697088` and `5606631620809206912`. Their signals fit the orbit better at another phase.

## Results

1. **101 companions carry a clock that follows the Gaia orbit.** We timed 11,108 systems with TESS. The signal comes from
   the companion and not from the visible star or a background star. If we reverse the orbit, 4 stars pass. This is our
   estimate of the number of false detections.
2. **56 of the 101 are pairs of stars.** Their alternate minima differ, as in a close binary. Gaia lists an eclipsing
   binary for 27 of the 56.
3. **21 of the 101 look like pulsating stars beside red giants.** Their periods are 1.8 to 2.9 hours, and alternate cycles
   are equal. Delta Scuti stars have such periods and masses. The other 24 signals can be of either type.
4. **60 of the 101 have no earlier timing record and no entry in the variable star index (VSX)** in our search. All 21
   pulsator-like systems are in this group.
5. **In six stars the visible star flickers.** The method must then give a ratio of -1. The weighted mean is
   -0.97 ± 0.07.

![Arrival times of six companion signals. The points follow the delay that was predicted from the Gaia orbit.](arrivals.svg)

The line is a prediction and not a fit to its shape. Only the period and the zero point of the clock are fitted. We chose
six clean systems for the figure. [arrivals.csv](arrivals.csv) has the 815 arrival times of all 101 systems.

## Method

The velocity orbit gives the delay `d(t)` of the visible star. A signal from the companion arrives with the delay
`-r d(t)`, where `r = M1/M2`. Three explanations have the same number of free parameters:

| Source of the signal | r |
| --- | --- |
| Companion | the ratio of the census masses, about 0.5 to 2.2 |
| Background star | 0 |
| Visible star | -1 |

For each star we did these steps:

1. We took up to 16 TESS sectors from the QLP and TESS-SPOC archives and removed slow trends.
2. We found the strongest period between 1.7 hours and 3.3 days. For a Gaia eclipsing binary we used its known period.
3. We added the sectors in phase for each explanation and compared the power. Six harmonics enter the sum.
4. We repeated the test with 200 fake orbits of the same size.
5. We measured one arrival time per sector and fitted `r`. A jitter term covers the real wander of contact binaries.

A signal is confirmed if it passes all of these limits:

- the companion beats the background star and the visible star by more than 25 in power;
- at most 5% of the fake orbits do as well as the real one;
- `r` is above 0 by more than 3 standard errors, from at least five sectors;
- the reversed orbit is worse.

A confirmed signal is a pair if its odd harmonics have a power above 25. We fixed these limits on the 863 hidden-pair
candidates. We then applied them to the other stars.

| Sample | Timed | Confirmed | Pass with the orbit reversed |
| --- | --- | --- | --- |
| Hidden-pair candidates, used to set the limits | 655 | 28 | 0 |
| Other companions above 1.2 Msun, not seen before | 10,453 | 73 | 4 |

No signal was confirmed in the 25 timed companions that the census calls dark.

## What each group shows

### Pairs

14 of the 28 confirmed hidden-pair candidates have no eclipsing binary in Gaia. They were selected because their light is
too faint for one star. The timing now shows a flicker from the same companion. Examples:

| Gaia DR4 | G | Wide orbit (d) | Pair (d) | Signal amplitude | r from census | r from timing |
| --- | --- | --- | --- | --- | --- | --- |
| `5437474574366697088` (HD 81919) | 6.6 | 689 | 0.378 | 0.80% | 0.95 | 0.97 ± 0.09 |
| `1872478579977275520` | 10.0 | 635 | 0.266 | 0.73% | 0.75 | 0.85 ± 0.09 |
| `2220291280766788224` | 10.1 | 601 | 0.549 | 0.07% | 1.24 | 1.19 ± 0.10 |
| `5320062366202221312` (TYC 8571-1090-1) | 10.6 | 2289 | 0.666 | 0.50% | 0.87 | 1.00 ± 0.07 |
| `5330813047304452992` | 12.4 | 1399 | 0.374 | 0.52% | 0.87 | 0.82 ± 0.05 |

The pair period is twice the photometric period. VSX lists HD 81919 as a variable of unknown type and TYC 8571-1090-1 as an
eclipsing binary. Gaia DR3 classified `1872478579977275520` as a pulsating star.

### Pulsator-like companions

These companions have census masses of 1.6 to 2.5 Msun and give much of the light of the system. The visible star is a red
giant. Examples:

| Gaia DR4 | G | Wide orbit (d) | Signal (h) | Signal amplitude | r from census | r from timing |
| --- | --- | --- | --- | --- | --- | --- |
| `2283713727094226944` | 10.3 | 1428 | 1.84 | 0.05% | 1.27 | 1.20 ± 0.04 |
| `5537912212792483328` | 10.5 | 1310 | 1.95 | 0.07% | 1.24 | 1.19 ± 0.06 |
| `3146193703306843136` | 10.9 | 1215 | 2.21 | 0.07% | 1.33 | 1.23 ± 0.08 |
| `167041796519518208` (HD 281342) | 10.7 | 1507 | 2.85 | 0.02% | 0.96 | 1.01 ± 0.09 |

The class rests on period, giant host and equal cycles. A contact binary with two equal minima can look the same. A
spectrum is necessary to separate them.

### Masses

The timing gives `r`. Kepler's third law then gives both masses without a stellar model. For `2283713727094226944` the giant
has 2.23 ± 0.22 Msun and its companion 1.85 ± 0.14 Msun. Gaia's model gives 2.49 and 1.96 Msun.

Use a mass only where `ratio_unique` is true. In the other 53 systems a different cycle count fits almost as well. The table
then contains impossible masses, for example 14.9 Msun for the giant `5610097590693581056`.

In 85 of the 101 systems `r` agrees with the census ratio within 2 standard errors. The error of the census ratio is not
included in this comparison.

## Checks

- **Injected signals.** Synthetic signals at the real observation times of five stars return the injected ratios of 0.8, 1.3
  and -1.0 within the errors. Unit tests repeat this check.
- **Independent timing.** [Eclipse timing published on 24 December 2026](https://zenodo.org/records/25597508) covers 20
  systems that an early version of this test also found. All 20 have the same sign.
- **Arrival times.** The scatter around the predicted curves is 0.88 of the quoted errors.

## Earlier work

Others timed eclipsing binaries against Gaia orbits before this run. The largest study is the catalogue above, with 426
systems. [Roberts](https://zenodo.org/records/25639700) and [Doos (2026)](https://zenodo.org/records/25327250) list many
more. 35 of our 101 systems are in these or other timing records. We claim nothing new for them.

All these studies start from a known eclipsing binary. This run starts from the wide orbit, so it also finds pairs that do
not eclipse and stars that pulsate. The timing of pulsating stars in binaries is an established method for Kepler data.

We searched 41 timing records on Zenodo, all of Zenodo by Gaia number, five public code repositories, and VSX. Some of the 60
stars are in public lists of dark-companion candidates. SIMBAD did not answer for most of them. Our search is not complete.

## Choices made after the first look

- The first version had a frequency grid that was too coarse. It biased `r`. The injected signals showed the fault. We
  corrected it before we timed the 10,453 other stars.
- The first errors of `r` were too small. Three systems differed from the published timing by more than 4 standard errors. We
  then added one arrival time per sector and the jitter term.
- We added the label for signals of the visible star after the run. It does not change a confirmed companion.
- The pulsator-like group was defined after the run: period below 0.12 d, surface gravity below log g = 3.5 and equal cycles.

## Limits

- TESS has large pixels. A background star can cause a signal, but its signal does not follow the orbit.
- We follow only the strongest period. A star with several pulsation modes, or a weak second signal, can be missed.
- A star with four sectors or fewer cannot be confirmed. [candidates.csv](candidates.csv) has 111 weaker cases.
- No result means little. Most close pairs do not flicker enough, and a bright giant hides them.
- `r` near 1 cannot show if a pair or a single star carries the signal. Only the unequal minima show a pair.

## Reproduce

```bash
export PYTHONPATH=.
.venv/bin/python scripts/tess_fetch.py --stars heavy.csv --out curves
.venv/bin/python scripts/pair_clock.py --orbits classes.csv --stars heavy.csv --curves curves --out timed.csv
.venv/bin/python scripts/pair_clock_figure.py --timed timed.csv --orbits classes.csv --curves curves --out . --draw ID=NAME ...
```

`classes.csv` is the output of the orbit census. [confirmed.csv](confirmed.csv) has the 101 systems with their earlier
records. [visible-star-signals.csv](visible-star-signals.csv) has the six controls. [timed.csv](timed.csv) has the test values
of all 11,108 systems.
