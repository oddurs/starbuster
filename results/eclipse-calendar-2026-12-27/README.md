# A calendar of new eclipses for 2027

The [predicted eclipse run](../predicted-eclipses-2026-12-27/README.md) found 163 eclipsing stars without an earlier record
in our search. This run answers two questions. Does the dip come from the star itself? When is the next eclipse?

## Results

1. **152 of the 163 dips are on the correct star.** No dip is on a neighbour. The other 11 are not decided.
2. **63 stars now have a period from the eclipses themselves.** The typical period is 200 times more exact than the Gaia
   period.
3. **The Gaia periods are correct.** The difference from the eclipse period is 1.1 times the Gaia error, as expected from
   chance.
4. **1,610 eclipses of 161 stars are predicted for 2027.** 916 of them, in 62 stars, have a calculated error below one hour.

## Eclipses to observe

These stars have a period from repeated eclipses. The date is the first eclipse of 2027 with a
depth above 2% and the star at least 60 degrees from the Sun.

| Gaia DR4 | G | RA (deg) | Dec (deg) | Middle (BJD as a date) | Error | Depth |
| --- | --- | --- | --- | --- | --- | --- |
| `1590863278078783488` | 11.0 | 223.378 | +49.087 | 2027-01-04 12:51 | 10 min | 3.3% |
| `3404186685061564288` | 9.9 | 84.349 | +22.459 | 2027-01-17 11:40 | 37 min | 7.8% |
| `5896792739381331200` | 10.6 | 211.953 | -53.725 | 2027-01-26 02:07 | 10 min | 18.5% |
| `1579076822666814208` | 11.1 | 197.194 | +59.028 | 2027-01-28 08:47 | 10 min | 6.6% |
| `450207237998808064` | 10.7 | 52.120 | +59.293 | 2027-02-01 11:31 | 10 min | 8.8% |
| `6365245303380284032` | 10.9 | 278.334 | -77.357 | 2027-02-11 00:31 | 10 min | 8.1% |

These stars are bright, but only one eclipse of this type is known. The period is from Gaia. A new observation would improve it.

| Gaia DR4 | G | RA (deg) | Dec (deg) | Middle (BJD as a date) | Error | Depth |
| --- | --- | --- | --- | --- | --- | --- |
| `3217649619669342720` | 10.2 | 83.703 | -1.041 | 2027-02-22 09:53 | 6.7 h | 4.4% |
| `3493660130964683776` | 9.8 | 181.368 | -20.969 | 2027-03-06 05:24 | 5.3 h | 23.4% |
| `3879686839430284800` | 10.2 | 148.686 | +11.104 | 2027-03-08 15:45 | 19.4 h | 35.2% |
| `4096892582698515968` | 10.3 | 276.159 | -17.237 | 2027-04-19 04:06 | 4.2 h | 27.9% |
| `2001895771485483520` | 9.9 | 340.335 | +51.976 | 2027-05-31 21:11 | 8.4 h | 5.5% |
| `2068184842182628864` | 9.2 | 308.470 | +42.606 | 2027-06-05 23:28 | 3.0 h | 4.1% |
| `72138137560244864` | 9.9 | 33.511 | +10.113 | 2027-09-12 12:17 | 15.6 h | 9.0% |

[forecast.csv](forecast.csv) has all 1,610 dates and the distance from the Sun. A date in BJD can differ by 8 minutes from the time on a clock (UTC).

## Method

**Place of the dip.** We take the TESS images before, during and after the dip. The difference shows where the light is
missing. We compare this place with the star and with each neighbour that is bright enough to make the dip.

**Time of the dip.** We fit a dip with straight sides to each eclipse. We use an eclipse only if TESS observed the way in and
the way out. This gives 404 times.

**Period.** The Gaia period must give the number of orbits between two eclipses without doubt. If it does not, we keep the
Gaia period.

## Checks

- **Hidden eclipses.** We removed the last eclipse and predicted it from the earlier ones, 45 times. The median miss is
  1.8 minutes. 90% are within 8 minutes. The largest miss is 1.8 hours.
- **The errors are too small.** 9% of the 45 misses are above three times the calculated error. The table above
  therefore uses at least 10 minutes. The file has the calculated errors.
- **One eclipse and the Gaia period.** We predicted 31 eclipses in this way. The median miss is 3.7 hours. All are within
  three times the error.
- **Neighbour test on known cases.** Simulated images with an eclipse in the target and in a neighbour give the correct
  answer.

## Limits

- 7 dips are on the star or on a close neighbour. In 3 stars there are too few good images. In `3875275362556911488` the
  images show only the start of the dip.
- A neighbour closer than about half a TESS pixel (10 arcseconds) can remain hidden if the TESS input catalogue does not
  list it.
- Two stars have a different period for the two sides of the orbit: `5749836615107224192` and `5240845680200773376`. A
  third star or a slow turn of the orbit can cause this. So can errors that are too small. We do not claim a cause.
- SIMBAD was still not available. A few of the 163 stars can thus be known.

## Files

- [pixels.csv](pixels.csv): the place of the missing light for each star.
- [times.csv](times.csv): the 404 measured eclipses.
- [elements.csv](elements.csv): the epoch and the period of each star. `front` means that the companion is in front.
- [forecast.csv](forecast.csv): the eclipses of 2027.

## How to repeat

```bash
export PYTHONPATH=.
python scripts/eclipse_pixels.py --eclipses eclipses.csv --status "no record found" --curves curves --images images --out pixels.csv
python scripts/eclipse_times.py --dips all.csv --orbits stars.csv --stars new.csv --curves curves \
  --start 2461406.5 --stop 2461771.5 --out .
```

`all.csv` is the output of `scripts/predicted_eclipses.py`. `new.csv` lists the 163 stars.
