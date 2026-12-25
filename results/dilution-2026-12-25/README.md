# Companion light from Gaia positions and velocities

Gaia positions follow the photocentre of a binary. Gaia velocities follow the brighter star. The ratio
`eta = a_phot / a_1` is 1 for a dark companion and less than 1 for a companion that emits light. The previous joint fit
fixed `eta = 1`. The new fit in [dilution.py](../../starnoodle/solvers/dilution.py) measures `eta`.

## Results

| System | Published before this work | Measured here |
| --- | --- | --- |
| J1111+5515 (TYC 3827-349-1, `843829411442724864`) | SB1 orbit. **Minimum** companion mass 1.367 ± 0.029 Msun. Inclination not constrained. Close main-sequence pair not excluded. | Inclination 93.0° ± 1.0°. Companion mass 1.37 ± 0.03 Msun. `eta = 1.006 ± 0.013`, which disfavours a main-sequence pair. |
| HD 54621 (`3044496711763420288`) | No orbit found in the Gaia tables and catalogs that we checked | Companion mass 0.88 ± 0.03 Msun. `eta = 0.959 ± 0.025`. A single main-sequence star gives 0.840. White dwarf **candidate**. |

We did not discover the J1111+5515 binary or its probable white dwarf.
[Yamaguchi et al. (2024)](https://arxiv.org/abs/2309.15905) did. They write that "the inclination i is not constrained"
and that they "cannot rule out a tight MS binary" for four of five systems, including this one. The two measurements
above address those two points. We found no earlier astrometric orbit. The search was not exhaustive.

## J1111+5515

- The velocity amplitude, period and mass function agree with the published ground-based values
  (49.45 ± 0.18 and 49.435 ± 0.019 km/s).
- `eta` stays between 0.967 and 1.028 in six data splits. The 95% bootstrap interval is 0.975 to 1.029.
- One main-sequence star of 1.37 Msun gives `eta = 0.06`. Two stars of 0.68 Msun give 0.903 with our
  mass-luminosity table. None of 500 bootstrap samples is below 0.959.
- The published paper estimates a smaller flux fraction for that pair, 2.6% at 550 nm. That fraction gives
  `eta = 0.952`, which is 4.3 standard errors from the measurement. The pair is redder than the host, so its fraction
  in G is larger. The exclusion is therefore between about 4 and 8 standard errors.
- The flux ratio limit is 1.7% (one-sided 99.5%). A white dwarf with a low-mass M dwarf, or two white dwarfs, remains
  possible.
- The host mass of 1.15 ± 0.05 Msun comes from the published SED fit and dominates the error in the companion mass. That
  fit used a parallax of 3.24 mas. Our orbit gives 3.373 ± 0.009 mas. The host mass needs a new SED fit.

### Lensing test with TESS: inconclusive

The companion crosses the star if the inclination is within about 1.8° of 90°. The fit gives a probability of 10%.
A central crossing gives a brightening of about 425 ppm for 7.5 hours. Sectors 21 and 48 contain no predicted crossing.
Sector 75 contains one near BJD 2460346.4 to 2460346.6. A data gap precedes that time, one reduction masks it, and the
other reductions disagree in sign. The scatter is 110 to 180 ppm in the better reductions. We neither detect nor exclude
the event. [tess_check.py](tess_check.py) records the exploratory search. It expects the public light curves in `tess/`.

## HD 54621

None of 500 bootstrap samples falls to the single-star value. The minimum is 0.899. A pair of 0.44 Msun M dwarfs gives
0.989 and remains possible. The period is 362.8 days, close to one year, so the parallax and the orbit share a signal.
The velocities support the period independently. The host is a subgiant with an uncertain mass. This star needs
ground-based velocities and an ultraviolet observation.

## Survey

We fitted 114 stars with epoch astrometry and epoch velocities. 104 fits completed. [survey.csv](survey.csv) contains
all stars, including failures, with input hashes. 33 stars have a host mass, an `eta` error below 0.25, an axis above
5 standard errors and an amplitude above 5 standard errors.

- The free amplitude improves the fit strongly (BIC difference above 20) for four stars: HD 337066, HD 273800,
  TYC 622-1301-1 (`BH-048`) and `1572059224062678528`. Their earlier masses assumed a dark companion and are wrong.
  For `BH-048` the companion mass changes from 0.79 to 1.21 Msun.
- HD 273800 needs caution. Its velocities also prefer a different periastron angle, and its companion is too bright
  for its mass.
- HD 338428 was a lead because its velocity-only amplitude exceeded the joint amplitude. The free fit gives
  `eta = 1.046 ± 0.028`. The excess was not significant.
- `6130526062213402752` and `1572059224062678528` have companions near 2.1 Msun in the fit. Their periods exceed the
  data span by several times. These masses are not measurements.

In simulations, the old fit can move the error into the astrometry and then fail the `tuwe_orbit > 3` screen. We found
no confirmed case among these 114 stars.

## Limits

- `eta` assumes that Gaia measures the velocity of one star. Blended lines reduce the amplitude and raise `eta`.
- The two data channels come from one mission. They are not an independent confirmation.
- `eta` errors are local. The bootstrap keeps one starting orbit and does not search other periods.
- `verify.py` still estimates the dilution error without the amplitude and inclination terms. It reports 0.005 for
  J1111+5515. The correct value is 0.013. The catalog and its decisions have not changed in this work.

## Reproduce

```bash
PYTHONPATH=. .venv/bin/python scripts/dilution_survey.py data/discoveries.db data/scout-2026-12-14/scout.db \
  --out results/dilution-2026-12-25/survey.csv
PYTHONPATH=. .venv/bin/python scripts/dilution_stress.py data/raw/hunt_sb1_compact/843829411442724864 \
  --start 32.144 0.021 4.33 --m1 1.15 0.05 --g 10.5523 --out results/dilution-2026-12-25/j1111+5515.json
```

Mass-luminosity table: [Mamajek dwarf sequence](https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt)
(Pecaut & Mamajek 2013).
