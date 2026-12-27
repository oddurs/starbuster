# Companion signals in 31,643 more stars

The [first](../pair-clock-2026-12-25/README.md) and the [second](../multi-clock-2026-12-27/README.md) timing run looked at
the heaviest companions of the orbit census. This run looks at lighter companions, from 0.7 to 1.2 solar masses (Msun), in
stars that we did not time before. It also adds a stronger test: the signal must fit the Gaia orbit best at the phase that
Gaia measured.

## Results

1. **15 stars pass all tests.** In each one, a signal in the TESS data follows the companion and not the visible star.
2. **13 of the 15 have no earlier timing record and no entry as an eclipsing star** in our search.
3. **The yield is low.** 25 stars pass the limits of the earlier runs. 10 of them then fail the phase test.
4. **Below 0.9 Msun the method does not work well.** There, 4 stars pass and 4 pass with the orbit reversed.

## The clearest case

`5287084198549723392` (TYC 8908-179-1, G = 9.8) is a giant with an orbit of 3,130 days. A signal with a period of 1.62 hours
follows the companion. The mass ratio is 1.41 ± 0.17, and light predicts 1.38. The companion has 1.8 ± 0.6 Msun. This agrees
with a pulsating star of the delta Scuti type beside a giant.

## The brightest case, and its problem

HR 6826 (HD 167370, `2109179141088143232`) has G = 6.0. It is a B9 giant with an orbit of 615 days. It was already known as
a pulsating star. Four signals between 1.45 and 1.85 hours follow the companion. Their common mass ratio is 2.37 ± 0.13.

![Fit of six signals against the phase of the orbit. All peak near the phase that Gaia measured.](phase.svg)

Two facts require caution:

- The companion then has 0.95 ± 0.13 Msun. A normal star of this mass does not pulsate with these periods. We have no
  explanation.
- An orbit shifted by half a period fits almost as well. The four signals have the same observing dates, so they share this
  weakness.

A test is possible. We see the orbit almost edge-on (90.6 ± 0.3 degrees). The companion should cross in front of the star on
**10 January 2028, ± 3 days**. The orbit gives a chance above 90% that the discs touch. TESS did not observe an earlier
crossing. A companion the size of the Sun would take away several percent of the light for up to one day.

## All 15 stars

| Gaia DR4 | Name | G | Orbit (d) | Signal (h) | Mass ratio | Expected | Companion (Msun) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `2109179141088143232` | HR 6826 | 6.0 | 615 | 1.45 | 2.38 ± 0.16 | 2.74 | 1.0 ± 0.2 |
| `2167687350266651520` | TYC 3578-1558-1 | 8.6 | 251 | 2.85 | 2.91 ± 0.53 | 2.62 | 1.3 ± 0.3 |
| `5192767816240718336` | TYC 9497-448-1 | 9.1 | 1273 | 1.38 | 1.92 ± 0.29 | 2.33 | 0.6 ± 0.2 |
| `5287084198549723392` | TYC 8908-179-1 | 9.8 | 3130 | 1.62 | 1.41 ± 0.17 | 1.38 | 1.8 ± 0.6 |
| `5789850080928250752` | TYC 9426-2368-1 | 10.5 | 1530 | 9.07 | 1.14 ± 0.07 | 1.12 | 1.0 ± 0.1 |
| `938413829775139968` | TYC 2443-895-1 | 10.6 | 280 | 4.39 | 0.93 ± 0.15 | 0.83 | 1.2 ± 0.2 |
| `6643327668243488128` | TIC 230955871 | 11.4 | 648 | 3.02 | 1.51 ± 0.17 | 0.94 | 2.0 ± 0.4 |
| `5643082149251625856` | TYC 7139-1338-1 | 11.5 | 1068 | 3.82 | 0.86 ± 0.14 | 0.88 | 1.1 ± 0.2 |
| `6113589116373561216` | TIC 165874536 | 11.9 | 875 | 6.56 | 1.59 ± 0.19 | 1.11 | 1.4 ± 0.4 |
| `2089255367621812864` | TIC 294279316 | 12.4 | 1481 | 3.04 | 0.83 ± 0.12 | 0.88 | 1.0 ± 0.2 |
| `2180888842782659200` | TIC 296323861 | 12.7 | 1059 | 10.16 | 0.93 ± 0.13 | 0.83 | 1.3 ± 0.3 |
| `6632233389761539712` | TIC 464551713 | 12.7 | 2149 | 3.30 | 1.85 ± 0.30 | 1.39 | 1.3 ± 0.4 |
| `2209401447031231872` | TIC 269609358 | 12.9 | 629 | 6.92 | 1.34 ± 0.16 | 1.22 | 1.3 ± 0.3 |
| `2138647873779070848` | TIC 467186626 | 12.9 | 261 | 5.80 | 1.33 ± 0.22 | 1.21 | 1.0 ± 0.3 |
| `5309051032140997376` | TIC 440546132 | 13.3 | 1125 | 2.61 | 1.02 ± 0.19 | 1.11 | 1.0 ± 0.3 |

The numbers of all 25 stars are in [signals.csv](signals.csv). The column `phase_ok` marks the 15.

## Method

1. We select companions of 0.7 to 1.2 Msun beside stars brighter than G = 14.5. 41,049 stars had no earlier timing. The list
   also contains 499 heavier companions that the first run did not include. Our written rule did not name them.
   `5287084198549723392` is one of them.
2. We fixed the program and the limits before the first result. 31,643 stars have enough TESS data.
3. We follow up to six signals per star, as in the second run.
4. Each signal must be a real frequency. We compare it with its mirror image in TESS data with exposures of 10 minutes or
   less. 3 signals in 2 stars failed.
5. We shift the orbit to 40 phases and leave the mass ratio free. The best phase must be within 0.075 of the Gaia phase.
   It must also win by a power of 9 over all phases that are 0.125 or more away.

| Companion (Msun) | Stars | Pass steps 1 to 4 | Pass with the orbit reversed | Pass step 5 |
| --- | --- | --- | --- | --- |
| 0.9 and above | 13,727 | 21 | 3 | 14 |
| 0.8 to 0.9 | 7,597 | 4 | 4 | 1 |
| 0.7 to 0.8 | 10,319 | 0 | 0 | 0 |

We added step 5 after we saw the results of steps 1 to 4.

## Checks

- **Reversed orbit.** 7 stars pass with the orbit reversed. The signal of 5 of them fits best at a phase near one half.
  This is what a visible star that pulsates does. The other 2 are unexplained.
- **Sum of signals.** 10 more stars pass only when their signals are added, but 6 pass with the orbit reversed. We do not
  report these 10 stars.
- **Earlier records.** We searched the variable star index, 41 timing records, and the star numbers in 261 Zenodo records.
  `2180888842782659200` (V2946 Cyg) is a known eclipsing star. `938413829775139968` is in earlier timing records.
- **Phase test on the earlier runs.** We gave the same test to the 169 signals of the first two runs. 146 of them fit best
  within 0.075 of the Gaia phase. Chance would give about 30. 77 of the 130 stars also pass the margin of step 5. 13 stars
  fit best at another phase, and we now call them doubtful. [earlier-runs.csv](earlier-runs.csv) has all of them. The best
  system of the second run, TYC 4603-1480-1, passes with all six signals.

## Limits

- SIMBAD was not available. A few of the stars can thus be known.
- Five companions of 1.3 Msun or less have signals faster than 3.1 hours, HR 6826 included. Normal stars of this mass do
  not pulsate so fast. These stars need a spectrum.
- TESS pixels are large. We did not test if a neighbour makes the signal.

## How to repeat

```bash
export PYTHONPATH=.
python scripts/tess_fetch.py --stars stars.csv --out curves
python scripts/multi_clock.py --orbits stars.csv --stars stars.csv --curves curves --out timed.csv
python scripts/phase_scan.py --signals timed.csv --orbits stars.csv --curves curves --out .
```
