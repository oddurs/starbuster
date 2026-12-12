# Verification and automatic writing run

**101 sources reviewed. Two local research drafts written. No new object confirmed.**
Both qualifying sources are known Gaia single-lined spectroscopic binaries (SB1).
The drafts credit **Oddur Sigurdsson, Serre AI**.

The [standards review](../../docs/verification-standards-2026-12-12/README.md)
records 17 primary sources. The numerical cutoffs are project policy. The review
does not establish formal compliance or a ranking against other verification systems.

| Stage | Result |
| --- | --- |
| Catalog reviewed | 101 sources |
| Primary screening | 38 passed, 63 did not pass |
| Existing ten-check verification | 6 passed, 21 warned, 11 failed |
| New chronological prediction test | 17 passed, 7 warned, 13 failed, 1 errored |
| All draft requirements | 2 ready, 99 blocked |
| Writer | 2 local drafts, no writer errors |
| Unchanged-input replay | 2 bundles reused, no new bundle |

Read the [full decision snapshot](../verification-pipeline.json),
[run summary](run.json), [replay summary](replay.json) and
[primary comparison](primary-comparison.json). Primary orbital parameters,
screening decisions, tiers and classifications did not change across 101 sources.
Historical writer jobs remain in the snapshot. Their superseded status prevents
reuse as current evidence.

## Drafts

- [1864682733293254016](drafts/1864682733293254016/7f9d9340b7eadb6bcad5728da36d0396f3cd46897ab8b86827096cc624204044/manuscript.md): primary period 211.4146 days; held-out RMS 0.053178 mas versus 1.6551 mas for acceleration alone.
- [4478420918484111360](drafts/4478420918484111360/7ab02117a804a6d69721058ab613fe737545c0eb8c0ce11352da2f275f0f41c9/manuscript.md): primary period 385.6256 days; held-out RMS 0.13784 mas versus 1.1928 mas for acceleration alone.

Each bundle contains Markdown, AASTeX, exact evidence, references, a claim ledger
and file hashes. Every reported number has an evidence pointer. The writer replays
the qualification policy before rendering. The queue checks current inputs before
and after writing. Expired leases can recover. A late worker cannot overwrite a
replacement worker's state. Modified draft files are preserved and reported as errors.

## What the new test measures

Three chronological holdouts use all loader-quality CCD observations grouped by
transit. Each fold refits orbit, linear parameters and jitter using training data.
The null fits acceleration and jitter. The orbit search uses a broad period grid;
it does not receive the full-fit period or clipping mask. Simultaneous epochs stay
together. Every fold must improve log score, and pooled RMS must improve.

The scores use fitted parameters. They omit parameter uncertainty and remain
conditional on earlier target and model selection. Folds share training data.
A failed score can expose extrapolation or noise-model weakness. A failure cannot
by itself disprove an orbit. These tests do not measure a survey false-discovery
rate or supply independent confirmation.

Source 4806196806567227008 has no converged orbit in its middle training fold.
All six starts reached the configured evaluation limit. The pipeline records
ERROR and blocks the draft. The replay reused 37 prediction records and retried
this failed prediction. No error was converted into a passing result.

## Reproduction and review

Use the command in the [project instructions](../../README.md#verification-and-writing)
with the local catalog and cached external evidence. This run used cached metadata
and did not download new observations. Raw files and the SQLite checkpoint remain
in the local run archive. Public evidence contains filenames and content hashes,
without private absolute paths. Digests detect changed content; they do not
authenticate the original catalog or establish scientific correctness.

Run `python results/verification-2026-12-12/validate.py` to check the committed
records without network access. The validator checks 101 decisions, all draft
payload hashes, 30 numeric claim pointers, code hashes and the unchanged-input replay.
The manifest records the exact implementation and published artifacts.

Validation passed: full check (241 tests), strict release check (241 discovered,
241 executed, zero skipped), workflow check (192 unit tests), format, lint, locked
dependencies, TypeScript and production build. One earlier release run terminated
before completion. The isolated rerun passed all checks.

The manuscripts remain unsubmitted. Author approval, contact details, disclosures,
independent evidence and publication checks are unresolved. TeX compilation was
skipped because no TeX compiler is installed. The source targets AASTeX 7.0.2.
Desktop and 390-pixel mobile previews were inspected. The navigation outline was
retained to match the catalog links. The new verification page adds no statistical
tile row, decorative badge or animated status. The existing catalog retains its
font stack, faint background gradient, header mark, uppercase filter labels,
monospaced numeric labels and summary tile row. These preserve the catalog's
existing visual grouping while the verification view separates current evidence
from screening tiers. The summary tiles now show measured evidence passes.
