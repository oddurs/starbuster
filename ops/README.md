# The drip engine

`scripts/drip.py` searches Gaia DR4 orbits for eclipses in small steps. A timer starts one step every 15 minutes.

## The lanes

| Lane | Orbit | What is unknown |
| --- | --- | --- |
| `new orbit` | Movement on the sky, no velocity | Which star is in front |
| `velocity` (four ranges of period) | Velocity, no movement on the sky | The inclination |
| `census` | Both. These stars had no TESS data on a predicted date | Nothing |

A lane that gave more uncatalogued eclipses in its last 400 searches gets more places in the next step. Each lane keeps at
least one place.

The dates of the velocity lanes are tested with 665 eclipsing binaries of Gaia DR4. Half of the eclipses are within 0.8% of
the period of the predicted time. The errors in the archive are about 1.4 times too small, so the engine multiplies them by 1.5.

## One step

1. Get the real brightness of the next 1,000 stars of a lane, if a lane has fewer than 500 stars that are ready. Set the
   known Gaia eclipsing binaries aside.
2. Take 100 stars with the best chance to show an eclipse. Up to 20 of them are stars that wait for new TESS data.
3. Read their TESS light curves and apply the rule of `scripts/predicted_eclipses.py`. The rule does not change.
4. Apply the same rule on six wrong dates. This counts the false detections.
5. Look for a triple star with `scripts/triple_eclipses.py`: a close pair that eclipses, and more dips on the predicted date.
   Test in the images that all dips come from the star. Most candidates fail, because the pair is a neighbour.
6. For each find, look in six catalogue tables and in the Gaia eclipsing binaries, and test the pixels.
7. Look for more eclipses of one find in the ZTF survey, with `scripts/ztf_check.py`. The archive is slow, so each step takes
   one star. ZTF sees only stars north of -28 degrees and fainter than G = 11.8.
8. Delete the light curves of the stars without a find.

A star without data on a predicted date returns after 45 days, because TESS adds a sector each month. Thus the queue does
not end.

## What the engine does not do

- It does not publish. A find is a candidate until a person looks at it.
- It does not search papers, SIMBAD or the files of other groups. Do that before you call a star new.

## Install

```bash
export PYTHONPATH=.
uv run --no-sync --with pyarrow==26.0.1 python -m scripts.drip fill    # once: reads about 2 GB from the Gaia archive
cp ops/starbuster-drip.* ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now starbuster-drip.timer
```

The service expects the repository in `~/Code/starnoodle`. It has the lowest priority, at most one processor core and
2 GB of memory.

## Use

```bash
python -m scripts.drip status                     # queue, finds, false detections, last runs
python -m scripts.drip export --out finds.csv     # all finds
python -m scripts.drip draw --out finds.svg        # light curves of the newest unlisted finds
journalctl --user -u starbuster-drip -n 20        # messages
systemctl --user stop starbuster-drip.timer       # pause until the next start of the computer
systemctl --user disable --now starbuster-drip.timer    # stop
```

The state is in `data/drip/drip.db`. If an archive is down, the stars stay in the queue. After five failures a star gets the
state `failed`.
