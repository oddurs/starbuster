# Exact observations, independent predictions and branch validation

This run makes the engine easier to test and harder to overinterpret.
It retains exact observations, compares predictions with an external
implementation, tests primary and residual searches together, and adds
eclipse-motion comparisons with chronological holdouts. It establishes
no new confirmed system and no survey-wide false-alarm rate.

The work starts at `59a7768774304f6dad02120cdbc8802931ec2ad8`.
The [manifest](manifest.json) records source, environment and artifact hashes.
The [earlier research review](../../docs/research-2026-12-12/README.md)
defines the broader program. This run advances R2, R4, R5, R6 and R7;
it does not complete their uncertainty-calibration or physical-model goals.

## Results that changed the implementation

**Observation selection matters.** All 98 usable fits now retain the CCD
identities and transit grouping used in the fit. Joint fits also retain
the RV identities. Hash checks reject changed measurements and tampered
masks. All 38 posterior records use exact fit observations. Legacy records
retain an explicit unverified reconstruction label.

The [mask audit](observation-masks.json) found two changed selections among
38 posterior targets. For BH-018, reconstruction used 65 transits while
the fit retained 89. At fixed sampling settings, the conditional median
period changed from 1725.53 to 1778.26 days. This corrects the inference
inputs; it is not evidence for a new orbit. No joint RV membership changed.
Thirteen posterior summaries still have effective sample sizes below 100.
All ten acceleration fits use acceleration terms in the posterior model.

**The independent forward model agrees; the reductions differ.** The
[orbitize! comparison](orbitize/README.md) evaluates six fixed cases on
the same retained Gaia BH3 measurements. The largest along-scan difference
is 7.24 × 10⁻¹² mas. The normalized total log-likelihood difference remains
below 10⁻⁶. Both half-turn node branches and circular and eccentric cases
are included. On the same CCDs, different transit reductions shift positions
by up to 0.0535 mas. Agreement between equations does not calibrate their
input errors or posterior intervals.

**Residual subtraction can hide artifacts.** The frozen
[728-trial experiment](residual-calibration/README.md) uses 91 distinct
Gaia cadences. Scan-angle bias triggers 22 provisional search alerts.
Existing scan-angle checks reject all 22 on the original positions.
After primary subtraction, four of seven residual alerts pass those
checks and two receive warnings. The catalog and CLI now preserve the
original-position scan diagnostic beside residual scores. Thresholds did
not change. This diagnostic is not an automatic veto until losses of true
signals have been measured.

The 115-day paired injections recover 41 inner periods in residuals,
36 after a rejected primary. Only five trials recover both orbits.
The 94.5-day injections recover 23 inner periods and nine pairs.
The 620-day-only control recovers 85/91 primaries with no residual alerts.
Failed fits remain in every denominator. The experiment excludes joint RV
and eclipse searches and subsequent publication decisions.

## Eclipse motion with explicit comparisons

The new solver implements all six
[Gaia geometric light-curve models](https://gea.esac.esa.int/archive/documentation/GDR4/Gaia_archive/chap_datamodel/sec_dm_variability/ssec_dm_vari_eclipsing_binary.html).
It includes neighboring periodic Gaussian tails and the published cosine
amplitude and phase convention. These are geometric magnitude models,
not physical stellar surfaces or radius measurements.

The displacement uses the unnormalized factor `1 − C/F(t)` from
[Gaia's VIMO model](https://gea.esac.esa.int/archive/documentation/GDR4/Data_analysis/chap_cu4nss/sec_cu4nss_astrobin/ssec_cu4nss_astrobin_models.html).
This stays finite when the reference photocentre vanishes through mass/light
cancellation. A synthetic cancellation case predicts withheld positions
near the injected noise level. Constant training flux cannot identify the
flux factor and now produces an explicit failed comparison.

Seven successful archive queries cover 334 source IDs. The
[202 returned light models](eclipse-models.json) include 194 of the 200
published VIMO controls and eight retained-catalog targets. All 202 models
produce finite, positive flux on a full phase grid. The
[coverage record](eclipse-coverage.json) freezes a disjoint 100/100 VIMO
development/evaluation split. No VIMO epoch fit was performed. Those held-out
sources have not been used to tune this motion search.

Six retained targets have both a cached light model and astrometric epochs.
Five complete all comparisons. One has failed alternatives. Another 128
targets are excluded with a reason: absent cached models or missing epochs.
All 134 outcomes are retained in [eclipse-motion.json](eclipse-motion.json).

| Development source | Orbit-only held-out RMS | Variable-light orbit RMS | Interpretation |
| --- | ---: | ---: | --- |
| 4883510895115548928 (BH-018) | 0.3617 mas | 0.0700 mas | Strong within-source improvement; component identity remains open. |
| 4632931233072288896 (TYC 9353-516-1) | 0.1811 mas | 0.0407 mas | Strong improvement; near-cancellation interpretation needs independent tests. |
| 4702006058222771072 | 0.1588 mas | 0.1238 mas | Weaker improvement. |
| 1977099276019785984 | 0.1560 mas | 0.1508 mas | Little improvement. |
| 997092948579595008 | 1.3473 mas | 0.9688 mas | Large errors remain. |
| 1980105753132084480 | Unavailable | 0.0436 mas | Other models fail the finite optimization budget; no complete comparison. |

Every model refits its orbit, linear terms and jitter in each training block.
Simultaneous epochs stay in one block. Starts come from cadence and catalog
SB1 elements, not from withheld centroids. The comparisons also include an
orbit plus static blend, drifting blend or scan-angle terms. Failed blocks
never contribute a partial pooled score. All sources remain unpromoted by
this branch.

These are development sources and fixed Gaia photometric models. They are
not independent follow-up. The search spans 100–10,000 days, eccentricity
0–0.99 and `C/F_reference` from 0 to 10. It evaluates flux at transit
midpoints and does not integrate exposures or propagate photometric errors.
Finite starts cannot establish global mode weights. Parameter bounds and
matrix condition numbers remain in each result.

## Complete retained-catalog replay

The isolated database contains 134 targets. Screening attempted 101 fits:
38 pass, 60 usable fits fail the primary cuts, and three fits fail with
insufficient observations. All 98 usable fits have residual scores and
exact astrometric masks. Original-position scan checks return 64 PASS,
eight WARN and 26 FAIL. All 38 posterior summaries complete.

Verification returns six PASS, 21 WARN and 11 FAIL. The primary screening
passes and fitted orbital quantities remain unchanged. Twelve systems meet
the existing draft-export criteria; all are known SB1 systems with added
astrometric fits, and six retain warnings. No manuscript was submitted.
The 33-target epoch queue remains pending. This is a retained-data replay;
the new live requests retrieve light-curve metadata, not new epochs.

Three [resume checks](resume.json) fit only the three failed targets twice,
then fit zero targets and skip all 101. Eclipse caching preserves all 134
outcomes after those retries.

The [primary-only calibration](calibration-primary.json) still completes
40 null trials with zero alerts and recovers 46/90 injections. Its pooled
one-sided 95% upper limit is 7.22%. This small repeated-cadence result does
not supersede the broader branch stress tests or establish survey purity.

## Reproducibility and checks

Python and development tools now install from `uv.lock`. CI pins uv,
Python, Node and action revisions. It runs deterministic science fixtures
alongside unit tests. Archive-only skips are listed explicitly. Unknown
skips and missing tools or required fixture modules fail the check.
`test:release` requires the local archive and fails on any skip.

The integrated check passed formatting, lint, type checks, 172 tests and
the production web build. The separate release gate printed:

```text
Ran 172 tests in 117.255s
OK
Discovered 172, executed 172, skipped 0.
```

The orbitize! output replayed byte-for-byte. All 22 artifact-alert replays
matched the frozen records. The original databases and raw observations
remain unchanged. Draft paper and submission bundles were exercised in the
local `2026-12-12-release` archive.

The portal was started through `portal` and inspected with `webshot` on
desktop and at 390 pixels wide. The new comparison table fits the mobile
width and separates held-out error from full-data BIC. Missing models and
failed comparisons have explicit states. The existing page retains status
badges for screening and catalog states, six metric cards for orbit
quantities, and nested sections for supporting measurements. Its existing
uppercase and monospace labels preserve the scientific table layout;
violet and indigo distinguish provisional tiers and residual scores.
The new section uses sentence-case text, a table and one top border.

To replay the catalog stages, first copy the archived baseline database to
an isolated SQLite database. Supply the raw paths recorded in [inputs.json](inputs.json)
and the archived verification and multiwavelength caches. Run from the
repository root, with `run_archive` pointing at that isolated directory:

```sh
uv sync --locked --python 3.13.18
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 .venv/bin/python -m starnoodle.cli \
  --db "$run_archive/engine.db" --raw-dir "$run_archive/raw" \
  --screen --sample-posteriors \
  --score-eclipses results/release-2026-12-12/eclipse-models.json \
  --verify-all --verify-catalogs "$run_archive/raw/verification_catalogs.json" \
  --multiwavelength "$run_archive/raw/multiwavelength.json" \
  --json-out "$run_archive/discoveries.json" --workers 4
./scripts/task test:release
.venv/bin/python results/release-2026-12-12/validate.py --archive-root "$archive_root"
```

`archive_root` is the parent of the dated run archives. Omit it to validate
only committed artifacts. The raw observations are not committed. The
external-model and residual-calibration subreports give their own replay
commands. Live query responses and source hashes are retained separately.

## Remaining scientific work

Jitter remains fixed in posterior sampling. Exact selection does not repair
the selection function, noise model or missed global modes. Verification
and residual searches still inspect their own documented transit reductions;
the exact mask contract applies to the fit and its posterior.

No posterior-coverage experiment, physical multi-band eclipse fit, unseen
VIMO epoch validation or full combined-search false-alert calibration is
claimed. ellc, PHOEBE, orvara and The Joker were not run: the executed
external comparison tests the matched along-scan forward model first.
Independent component velocities and eclipse timings remain necessary for
the leading physical interpretations.

The standalone residual CLI retains its exploratory three-cut candidate
flag. The calibration uses the full default orbit cuts. Its counts do not
calibrate that CLI flag. The legacy `dbic_2nd_vs_1st` output names a
single-star comparison on residuals, not a simultaneous two-orbit score.
