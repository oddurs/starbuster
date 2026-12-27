# Eclipses on the dates that Gaia predicts

Gaia DR4 gives the full orbit of many double stars. If we see the orbit edge-on, one star must cross the other on a date
that we can calculate. We calculated these dates for the stars of the [orbit census](../orbit-census-2026-12-25/README.md)
and looked for the dip in TESS light curves.

## Results

1. **922 stars eclipse on the predicted date.** TESS observed 5,976 stars on such a date. The same search on six wrong dates
   gives 17 stars on average.
2. **163 of them have no earlier record that we found.** 56 of the 163 have periods above 100 days. The longest is 352 days.
3. **418 others are named in files that other groups published recently.** Many of these files list eclipses. Others only
   list the star. We do not claim these stars.
4. **337 are in a published catalogue** of variable or eclipsing stars.
5. **4 dips look like an instrument effect.** We mark them as doubtful.

![TESS light curves of 12 stars around the predicted eclipse, without an earlier record in our search.](eclipses.svg)

The blue line is the predicted time. The band is its error (one standard deviation).

## Earlier work

The method is not new. Several groups ran the same kind of search after Gaia DR4 appeared:

- [Mukhanov](https://zenodo.org/records/24923266) lists the eclipses of 413 Gaia DR4 binaries. 183 of our stars are in that
  record.
- [Tekulapally](https://zenodo.org/records/25226268) lists 23 eclipsing binaries. 17 of them are in our list.
- [Kapsoulis](https://zenodo.org/records/25305276) gives periods for 176 long-period eclipsing binaries.
- [Juenemann](https://zenodo.org/records/25637048) publishes a catalogue of dips.
- [Banyal and Surya](https://zenodo.org/records/24547891) used Gaia DR3 orbits and TESS.
- [Wallner](https://zenodo.org/records/24985641) searched Gaia DR3 orbits in ASAS-SN and ZTF data.

This run adds 163 stars that we did not find in those records, and a count of its false detections. The `named_in` column of the table
gives the record of each star.

## Some of the stars without an earlier record

| Gaia DR4 | Name | G | Period (d) | Eccentricity | Dip (BJD) | Depth |
| --- | --- | --- | --- | --- | --- | --- |
| `3348390283883404160` | TYC 1299-634-1 | 8.0 | 142.88 | 0.70 | 2460239.7 | 0.9% |
| `2068184842182628864` | TYC 3161-479-1 | 9.2 | 99.72 | 0.01 | 2460366.1 | 3.1% |
| `3493660130964683776` | TYC 6101-490-1 | 9.8 | 67.91 | 0.79 | 2459297.8 | 12.5% |
| `72138137560244864` | TYC 634-996-1 | 9.9 | 96.44 | 0.31 | 2460214.5 | 6.4% |
| `343551513429985536` | TIC 402206075 | 11.9 | 351.99 | 0.78 | 2459887.6 | 4.0% |

[eclipses.csv](eclipses.csv) has all 922 stars, with the predicted date, the measured date and the status.

## Method

1. We start with stars brighter than G = 14.5 that have a good orbit in the census.
2. We calculate the time and the distance of closest approach on the sky. We repeat this with 2,000 orbits inside the Gaia
   errors. The result is the chance that the two discs touch.
3. We keep the 19,479 stars with a chance above 5%. 19,112 have a TESS light curve.
4. We search for a dip within two standard deviations of the predicted date. The window is at most 6 days or 8% of the
   period on each side.
5. A star passes if the dip has a significance above 20 and a depth above 0.2%. The dip must also be twice as strong and
   twice as deep as any dip on other dates.

We fixed the rule on 1,152 stars. We then opened the other stars.

| Stars | With data on a predicted date | Eclipse | Same search on wrong dates (mean of six) |
| --- | --- | --- | --- |
| All | 5,976 | 922 | 16.7 |
| Not used to fix the rule | 5,594 | 854 | 16.0 |

## Checks

- **Wrong dates.** We shift the predicted date by 17% to 83% of the orbit. The six shifts give 6 to 24 stars.
  [control.csv](control.csv) has the counts. About 2% of the 922 stars can thus be false.
- **View of each dip.** We looked at the light curve of all 728 stars without an entry in the variable star index. The
  4 doubtful stars come from this step.
- **Second eclipse.** 75 of the 163 stars show more than one eclipse, or an eclipse on both sides of the orbit. The other
  88 show one eclipse.
- **Earlier records.** We searched six catalogues: the variable star index (VSX), the Gaia DR4 table of eclipsing
  binaries, and four lists of TESS eclipsing binaries. We also searched the star numbers in 261 Zenodo records and in
  23 code repositories.

## Limits

- "No earlier record" means that our search found none. SIMBAD was not available, and we did not read the tables of all
  papers. Some large files in 7 Zenodo records were not read. A few of the 163 stars can thus be known.
- TESS pixels are large. A dip can come from a neighbour of the star. A [later test](../eclipse-calendar-2026-12-27/README.md)
  of the 163 stars without an earlier record found 152 dips on the correct star and none on a neighbour. We did not test
  the other stars.
- The search misses eclipses in stars with strong spots. `1436143918827699328` is an example: it eclipses on the predicted
  dates and does not pass.
- The masses in the table come from the census and not from the eclipses.

## How to repeat

```bash
export PYTHONPATH=.
python scripts/tess_fetch.py --stars stars.csv --out curves --max-sectors 40
python scripts/predicted_eclipses.py --orbits stars.csv --curves curves --out all.csv
python scripts/eclipse_figure.py --eclipses eclipses.csv --curves curves --stars <ids> --out eclipses.svg
```

`stars.csv` is the census table with the photometry of `scripts/census_fetch.py`.
