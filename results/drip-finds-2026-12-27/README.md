# A triple star candidate and 35 eclipsing stars from the drip engine

The [drip engine](../../ops/README.md) searches Gaia orbits for eclipses in small steps. This is the first group of its finds.
Each light curve was reviewed after the automatic search.

## Results

1. **One star is probably three stars that all eclipse.** Gaia DR4 `2950766334789742080` (TIC 61344237, G = 12.8) has small
   dips each 8.68 days. It also has a group of three larger dips on the date that the 116-day Gaia orbit predicts.
2. **A second telescope saw the outer eclipse again.** ZTF recorded a dip of the same size 13 orbits later.
3. **The next group of dips is near 22 January 2027.** The star is then well placed for observers.
4. **35 more stars dip on their predicted date** and are in no catalogue that we searched. 34 light curves are clear. One is
   doubtful.

## The triple star candidate

![Light curves of the triple star candidate](triple.svg)

| Quantity | Value |
| --- | --- |
| Position (J2000, degrees) | 99.5624, -14.3552 |
| Outer period, Gaia | 116.00 ± 0.11 days |
| Outer period, from the two ZTF nights | 116.15 days |
| Time between small dips | 8.680 ± 0.002 days in both TESS sectors |
| Group of dips (BJD) | 2459219.8 (3%), 2459220.85 (18%), 2459222.6 (5%) |

**Explanation.** Two stars go around each other and make the small dips. A third star goes around the pair in 116 days. When
the third star and the pair are in line, each star of the pair can make its own dip. This gives a group of dips
with different widths. One pair of stars cannot make three different dips in three days.

**The dips come from this star.** We tested seven dips in the TESS images: the three large ones and four small ones. Each is
within 0.14 pixel of the star. The nearest star that is bright enough to make a dip is about 2 pixels away.

**ZTF.** There are 747 good measurements from 2018 to 2025. Four are more than 0.1 magnitudes too faint. They are from two
nights, 2021-01-06 and 2025-02-24. Each night has the dip in two colours. The first night is also in the TESS data.

**Next event.** The middle of the group is expected on 2027-01-22 with an error of about one day. The group is about four days
long, so observations from 20 to 24 January are useful. The deepest dip is about 0.2 magnitudes and lasts about 6 hours.

**What we do not know.** If the two eclipses of the pair are equal, the period of the pair is 17.36 days and not 8.68 days.
The masses and the sizes need a full model and velocities. One period does not connect the small dips of the two
TESS sectors exactly: the best whole number of cycles gives 8.671 days. The pull of the third star can cause this difference.

**Is it known?** VSX has no entry within 10 arcseconds. We also searched the text of seven papers about such triples
([2111.10074](https://arxiv.org/abs/2111.10074), [2204.02539](https://arxiv.org/abs/2204.02539),
[2309.01639](https://arxiv.org/abs/2309.01639), [2403.12041](https://arxiv.org/abs/2403.12041),
[2510.04565](https://arxiv.org/abs/2510.04565), [2605.20080](https://arxiv.org/abs/2605.20080),
[2610.31200](https://arxiv.org/abs/2610.31200)). None names this star. SIMBAD was not available.

## The 36 stars

![Light curves of the 36 finds](finds.svg)

The engine searched 1,268 stars with TESS data on a predicted date. 51 stars dip on that date. On six wrong dates the average is
1.7. So about two of the 51 can be chance. 36 of the 51 are on the correct star and in no catalogue that the engine searches.

The orbits are from 17 to 813 days. Six stars are brighter than G = 10. In `1947288973162216192` the dip is at the edge of a
gap in the data, so we call it doubtful.

## Limits

- All 36 are candidates. Most have one observed eclipse on this side of the orbit.
- The catalogues are VSX, five tables of eclipsing binaries and the Gaia DR4 eclipsing binaries. Other papers and
  community files can contain some of these stars.
- We removed 14 of the 761 ZTF measurements. ZTF flags them, or the image of the star has a bad fit (chi above 2).

## Files

- [finds.csv](finds.csv): the 36 stars, their orbits and their dips.
- [triple-ztf.csv](triple-ztf.csv): the ZTF measurements of the triple star candidate.

## How to repeat

```bash
export PYTHONPATH=.
python -m scripts.drip run                       # search the next stars
python -m scripts.drip draw --out finds.svg      # draw the newest finds
python -m scripts.drip export --out finds.csv    # all finds, also those in catalogues
```
