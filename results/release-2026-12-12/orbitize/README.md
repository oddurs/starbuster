# Gaia BH3 along-scan comparison

The [R2 test](../../../docs/research-2026-12-12/inference.md#proposed-implementation-order-and-acceptance-tests)
passed on six fixed orbits. The largest difference was 7.24 × 10⁻¹² mas
(3.07 × 10⁻¹⁰ formal standard deviations, rounded up).
[Results](comparison.json) cover 62 transit averages from 527 of 558
input CCD measurements. Both programs used the same retained rows.
The [orbitize! tutorial](https://orbitize.readthedocs.io/en/latest/tutorials/Gaia_DR4_BH3.html)
uses a different reduction. Its transit count is not a target here.

**The reduction matters.** On the same retained CCDs, the orbitize!
[median and bootstrap](https://github.com/sblunt/orbitize/blob/f569658d603405fe86e1bc4875a336772fdc43f3/orbitize/read_input.py)
(500 resamples, seed 0, IPD error floor) and Stjarna inverse-variance
averages differed by 0.0127 mas in median absolute position and up to
0.0535 mas. The median ratio of orbitize! to Stjarna formal errors was
1.324. This comparison does not determine which errors are better calibrated.
The test covers neither RVs nor posterior coverage.

## Replay

Use the project environment with Python 3.13.18, NumPy 2.5.5, pandas 3.1.2,
SciPy 1.18.1 and Astropy 8.0.3. Supply the Gaia epoch astrometry CSV with
the file digest in [comparison.json](comparison.json). The benchmark
checks the file and seven Python modules from
[orbitize! 4.0.1](https://github.com/sblunt/orbitize/tree/f569658d603405fe86e1bc4875a336772fdc43f3)
([BSD-3-Clause](https://github.com/sblunt/orbitize/blob/f569658d603405fe86e1bc4875a336772fdc43f3/LICENSE)).
The module digest covers their concatenated bytes in the order below.
Run from the repository root.

```bash
set -eu
ref=$(mktemp -d)
mkdir "$ref/orbitize"
base=https://raw.githubusercontent.com/sblunt/orbitize/f569658d603405fe86e1bc4875a336772fdc43f3
curl -fsSL "$base/LICENSE" -o "$ref/LICENSE"
for name in __init__ basis gaia kepler lnlike priors read_input; do
    curl -fsSL "$base/orbitize/$name.py" -o "$ref/orbitize/$name.py"
done
PYTHONPATH=".:$ref" .venv/bin/python -B results/release-2026-12-12/orbitize/compare.py \
    data/raw/4318465066420528000.epoch_astrometry.csv
```

## Conventions and limits

Stjarna fits the 12-parameter model with a 6000-day period cap.
It restores the saved mask and fixes the jitter and linear coefficients
(α*, δ, parallax, proper motions in α* and δ, then A, B, F, G).
Two synthetic cases replace only the eccentricity with 0 or 0.92.
For all three cases orbitize! also shifts both ω and Ω by 180°.
Stjarna's Thiele–Innes coefficients remain invariant under that shift.

The [Kepler solver](https://github.com/sblunt/orbitize/blob/f569658d603405fe86e1bc4875a336772fdc43f3/orbitize/kepler.py)
receives the primary orbit under a dark-companion assumption. Its axis in
au equals the angular axis divided by parallax. An effective mass sets the
same period at that axis. It has no interpretation as the total system mass.
Periastron phase equals the fitted periastron time in days divided by period,
modulo one, from MJD 57936.375 TCB. The model projects east and north
offsets onto the sine and cosine of the scan angle.

The [DR4 likelihood](https://github.com/sblunt/orbitize/blob/f569658d603405fe86e1bc4875a336772fdc43f3/orbitize/gaia.py#L608-L672)
returns a sum. To recover each positional difference, center the data on
Stjarna's prediction and vary one centroid by ±1 mas. Multiply the change
in Gaussian log likelihood by the row variance divided by 2 mas.
Variance includes jitter. The R2 limits are 0.001 mas and 1% of each
formal error before jitter. An additional numerical check requires the
absolute difference in normalized total log likelihood on observed data
to stay below 10⁻⁶. The largest observed difference was 5.74 × 10⁻⁸.
