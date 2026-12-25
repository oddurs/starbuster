# Changelog

All notable changes to Starbuster are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-14

### Added

- **Gaia DR4 data access and provenance:** TAP query presets, ESA DR4 CDN VOParquet and DataLink epoch astrometry/RV ingestion, exact observation-mask retention, and SHA-256 input provenance tracking.
- **Keplerian and hierarchical orbit solvers:** Variable-projection astrometric (`astro`), joint astrometry+RV (`joint`), and orbit-plus-acceleration (`triple`) solvers; multi-mode radial-velocity alias search; and eclipse-motion model comparison with chronological holdout folds.
- **Posterior inference and calibration:** Local posterior interval estimation (Student-t importance sampling and ensemble MCMC), effective sample size diagnostics, parameter correlation matrices, synthetic injection-recovery benchmarks, and null false-alert calibration.
- **Ten-pillar verification and scholarly review:** Automated scan-law alias, scan-angle PSF, odd/even transit cross-validation, residual diagnostics, photometric dilution exclusion, neighbor blend and Gaia NSS checks, LOTO stability, multi-wavelength SED/variability checks, RV-astrometry consistency, CMD/degeneracy checks, durable research-draft qualification, and prior-catalog/literature novelty audits.
- **Checked research manuscripts and machine-readable exports:** Three sealed unsubmitted companion reports with JSON-pointer claim ledgers and deterministic vector figures, plus ECSV, VOTable, BibTeX, and SHA-256 submission bundle exports.
- **Observatory web portal (`web/`):** Next.js portal covering the candidate catalog, side-by-side comparison, RV alternatives, verification matrix, scholarly review, publications hub, research releases, engine architecture, calibration methods, exact observing ephemeris panels on `/star/[source_id]`, and the `/planner` follow-up target planner with telescope-ready observing-list CSV export.
- **Open-science release metadata:** Root `CITATION.cff` (CFF 1.2.0), `.zenodo.json`, `CODE_OF_CONDUCT.md`, and `CHANGELOG.md`.

### Scientific Scope

- All candidate orbits in `0.1.0` are provisional screening results derived from Gaia DR4 epoch astrometry, Gaia radial velocities, and archival multi-wavelength catalogs. Independent high-resolution spectroscopy, multi-epoch RV monitoring, and photometric follow-up remain required before confirmation.
