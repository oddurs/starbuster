# The drip engine

`scripts/drip.py` searches Gaia DR4 orbits for eclipses in small steps. A timer starts one step every 15 minutes.

## One step

1. Get the real brightness of the next 1,000 stars, if fewer than 1,000 stars are ready.
2. Take the 50 stars with the best chance to show an eclipse. Up to 10 of them are stars that wait for new TESS data.
3. Read their TESS light curves and apply the rule of `scripts/predicted_eclipses.py`. The rule does not change.
4. Apply the same rule on six wrong dates. This counts the false detections.
5. For each find, look in six catalogue tables and in the Gaia eclipsing binaries, and test the pixels.
6. Delete the light curves of the stars without a find.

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
journalctl --user -u starbuster-drip -n 20        # messages
systemctl --user stop starbuster-drip.timer       # pause until the next start of the computer
systemctl --user disable --now starbuster-drip.timer    # stop
```

The state is in `data/drip/drip.db`. If an archive is down, the stars stay in the queue. After five failures a star gets the
state `failed`.
