# Orbital candidate evidence, 13 December 2026

This snapshot covers the 167 screened sources after the broadened 12 December discovery run. It records decisions for a selected cohort. It cannot establish survey completeness, discovery priority or independent confirmation. Every manuscript is an unsubmitted research draft. Author review and all recorded submission blockers still apply.

## Calibration limits

The frozen replay recovered 46 of 90 injections; two injection fits failed.
Of 100 null trials, 78 completed without an alert and 22 failed. Counting failed
trials as possible alerts gives a one-sided 95% upper bound of 0.2990 under this
simulation model. This is not a survey false-alert bound. Six of seven stress
cases were rejected; one fit failed. All seven real benchmarks had incomplete
verification evidence. None achieved complete verification PASS.

## Read the results

Run `python3 validate.py` here with Python 3.11 or later. The validator needs no network, live database or installed project. It derives screening, verification, chronological validation and draft counts. It checks the exact source set, policy digest, written jobs, draft payloads, claim pointers and file hashes. A changed artifact fails validation. The manifest has no external signature. The check covers internal consistency and does not repeat orbital fits.

- `discoveries.json` contains screening passes and rejections. `pipeline.json` records the corresponding evidence decisions and writer history.
- `manifest.json` lists counts and changed primary values by source. The comparison uses exact JSON values. Tiny numerical differences can change a field without changing a screening decision.
- `baseline.json` stores the original values in field order. The baseline records the exact catalog digest at commit `58e36bc`, including all 66 added targets.
- `software.json` records source digests and runtime versions. `policy.json` records the draft policy. Only current written dossiers have draft files.
- `calibration.json` records repeated scan cadences and a limited injection grid. Null bounds count failed trials as possible alerts. Failed injection fits count as missed recoveries.

## Capture a new snapshot

Use a clean copy of the four inputs `README.md`, `baseline.json`, `snapshot.py` and `validate.py`. From the repository root run `PYTHONPATH=. .venv/bin/python -B results/academic-2026-12-13/snapshot.py "$RUN"` after all workers stop. The local run directory must contain `engine.db`, `calibration.json` and any written `drafts/`. Keep the original evidence accessible for replay. The helper uses the standard catalog connection and checks qualification before sealing the manifest. It excludes the database and raw observations.

Run the recorded engine with the source revision named by the merge commit. Set
`RUN` to a private directory containing the catalog clone and `CACHE` to the
original external-metadata cache. The catalog retains its exact local epoch paths.

```bash
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 .venv/bin/python -m starnoodle.cli \
  --db "$RUN/engine.db" --screen --sample-posteriors --score-rv-modes \
  --score-eclipses results/release-2026-12-12/eclipse-models.json \
  --verify-and-write "$RUN/drafts" --verify-catalogs "$CACHE/verification_catalogs.json" \
  --multiwavelength "$CACHE/multiwavelength.json" --no-live-metadata --workers 4
```

The run used existing archived inputs. Fresh DataLink attempts in this audit failed. The replay includes the 66
previously harvested sources from the merged broadening run. No additional epoch
measurements were acquired by this audit. Literature novelty and release readiness
remain separate from these numerical checks.
