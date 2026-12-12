# Stronger evidence checks and a complete retained-catalog run

The revised engine reprocessed all 101 retained fits. The 38 primary
screening passes remain unchanged. Residual scores now cover all 98 usable
fits, including all 60 rejected primaries. Missing evidence no longer adds
a passing check. This run establishes no new confirmed system.

The run starts at `4478ef64e38565cbe3bd28aa8faab9a09e6858d5` and implements
parts of the [research strategy](../../docs/research-2026-12-12/README.md).
The manifest records the exact source files used. Original observations and
the earlier continuation database remain intact.

## Research translated into code

- **Catalog evidence:** successful empty queries, errors and incomplete
  coverage remain distinct. Empty responses without the required schema
  cannot establish absence. Five named NSS tables are checked. That scope
  is explicit and does not establish publication novelty. VIMO is recognized
  as a published astrometric orbit. All 200 archived VIMO IDs were recovered
  by a fresh query in this run.
- **Verification:** absent RVs, dilution constraints, diagnostics and archive
  data are unavailable instead of passing. Partial checks report incomplete
  coverage. Provider failures remain errors and their raw response text is
  excluded from public output. Gaia RVs reused in the fit are not independent
  confirmation. Unknown gravity cannot establish the dark-companion test.
- **Scan-angle artifacts:** [Gaia DR4's astrometric model](https://gea.esac.esa.int/archive/documentation/GDR4/Data_analysis/chap_cu4nss/sec_cu4nss_astrobin/ssec_cu4nss_astrobin_models.html)
  uses a third harmonic for centroid shifts from marginally resolved pairs.
  The engine now checks that harmonic alongside its existing second harmonic.
  A new synthetic case passes the old second-harmonic criteria but fails
  the third-harmonic comparison. The inherited thresholds remain unchanged.
- **Posterior inference:** period, phase and angle support are bounded.
  The phase density includes its period Jacobian. Joint fits use an isotropic
  inclination prior and preserve node branches with opposite RV predictions.
  Frozen chains have zero effective sample size. A rejected MCMC fallback
  cannot donate its diagnostics to retained importance samples. Outputs
  state the priors, fixed jitter, reconstructed masks and local scope.
- **Resumability:** fit signatures cover input content, consumed metadata,
  criteria and model revision. Each finished fit is committed separately.
  A replacement invalidates downstream evidence. A failed refresh retains
  the prior result separately and retries at most three times for unchanged
  inputs. The daemon rescreens once after adding stellar metadata.
- **Calibration and exports:** failed trials remain in the failure accounting
  and conservative upper bound. Incomplete or erroneous evidence blocks
  submission selection. The public discovery catalog preserves identifiers as strings, uses
  null for nonfinite estimates and omits local input directory names.

These changes follow the full-pipeline validation principle in
[El-Badry et al.](https://arxiv.org/abs/2411.00088). The current calibration
still covers only the primary orbit search and eligible acceleration
fallback. Residual and eclipse searches need their own selection and
recovery calibration.

## Observed run results

| Stage | Result | Limit |
| --- | --- | --- |
| Harvest | No new astrometric or RV files; one transient service failure. | The 60-second budget is checked between requests. One outstanding request extended the stage to 124 seconds. All 33 pending targets remain queued. |
| Screen | 101 fits attempted; 38 passed; 60 usable rejections; three fit errors. | Period, eccentricity, axis, parallax and transit count match the previous retained fits exactly. |
| Residual search | 98 scores, up from 28 stored scores. All 60 usable rejected primaries now have scores. | A residual score is a lead, not a verified second orbit. |
| Posterior | 38 summaries completed. | The 13 MCMC summaries have modest effective sample sizes. No global mode or coverage claim follows. |
| Metadata | 334 sources checked across five NSS tables; all queries completed. Seven missing neighbor searches also completed. | The 334 comprise 134 retained targets and 200 VIMO controls. Broader literature and component matching remain separate. |
| Verification | Six PASS, 21 WARN and 11 FAIL among the 38 screening passes. | PASS means the configured checks passed, not independent physical confirmation. |
| Submission selection | 12 candidates meet the current export criteria; 26 are excluded. | All 12 are known SB1 systems with added astrometric fits; six have verification warnings. Eligibility does not establish novelty or readiness for publication. |
| Resume | Two runs retry only the three failed fits; the next fits zero and skips all 101. | The 98 usable fits and their downstream records remain intact. |

The leading residual periods include 94.406 days for
`2077494755035436416`, 50.293 days for `6071009669625828224`, 166.764 days
for `2015354309202181760` and 26.367 days for `2103564828559484544`.
These reproduce earlier leads. The 50-day signal has a published SB1
counterpart. The 94-day interpretation retains its flagged-velocity and
alias concerns. Large scores at the search boundary are not promoted.

The [calibration](calibration.json) completed all 40 null trials and all
90 injections. Zero null alerts give a one-sided 95% upper bound of 7.22%
under the binomial model. Each ten-trial class has a 25.89% upper bound.
These are simulation diagnostics on repeated cadences, not survey purity
estimates. Recovery was 46/90, including 0/18 at 3,200 days. All seven
adversarial cases were rejected. Seven benchmark fits completed with no
failing checks; missing checks and warnings do not count as full passes.

## Artifacts and replay

[Inputs](inputs.json) record 134 source IDs and hashes for 101 astrometric
and 22 RV files. Paths are relative to the local run-archive root.
[Coverage](coverage.json) records every residual outcome and posterior.
[Verification](verification.json), [catalog queries](nss.json),
[neighbor queries](neighbors.json), [resume checks](resume.json) and
[export results](exports.json) retain the stage outcomes.
The [public catalog](../discoveries.json) and [plots](../plots/) reflect the
new evidence states. The raw database, metadata cache and draft publication
bundles are archived under `2026-12-12-engine`. The Markdown catalog
retains the earlier three-table NSS flag. The five-table classifications
and coverage used for submission selection are in `verification_json`
within the public discovery catalog and in [catalog queries](nss.json).
The standalone neighbor artifact retains numeric source identifiers.

To replay, copy the earlier continuation database into an isolated run
directory. Point `DiscoveryCatalog` at that copy and the archived raw files.
Run `harvest`, `screen(workers=4, use_rv=True, check_triples=True,
run_loto=True)`, `sample_posteriors(workers=4, force=True)`, `verify_all`
with the recorded metadata caches, and `export_report`. Live requests can
change; use the archived caches to reproduce the verification results.
The fresh calibration command is:

```sh
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 .venv/bin/python -m starnoodle.cli \
  --calibrate results/engine-2026-12-12/calibration.json --no-tap \
  --raw-dir data/raw --workers 4
```

Run `validate.py` to check committed artifact hashes, totals and bounds.
Supply `--archive-root` to verify the retained input files as well.

## Validation and remaining work

Regression tests cover absent evidence, failed and malformed archive
responses, VIMO classification, periodic prior support, velocity-distinct
nodes, frozen chains, retries, stale evidence, residual eligibility and
failed calibration trials. The full repository check passed:

```text
48 files already formatted
All checks passed!
Success: no issues found in 27 source files
Ran 138 tests in 105.609s
OK
Compiled successfully in 2.5s
```

The web type check and production build passed. The complete check log and
web inspection images are recorded with the run archive.

The portal was started through `portal` and inspected with `webshot` at
its reported address on desktop and at 390 pixels wide. Missing checks are
neutral labels and excluded from the tested denominator. The paper preview
shows an archive notice instead of mixing the old manuscript with new
catalog rows. The draft publication bundles were exercised locally and
were not submitted or published.

The existing interface retains status badges to distinguish screening,
model and catalog states; metric cards to compare six orbit quantities with
the plot; nested diagnostic sections to separate the tests and supporting
measurements; and compact uppercase/monospace labels for the existing
scientific tables. This run changes evidence meaning rather than redesigning
those established views. The new archive notice uses plain text and links.

External solvers were not installed or run. Their likelihood conventions
still need a matched-data comparison. Exact fit masks, sampled noise,
global period-mode weights, uncertainty-coverage experiments, physical
multi-band eclipse models and independent follow-up remain future work.
