# Hidden light in published compact-object candidates

[El-Badry et al. (2026)](https://arxiv.org/abs/2608.06453) list 151 Gaia DR3 velocity binaries as initial compact-object
candidates. Velocities alone give a minimum companion mass. They cannot separate one dark companion from a close pair of
stars. The authors expect that Gaia DR4 positions "will enable direct constraints on the flux ratio". This run makes that
test. The method is in the [dilution report](../dilution-2026-12-25/README.md): `eta = 1` means a dark companion and
`eta < 1` means a companion that emits light.

## Results

1. **Most open candidates are not dark.** The paper gives no contaminant label to 21 of the 151 stars. The rule can judge 16
   of them. 15 have companion light above 3 standard errors. One is undecided. None is dark.
2. **J0107-2827 (`5033197892724532736`) is probably not a white dwarf binary.**
   [Yamaguchi et al. (2024)](https://arxiv.org/abs/2309.15905) published it as an ultramassive white dwarf candidate and
   stated that a tight main-sequence pair was not excluded. We measure `eta = 0.675 ± 0.038`. A dark companion is 8.6
   standard errors away. Two equal main-sequence stars give 0.65.
3. **J2034-5037 (`6475655404885617920`) is dark.** The inclination is 92.0° ± 0.7° and the companion mass is
   1.42 ± 0.03 Msun. The published value was a minimum mass, 1.418 ± 0.033 Msun. `eta = 0.993 ± 0.024`. A main-sequence
   pair gives at most 0.53. [Mathur (2026)](https://zenodo.org/records/25365190) gave a true mass of 1.43 (1.39 to 1.47)
   Msun earlier, on 17 December 2026.

## The five published ultramassive white dwarf candidates

Host masses come from the published SED fits with an error of 0.05 Msun. The companion mass uses the published
ground-based mass function and our inclination.

| System | Inclination | Companion mass (Msun) | eta | Faintest main-sequence pair | Result |
| --- | --- | --- | --- | --- | --- |
| J1111+5515 | 93.0° ± 1.0° | 1.37 ± 0.03 | 1.006 ± 0.013 | 0.90 | Dark |
| J2034-5037 | 92.0° ± 0.7° | 1.42 ± 0.03 | 0.993 ± 0.024 | 0.53 | Dark |
| J1314+3818 | 99.3° ± 0.2° | 1.31 ± 0.05 | 1.009 ± 0.006 | 0.28 | Dark. The paper already gave the inclination and mass. |
| J2117+0332 | 80.1° ± 2.3° | 1.28 ± 0.03 | 1.008 ± 0.060 | 0.89 | Consistent with dark. A pair is 2 standard errors away. |
| J0107-2827 | 120.2° ± 2.4° | 1.62 ± 0.08 | 0.675 ± 0.038 | 0.65 | Luminous |

J0107-2827 uses the ground-based velocity amplitude of 43.37 km/s. The Gaia amplitude gives `eta = 0.691 ± 0.039`.

### Checks on J0107-2827

- The Gaia DR4 orbit table gives `eta = 0.700` from its own orbit solution.
- The 95% bootstrap interval is 0.627 to 0.758 from 500 samples ([j0107-2827.json](j0107-2827.json)).
- Six data splits give 0.61 to 0.72. The first half alone is weak (± 0.48).
- A resolved star lies 2.21 arcsec away. Its light could dilute the signal if it entered the window. We split the transits
  by scan direction at 12 angles. All values agree with 0.69 within their errors. Gaia flags no transit as blended.
- The companion mass exceeds the Chandrasekhar limit for one white dwarf. A main-sequence pair of 0.81 Msun each fits the
  mass and the light. A dark object with one star of about 0.9 Msun also fits the light.
- The published spectra fit one star. A pair must supply about 20% of the G light. Disentangled spectra or an infrared
  search for the pair can test this result.

## Open candidates

| Gaia DR3 | G | Period (d) | Inclination (deg) | eta | eta from Gaia table | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| `497238847877377792` | 12.43 | 833.5 | 120.5 | 0.202 ± 0.011 | 0.206 | luminous |
| `4918705781283781888` | 12.07 | 596.8 | 66.4 | 0.364 ± 0.015 | 0.362 | luminous |
| `3099898285186795136` | 12.43 | 139.7 | 119.8 | 0.398 ± 0.028 | 0.394 | luminous |
| `3331748140308820352` | 12.72 | 223.8 | 121.4 | 0.501 ± 0.064 | 0.536 | no_host_mass |
| `5353377151908876032` | 12.18 | 76.7 | 76.1 | 0.515 ± 0.053 | 0.523 | luminous |
| `5218112727494813952` | 12.47 | 140.1 | 80.4 | 0.729 ± 0.110 | - | imprecise |
| `263578264603666560` | 12.08 | 819.2 | 72.6 | 0.736 ± 0.024 | 0.734 | luminous |
| `3181749813403569792` | 12.58 | 332.1 | 78.8 | 0.742 ± 0.028 | 0.740 | luminous |
| `1553851414586014720` | 11.71 | 373.5 | 83.9 | 0.746 ± 0.034 | - | luminous |
| `556131091543510656` | 12.63 | 604.9 | 95.9 | 0.761 ± 0.115 | - | period_mismatch |
| `5728328827639713792` | 12.51 | 865.4 | 76.2 | 0.775 ± 0.057 | 0.796 | luminous |
| `5532246425068569216` | 12.66 | 467.2 | 97.3 | 0.782 ± 0.036 | 0.777 | luminous |
| `1010268155897156864` | 12.67 | 277.4 | 91.0 | 0.816 ± 0.055 | 0.807 | luminous |
| `2937304807768040576` | 10.67 | 182.6 | 76.4 | 0.836 ± 0.012 | 0.842 | luminous |
| `3431326755205579264` | 10.73 | 120.8 | 98.4 | 0.853 ± 0.018 | 0.854 | luminous |
| `4585703222934685312` | 10.83 | 1123.3 | 88.2 | 0.876 ± 0.011 | 0.873 | period_mismatch |
| `2495385486559385216` | 11.67 | 78.7 | 102.2 | 0.884 ± 0.028 | - | luminous |
| `3038922973781177984` | 9.64 | 58.8 | 81.9 | 0.905 ± 0.022 | 0.908 | luminous |
| `5402382213356987520` | 12.12 | 333.1 | 94.9 | 0.906 ± 0.023 | 0.924 | luminous |
| `6412946511542005376` | 12.12 | 403.2 | 81.4 | 0.933 ± 0.033 | 0.931 | undecided |
| `6217167780337157888` | 12.12 | - | - | - | - | fit_failed |

"Luminous" does not depend on the host mass. The type of the luminous companion does. Our host masses come from the
paper's main-sequence cut and are too high for evolved stars, so we do not assign types.

## Does the method return 1 for a dark companion?

The control sample is the 41 stars in the paper's astrometric list with confirmed orbits. Nine meet the `eta` error limit
of 0.10 and the period check. Eight agree with 1 within 1.7 standard errors.

The ninth, `1581117310088807552`, is a false "luminous" result (`eta = 0.22 ± 0.03`). It has nine velocities at G = 14.5
and a companion mass of 60 Msun in the fit. The fixed rule has no guard against sparse velocities. Every judged open or
white dwarf candidate has at least 23 velocities.

## Method

Labels and the rule in [sb1_light.py](../../scripts/sb1_light.py) were fixed before the first fit. J1111+5515 was already
known. The rule needs an `eta` error below 0.10 and a period within 5% of the published value. After the first run stopped,
we changed one line of behaviour: a nearly face-on orbit now records no companion mass. The Gaia table comparison came later
and changes no verdict.

147 of 151 stars have both epoch products in ESA's bulk archive. 56 stars received a dark, luminous or undecided verdict.

## Limits

- "Dark" in the survey is a screen. It includes `2928650650532606848` (`eta = 0.856 ± 0.062`), which contains a known
  0.61-day eclipsing pair.
- `3998734261904478848` has a wrong period. We used 696 d from DR3. The DR4 table gives 24 d.
- `4585703222934685312` fails the 5% period rule by a small margin (1123 d against 1068 d). Its `eta` is 0.876 ± 0.011.
- Epoch data and the Gaia orbit table come from the same mission. The table comparison tests our fit, not Gaia.
- Blended lines reduce the velocity amplitude and raise `eta`. The light estimates are therefore lower limits.
- We found none of these source IDs in nine recent preprints on related samples. That search was not exhaustive.

## Reproduce

`candidates.csv` and `orbits.csv` hold the paper's Table 8 and the matching rows of `gaiadr4.nss_two_body_orbit`.
`scripts/scout_epochs.py` contains the epoch downloader.

```bash
PYTHONPATH=. .venv/bin/python scripts/sb1_light.py candidates.csv raw --orbits orbits.csv \
  --out results/sb1-light-2026-12-25/survey.csv
```

[survey.csv](survey.csv) and [control.csv](control.csv) contain every star, including failures, with input hashes.
