# Census of companion light in Gaia DR4

Gaia DR4 gives a photocentre orbit and a velocity orbit for 334,802 stars. The ratio of the two host orbits measures the
light of the companion. `eta = 1` means that the companion is dark. `eta < 1` means that the companion emits light. The
method is in the [dilution report](../dilution-2026-12-25/README.md). This run applies the test to every star and reports
each companion above 1.2 Msun.

## Results

1. **863 stars have a companion that is too faint to be one star.** The companion emits light. A single main-sequence star
   with the measured mass would emit more. These are candidate hidden close pairs. The list is in
   [hidden-pairs.csv](hidden-pairs.csv).
2. **86 of the 863 contain a known eclipsing binary.** The eclipse period is less than one fifth of the orbital period, so
   the eclipse is not from the orbit. Only 1 of 12,000 control stars with a light companion has such an eclipse.
3. **19 companions are dark after every test in this census.** Their masses are 1.2 to 1.5 Msun. All 19 were already
   listed by other authors.
4. **Eight luminous companions are also too faint for two main-sequence stars.** A white dwarf with one faint star, or
   three stars, can explain each of them.
5. **Gaia-BHOI-065 has a luminous companion.** `eta = 0.273 ± 0.029`. A single black hole gives 1. This confirms an earlier
   result by another method.

## Counts

| Step | Stars |
| --- | --- |
| Photocentre orbit and velocity orbit with periods within 5% | 334,802 |
| Gaia host mass available | 309,911 |
| Passed the quality cuts | 161,011 |
| Companion above 1.2 Msun | 13,830 |
| Luminous companion | 7,395 |
| Undecided | 5,901 |
| Dark companion (19 after every test) | 33 |
| `eta` above 1 by more than 3 standard errors | 1 |

## Hidden pairs

A star enters the list if it passes three tests for each of two host masses. The first mass is Gaia's binary mass. The
second is Gaia's single-star (FLAME) mass.

- `eta` is below 1 by more than 3 standard errors.
- One main-sequence star cannot give the measured `eta` and velocity amplitude, even if unresolved double lines reduce the
  amplitude.
- The companion mass is at most 2.75 Msun, which is the limit of the star table.

The list finds J0107-2827 again (`5033197892724532736`). The
[light test of published candidates](../sb1-light-2026-12-25/README.md) found that system from epoch data.

### Eclipses

We matched the stars with `gaiadr4.vari_eclipsing_binary`.

| Sample | Stars | Inner eclipsing binary |
| --- | --- | --- |
| Hidden-pair list | 863 | 86 |
| Control: companions of 0.1 to 0.6 Msun, random sample | 12,000 | 1 |
| Other luminous companions up to 2.75 Msun | 5,648 | 76 |

The control matched in apparent and absolute magnitude predicts 0.08 eclipsing binaries. We found 86. The eclipsing pairs
are therefore in the companions and are not chance blends.

The third row needs care. The raw rates are 10.0% and 1.35%, but most stars in that row have a giant host that hides an
eclipse. At equal host brightness the hidden-pair list has 86 against 73 expected, an odds ratio of 1.4. The strict test
rejects many real pairs. The list is not complete.

46 of the 86 are in the
[catalogue of 339 candidate compact triples by Doos (2026)](https://zenodo.org/records/25327250). A later search found 85 of
the 86 in public timing records, 71 of them in the
[eclipse timing catalogue of 24 December 2026](https://zenodo.org/records/25597508). We do not claim these systems as new.

The [timing run](../pair-clock-2026-12-25/README.md) tests all companions of this census for a signal that follows the orbit.
It confirms 14 candidates of this list that have no eclipsing binary in Gaia.

### Check with epoch data

We drew 28 stars at random from an earlier version of the list. 22 of them stay in the final list. The fit failed for one.
All other 21 have `eta` above the single-star value by more than 6 standard errors. 19 exclude a dark companion at 3
standard errors. The other two give 2.7 and 2.5.

## Companions too faint for two stars

The last column is the largest `eta` that two main-sequence stars can give. The interval is a 95% bootstrap range from 100
samples. Data splits and samples are in [faint-companions.json](faint-companions.json).

| Gaia DR4 | G | Period (d) | Host (Msun) | Companion (Msun) | eta from epoch data | 95% range | Two stars |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `264303839196654208` | 13.8 | 1593 | 1.49 | 2.22 | 0.731 ± 0.072 | 0.62 to 0.92 | 0.46 |
| `477283708266106752` | 12.5 | 793 | 1.54 | 2.55 | 0.472 ± 0.038 | 0.41 to 0.53 | 0.32 |
| `1125337614021152256` | 8.5 | 1322 | 2.17 | 2.57 | 0.911 ± 0.016 | 0.90 to 0.92 | 0.80 |
| `2942881977422996224` | 12.9 | 1142 | 1.10 | 1.75 | 0.706 ± 0.042 | 0.64 to 0.77 | 0.47 |
| `3686039034776012672` | 13.1 | 1474 | 0.84 | 1.65 | 0.572 ± 0.047 | 0.50 to 0.64 | 0.24 |
| `4582499727085787904` | 12.1 | 243 | 1.75 | 2.19 | 0.783 ± 0.050 | 0.69 to 0.86 | 0.62 |
| `5391274607595496064` | 12.8 | 769 | 0.95 | 1.87 | 0.444 ± 0.035 | 0.39 to 0.49 | 0.15 |
| `6091975840215341696` | 12.6 | 2652 | 1.15 | 1.99 | 0.523 ± 0.042 | 0.46 to 0.62 | 0.32 |

- `2942881977422996224` contains a known 0.254-day eclipsing binary. A third body or a wrong host mass must explain its low
  light. This shows that the result does not prove a white dwarf.
- `5391274607595496064` has a poor astrometric fit in Gaia (goodness of fit 6.7) and a mass warning.
- `264303839196654208` has a wide bootstrap range. Its upper limits are weak.
- The strongest target is `3686039034776012672`. Its companion has 1.6 to 1.7 Msun and gives about 40% of the host light.

## Dark companions

33 heavy companions agree with `eta = 1` and exclude two main-sequence stars for Gaia's binary host mass. 19 also pass with
the FLAME host mass and with unresolved double lines. A dark companion near 1.3 Msun can be a massive white dwarf or a
neutron star. This test cannot separate them.

| Gaia DR4 | Period (d) | Eccentricity | Host (Msun) | Companion (Msun) | Companion, FLAME host | eta, Gaia table | eta, epoch data |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `1957170078000152064` | 10.7 | 0.01 | 0.80 | 1.25 | 1.30 | 1.033 ± 0.028 | 1.035 ± 0.027 |
| `5583084926455785728` | 16.6 | 0.00 | 0.92 | 1.27 | 1.31 | 0.984 ± 0.041 | 0.992 ± 0.040 |
| `5664610032864516608` | 34.8 | 0.01 | 1.20 | 1.37 | 1.28 | 1.000 ± 0.028 | 1.012 ± 0.025 |
| `1029970820150687488` | 36.0 | 0.02 | 1.00 | 1.33 | 1.36 | 0.989 ± 0.029 | 0.984 ± 0.027 |
| `5291335872578550400` | 38.5 | 0.02 | 0.84 | 1.25 | 1.31 | 1.036 ± 0.036 | 1.032 ± 0.036 |
| `2828547783337411200` | 39.8 | 0.05 | 0.87 | 1.37 | 1.41 | 0.971 ± 0.024 | 0.976 ± 0.023 |
| `2350600421024487680` | 44.5 | 0.11 | 0.98 | 1.31 | 1.32 | 1.014 ± 0.042 | 1.001 ± 0.037 |
| `1522897482203494784` | 45.5 | 0.05 | 0.71 | 1.31 | 1.33 | 1.004 ± 0.016 | 1.005 ± 0.016 |
| `6475655404885617920` | 46.1 | 0.01 | 0.89 | 1.46 | 1.49 | 0.956 ± 0.030 | - |
| `3798169910636154368` | 48.6 | 0.04 | 0.62 | 1.43 | 1.44 | 0.981 ± 0.051 | 1.006 ± 0.049 |
| `343331100005596800` | 51.3 | 0.03 | 0.92 | 1.28 | 1.31 | 1.027 ± 0.040 | 1.008 ± 0.036 |
| `1106573382943852032` | 101.6 | 0.71 | 0.86 | 1.35 | 1.40 | 1.009 ± 0.044 | 0.994 ± 0.038 |
| `971037679800084224` | 165.2 | 0.49 | 1.23 | 1.34 | 1.37 | 1.005 ± 0.022 | 1.003 ± 0.023 |
| `6012744383779376640` | 345.0 | 0.40 | 0.63 | 1.35 | 1.59 | 0.941 ± 0.048 | 0.950 ± 0.046 |
| `5446310318525312768` | 886.5 | 0.25 | 1.10 | 1.36 | 1.39 | 1.017 ± 0.023 | 1.017 ± 0.022 |
| `1801110822095134848` | 890.9 | 0.61 | 0.87 | 1.35 | 1.44 | 1.001 ± 0.046 | 0.995 ± 0.038 |
| `2436461352756899200` | 971.9 | 0.64 | 1.21 | 1.32 | 1.36 | 0.998 ± 0.024 | 0.997 ± 0.020 |
| `7785921009746688` | 1761.2 | 0.73 | 1.12 | 1.39 | 1.64 | 0.966 ± 0.027 | 0.970 ± 0.027 |
| `6706374111666408960` | 3658.2 | 0.52 | 0.85 | 1.39 | 1.53 | 1.003 ± 0.039 | 1.007 ± 0.025 |

- Four of these stars were compact-object candidates before DR4: `1522897482203494784` (J1314+3818) and
  `6475655404885617920` (J2034-5037) in Yamaguchi et al. (2024), and `1801110822095134848` and `5446310318525312768` in
  [El-Badry et al. (2024)](https://arxiv.org/abs/2405.00089).
- All 13 dark systems with a period below 60 days have an eccentricity of 0.11 or less. The five binaries of
  [Yamaguchi et al. (2024)](https://arxiv.org/abs/2309.15905) have the same property.
- `394364416814138112`, `1862004838374674688` and `5528966448746884224` had no earlier listing in our search. None of them is
  secure. The FLAME host mass allows a pair of stars, so we do not claim a dark companion.

We searched for the 33 stars in Zenodo, public GitHub code, nine preprints and the Gaia black hole table. Zenodo and GitHub
contain many new lists from December 2026, for example
[Mathur (2026)](https://zenodo.org/records/25344574). Our search is not complete.

## Gaia-BHOI-065

Gaia lists `2922533968571295488` as a black hole candidate with confidence 2. Its period is 42.5 days and its companion mass
is at least 5.4 Msun. Epoch data give `eta = 0.273 ± 0.029`. The 95% bootstrap range is 0.218 to 0.333. A luminous star
supplies much of the light. [Singh (2026)](https://zenodo.org/records/25489461) refuted the candidate first, from
light-curve variation at half the orbital period. Our result uses only positions and velocities. The samples are in
[bhoi-065.json](bhoi-065.json).

## Calibration

52,362 good stars have a companion of 0.1 to 0.5 Msun and a host above 0.8 Msun. Such a companion emits almost no light.

- The median `eta` is 0.987.
- 0.07% of the values lie more than 3 standard errors above 1. A normal distribution gives 0.13%.
- Epoch fits agree with the census. The mean difference is 0.003 for 31 dark systems and 0.007 for 37 luminous ones.

## Choices made after the first look

The quality cuts and the class rule came first. We then added these items:

- a parallax offset of 0.06 mas, from the calibration stars. It agrees with Gaia's own tentative bias;
- the error scale of 1.0, from the same stars;
- the FLAME host mass, the test for blended lines, the hidden-pair test and the eclipse check.

The hidden-pair test first accepted companions above 2.75 Msun, where the star table has no light. We removed 379 such
stars.

## Limits

- The hidden-pair test uses a main-sequence table for solar metallicity. Metal-poor stars and wrong host masses change it.
- A chance blend with a faint star lowers `eta`. A dark companion with such a blend can enter the hidden-pair list.
- `6475655404885617920` failed in the epoch fit here. An earlier epoch fit gives `eta = 0.993 ± 0.024`.
  `6328149636482597888` has no epoch check.
- Epoch data and the orbit table come from the same mission. The epoch check tests our fit, not Gaia.

## Reproduce

```bash
export PYTHONPATH=.
fetch="uv run --no-sync --with pyarrow==26.0.1 python scripts/census_fetch.py"
$fetch orbits --out orbits.csv
$fetch masses --out masses.csv
.venv/bin/python scripts/orbit_census.py measure orbits.csv masses.csv --out good.csv --heavy heavy.csv
$fetch photometry --stars heavy.csv --out photometry.csv
$fetch eclipses --stars heavy.csv --out eclipses.csv
.venv/bin/python scripts/orbit_census.py classify heavy.csv photometry.csv eclipses.csv --out classes.csv
```

[dark.csv](dark.csv) and [hidden-pairs.csv](hidden-pairs.csv) are the matching rows of `classes.csv`. The epoch checks are in
[epoch-check-dark.csv](epoch-check-dark.csv) and [epoch-check-luminous.csv](epoch-check-luminous.csv), with input hashes.
