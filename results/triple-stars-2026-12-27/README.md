# A search for triple stars finds a second candidate

We searched 67,145 light curves for three stars that all eclipse. The search found two known triple stars again and
two new candidates.

## Results

1. **A second candidate.** Gaia DR4 `2325938753170457216` (TIC 77020410, G = 11.7) has small dips from a close pair. It also has
   two wide dips on the date that its 231-day Gaia orbit predicts.
2. **The search works on known stars.** It found TIC 321978218 and TIC 295741342, which are published triples. We did not
   tell the search about them.
3. **The first candidate came back.** The search also found `2950766334789742080`, which we
   [reported before](../drip-finds-2026-12-27/README.md). Its next event is near 22 January 2027.
4. **ZTF saw three more of our eclipsing stars again**, one or more orbits later.

![Four triple stars in one TESS sector each](four.svg)

## The new candidate

| Quantity | Value |
| --- | --- |
| Position (J2000, degrees) | 353.6207, -31.1833 |
| Outer period, Gaia | 230.76 ± 0.10 days |
| Outer orbit, Gaia | eccentricity 0.20, inclination 90.5 degrees |
| Period of the pair | about 17.45 days, with two eclipses in each period |
| Dips of the pair | about 0.9% deep, 8.3 to 9.2 days apart |
| Wide dips (BJD) | 2460192.29 (3.3%) and 2460195.96 (2.9%) |
| Date from the Gaia orbit (BJD) | 2460192.73 ± 1.94 |

**Explanation.** Two stars go around each other in about 17 days and make the small dips. A third star goes around the pair in
231 days. The two stars of the pair pass the line to the third star at different times, so there are two wide dips.

**The dips come from this star.** In the TESS images, the two wide dips and three small dips are within 0.1 pixel of the star.
The nearest star that is bright enough is about 2 pixels away.

**Next event.** The Gaia period gives 22 June 2027 for the middle of the two wide dips. The error is a few days, because the
positions of the two stars of the pair change the times. The star is then 107 degrees from the Sun.

**What we do not know.**

- TESS observed only one outer event. A second event is necessary to confirm the outer period.
- The times of the small dips do not fit one exact period. The largest difference is 0.14 days. The pull of the third star can
  cause this, but we did not test it.
- The masses and the sizes need a full model and velocities.
- ZTF cannot help, because the star is too far south.

**Is it known?** VSX and five tables of eclipsing binaries have no entry. Seven papers about such triples do not name the star:
[2111.10074](https://arxiv.org/abs/2111.10074), [2204.02539](https://arxiv.org/abs/2204.02539),
[2309.01639](https://arxiv.org/abs/2309.01639), [2403.12041](https://arxiv.org/abs/2403.12041),
[2510.04565](https://arxiv.org/abs/2510.04565), [2605.20080](https://arxiv.org/abs/2605.20080),
[2610.31200](https://arxiv.org/abs/2610.31200). SIMBAD was not available.

## The method

1. Find short dips that repeat inside a TESS sector. This uses no information from Gaia.
2. Remove the light of the close pair.
3. Look for other dips on the dates from the long Gaia orbit, with the same rule as for our eclipsing stars.
4. Do step 3 again on six wrong dates. This counts the chance results.
5. Find which star makes each dip in the TESS images.

| Step | Stars |
| --- | --- |
| Light curves searched | 67,145 |
| With a possible close pair | 1,309 |
| With a dip on a predicted date | 16 |
| With a dip on a wrong date, average of six | 1 |
| All tested dips are on the star | 4 |

**Most of the 16 are not triple stars.** In seven of them, at least one dip of the pair comes from a neighbour star. In the
other five, the image test is not clear, so we do not call them candidates.

## Eclipses seen again by ZTF

ZTF is a telescope on the ground. It observed nine of the
[36 stars in the first report](../drip-finds-2026-12-27/README.md) well enough for a test. Four stars show the eclipse again.

| Gaia DR4 | Period from TESS and ZTF (days) |
| --- | --- |
| `1054338952758811392` | 70.737 ± 0.012 |
| `1947288973162216192` | 208.82 |
| `2950766334789742080` (triple candidate) | 116.15 |
| `3127961498418187392` | 72.608 ± 0.010 |

We called `1947288973162216192` doubtful in the first report. The ZTF data support a real eclipse.

## Limits

- Both new stars are candidates.
- We changed the rules of the pair search while we looked at its results. The rule for the dip on the predicted date did not
  change. The wrong dates use the same rules, so the comparison is fair, but the number of known triples that the search
  finds is not an independent measurement.
- The search misses pairs with a period longer than about 11 days, unless both eclipses are similar. It gave 8.3 days for the
  pair of the new candidate. We found 17.45 days from the times of the dips.
- The search needs a TESS observation on the date of the outer eclipse.

## Files

- [stars.csv](stars.csv): the 16 stars, their orbits and the result of the image test.

## How to repeat

```bash
export PYTHONPATH=.
python -m scripts.triple_eclipses --stars stars.csv --curves <folders> --out scan.csv
python -m scripts.drip status    # the engine now does this search for each new star
```
