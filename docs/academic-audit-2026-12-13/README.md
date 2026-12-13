# Critical academic audit

**The pipeline supports conditional research analyses. It is not certified for independent discovery confirmation or publication.** This audit removes several paths that could make evidence appear stronger than the measurements support. It does not confer a journal review, an artifact badge or an acceptance probability.

The initial audit baseline is `64d146a`. The final replay includes the broadened
queries and all 167 screened sources merged in `58e36bc`. The audit covers every Python module, public web data path and workflow boundary. Numerical engines and input services have separate [numerical](numerics.md) and [ingestion](ingestion.md) tables. Each table records findings, tests and remaining limits. The source inventory is generated from the tree and checked against the review coverage.

## Findings that changed behavior

- A nonlinear search could retain a failed optimizer result. All required refits must now converge. Partial alias searches remain visible and cannot clear the alias gate. Stress simulations retain failed cases outside the completed denominator.
- A rank-deficient scan geometry could produce a very small uncertainty on an unmeasured direction. Such fits now fail explicitly.
- Transit-deletion checks and plots could use observations outside the stored fit mask. These consumers now restore the exact observations. A changed source file cannot silently produce a new diagnostic for an old fit.
- A short autocorrelation cutoff could make trapped walkers appear useful. The revised estimator reports an unresolved positive tail and gives no usable ESS for that chain. Longer runs still do not certify convergence.
- Offline benchmarks supplied invented alias and catalog evidence. Those inputs are removed. A result with no recorded failures is distinct from a complete verification pass.
- Cached fits and posteriors could survive changes to implementation or likelihood inputs. Cache identities now include source code, dependency versions, configuration and input hashes. Completed posterior work checkpoints per source. Failed and superseded work stays distinct.
- A late worker could replace a newer fit or posterior. Writes now compare the input state before storing results. A database admits one discovery daemon at a time.
- The bulk submission export accepted sources outside the current draft policy. It now requires a current written dossier, policy replay and intact payloads. This is still an unsubmitted draft.
- The public naming endpoint could change local catalog state without authentication. The endpoint is read-only. Naming remains available through the local CLI.

## Architecture and operational review

| Module or boundary | Finding and action | Remaining limit |
| --- | --- | --- |
| `starnoodle/catalog.py` | High. Bind cache identity to code, runtime and exact input; reject wrong source IDs; checkpoint posteriors; retain worker errors; compare state before writes; publish complete JSON atomically; reject lossy IDs and unknown NSS replies. | SQLite is a single-host store. Target harvesting can still duplicate a request across independent manual processes. Stage identity conservatively includes the whole package, so presentation changes can invalidate a fit cache. |
| `starnoodle/integrity.py` | New shared canonical fingerprint and atomic file publication. Regressions cover code changes and failed replacement. | Content hashes do not authenticate the original observations. A file and a database transaction do not form one power-loss-atomic transaction. |
| `starnoodle/evidence.py` | High. Raw identity, retained likelihood rows, primary input context and posterior input signatures must match. Runtime and report content are bound. | Legacy input acquisition lacks authenticated receipts. A matching digest is not scientific validation. |
| `starnoodle/pipeline.py` | High. The durable queue retains leases, retries and stale jobs. Publication must find the exact current written dossier and verify its files. | The report is a snapshot. It does not monitor later file changes continuously. Concurrent stages can waste work even when stale writes are rejected. |
| `starnoodle/daemon.py` | High. Exclusive catalog ownership, finite configuration, atomic heartbeat and error-type reporting. A failed cycle remains visible. | Signal handling stops between stages. The harvest budget does not bound nonlinear fits. Returned in-memory cycle history is unbounded in a long-running process. POSIX file locking limits supported daemon hosts. |
| `starnoodle/verify.py` | High. Restore retained observations. Nonconverged conditional folds become errors. Identify full-fit initialization and noise as conditioning assumptions. | Odd/even checks do not provide independent prediction. Companion exclusions and CMD rules are heuristic. Photometric and catalog associations may be incomplete. |
| `starnoodle/plots.py` | High. Restore exact astrometric and joint RV masks before computing residual panels. | Plots show point predictions. They omit posterior predictive bands and uncertainty in source associations. |
| `starnoodle/qualification.py` | High. Require current posterior evidence, valid physical parameters, complete named checks and blocked prediction scores. | All cutoffs are declared project policy. ESS cannot establish global mixing or validate model assumptions. |
| `starnoodle/writer.py` | High. Render only replayed qualified evidence. Preserve author credit, numeric claim pointers and immutable files. Verify outputs before handoff to the bulk exporter. | A structured draft cannot judge originality or scientific importance. References and author approval still need review. |
| `starnoodle/export.py` | High. Apply the current dossier gate to submission drafts. Separate screening archives from drafts. Remove unsupported systematic bounds and full-verification language. | Historical filenames retain `publishable` for compatibility. These files do not grant submission approval. |
| `starnoodle/cli.py` | Reviewed command order and mutually exclusive modes. A deliberate `--screen --sample-posteriors --verify-and-write` refreshes the full evidence chain. | `--cycle` and `--daemon` have different scopes. Multiple legacy export entrypoints remain. Their documented scope matters. |
| `starnoodle/orbit.py` | Compatibility import surface reviewed; parity tests retained. | Adds no independent numerical validation. |
| `starnoodle/__init__.py` | Public exports reviewed; tests cover compatibility entrypoints. | Eager imports load much of the package. This adds startup cost and couples command failures to optional operations. |
| Web naming API | High. HTTP PATCH returns 405. The page no longer offers unauthenticated mutation. | A future authenticated editing workflow needs a separate design and threat model. |
| Web documents and downloads | High. Current drafts require exact source and dossier hash. Submission payload checksums are verified. Missing data and historical scope are explicit. | Legacy screening payloads without checksums remain readable as archives. A checksum does not approve a manuscript. |
| Web methods and engine views | Correct denominators, warnings, errors and missing coverage. Count current jobs separately from historical jobs. | Screening tiers are retained as compatibility labels. They are not publication judgments. |
| Packaging, hooks and CI | Locked environments, strict lint, deterministic numerical tests, web regression tests and production builds share the task seam. Archive-required release checks reject skipped tests. | CI lacks proprietary/local epoch caches. Formal uncertainty calibration, service contract monitoring and external reproductions are incomplete. |
| Research artifacts | Preserve immutable run evidence, exact file hashes, versions and failed outcomes. | Earlier validators referenced mutable latest exports or current source files. Check historical records at their original commit, not against a later engine. |

## Standards used as review criteria

[JOSS review criteria](https://joss.readthedocs.io/en/latest/review_criteria.html) require usable installation, documentation, objective functionality checks and evidence of research significance. Test counts alone are insufficient. This repository has no claim to independent journal review or established external adoption.

[Bayesian Workflow](https://arxiv.org/abs/2011.01808) separates model construction, computational diagnostics, model checking and comparison. [Simulation-based calibration](https://arxiv.org/abs/1804.06788) tests computational self-consistency under a generative model. The existing injection-recovery experiments do not establish full posterior calibration. A calibrated end-to-end selection function and independent multi-chain studies remain release blockers for stronger population or uncertainty claims.

The [earlier standards review](../verification-standards-2026-12-12/README.md) covers AAS, IVOA provenance and archive requirements. The source and numerical appendices link the release-specific ESA documentation, covariance notes and convergence research used here.

## Next acceptance tests

1. Run independent ensembles from dispersed orbital modes. Diagnose rank-normalized convergence and bulk/tail ESS. Compare full predictive distributions on held-out observations.
2. Calibrate intervals and search decisions with a frozen generative model, null classes, selection rules and source-level denominators. Include correlated calibration errors, unresolved blends and partial searches.
3. Obtain independently reduced observations or discriminating follow-up. Reusing Gaia data across catalog and orbital fits cannot confirm a discovery independently.
4. Establish the contribution relative to prior catalogs and literature. Record coverage, failed searches, release crossmatches, parameter comparisons and venue requirements before release.

The subsequent Scholarly Review stage will address the fourth item. It must preserve unknowns and release blockers. It must not convert search absence into proof of novelty.

## Interface review

The portal retains Inter for the existing dense catalog, blue for actions, and status
pills whose values follow recorded evidence. These choices preserve the current
product system. The verification count row separates reviewed sources, qualified
drafts and predictive passes so users can see where candidates stop. Wide evidence tables scroll horizontally so source identifiers
remain exact. No decorative gradients, glows or animated status indicators were
added. Draft files remain labeled unsubmitted. Historical reports remain archives.

## Observed checks

The integrated full suite passed 287 tests. The archive-required suite executed
all 287 with zero skips. Eight web regressions passed. The standalone snapshot
validator checked 167 decisions and ten immutable files. Desktop verification,
desktop calibration, mobile calibration and mobile draft views were inspected.
The public naming endpoint returned HTTP 405. The `uv` executable was unavailable;
no dependency or lockfile changed in this work.

## Scholarly Review extension

The [subsequent review](../scholarly-review-2026-12-13/README.md) adds three modules.
The inventory now includes these modules without changing the recorded audit run.

| Module or boundary | Finding and action | Remaining limit |
| --- | --- | --- |
| `starnoodle/literature.py` | Bind response receipts to exact versioned queries. Clear old hits before failed retries. Record aliases, limits, failures and deduplication provenance. | Bounded metadata searches cannot prove novelty or replace reading relevant papers. |
| `starnoodle/prior_catalogs.py` | Use exact IDs and unique probable release mappings. Query main and supplementary orbits. Compare returned rows with explicit count queries. | Three tables do not cover all prior work. An orbit on a system may concern a different companion. |
| `starnoodle/scholarly.py` | Bind claim comparisons, current scientific evidence, written artifacts and search receipts. Preserve each blocker and score dimension separately. | Scores are project policy. Format checks do not establish editorial fit or acceptance. |
