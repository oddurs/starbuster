# Methods and Validation Summary

## 1. Astrometric and Joint Radial-Velocity Model

Each Gaia DR4 field-of-view transit contains up to nine astrometric field CCD observations.
The pipeline rejects CCD glitches that deviate by more than 3 sigma from the within-transit median.
The pipeline collapses the remaining CCD measurements into one inverse-variance transit normal point.
The 12-parameter Keplerian model combines five single-star astrometric parameters with four linear Thiele-Innes constants and three nonlinear orbital elements (`P`, `e`, `T_p`).
A vectorized QR-projected periodogram searches an adaptive frequency and geometric period grid from 10 d to three times the observation baseline.
Variable projection with the exact Golub & Pereyra (1973) Jacobian refines the top six distinct period peaks.
An iterative loop solves for per-transit excess noise (`jitter`) that sets reduced chi-square to unity and clips transit-level outliers beyond 3 sigma.

When Gaia DR4 epoch radial velocities exist, `fit_joint_orbit` combines an RV periodogram with the astrometric starts.
Joint refinement fits 13 parameters simultaneously, resolves the 180-degree ascending-node ambiguity, and applies iterative MAD-scaled RV clipping at 4 sigma.
When a 12-parameter fit fails vetting, `fit_orbit_with_acceleration` tests a 14-parameter inner-orbit plus outer-acceleration model for hierarchical triples.

## 2. Posterior Uncertainty and Vetting

For 12- and 14-parameter astrometric fits, the pipeline draws 4000 samples via 3D marginalized Student-t importance sampling (`df = 5`) with exact conditional Gaussian draws of the linear parameters.
For 13-parameter joint fits, the pipeline runs Goodman & Weare (2010) affine-invariant ensemble MCMC (32 walkers, 300 steps, 100 burn-in steps).
The catalog stores 16th, 50th, and 84th percentiles, effective sample size, and the full parameter correlation matrix.

False-positive vetting compares the orbital profile likelihood against 5-parameter single-star, 7-parameter acceleration, and 9-parameter jerk nulls with independent free excess jitter.
A passing orbit requires `dbic_vs_single >= 25`, `dbic_vs_accel >= 20`, `dbic_vs_jerk >= 20`, `a0 / sigma_a0 >= 5`, `e < 0.985`, `tuwe_orbit <= 3.0`, `n_cycles >= 0.4`, and `max_phase_gap <= 0.65`.
Each passed orbit receives hybrid Leave-One-Transit-Out (LOTO) stability testing via Sherman-Morrison-Woodbury rank-1 influence screening and warm-start nonlinear refits on the 12 highest-leverage transits.
The catalog attempts a second-orbit residual screen for every usable primary fit, including rejected fits. The residual score leaves the primary verdict unchanged.

## 3. Systematics Budget

- **Gaia parallax zero-point**: Fits retain raw Gaia DR4 parallax for direct parity with `gaiadr4.nss_two_body_orbit`. A systematic offset of `sigma_plx_sys = 0.017 mas` (Lindegren et al. 2021) adds a fractional systematic mass-function uncertainty `sigma_fM_sys / f_M = 3 * sigma_plx_sys / plx` (2.3% to 6.5% for distant discoveries).
- **Perspective acceleration**: Maximum astrometric displacement from secular radial-velocity perspective acceleration over the 5.5-year DR4 baseline is `< 0.72 uas` across the 7 benchmarks and `< 0.22 uas` across all vetted discoveries. The pipeline omits this term and reports the upper bound.

## 4. Calibration and Verification

- Astrometric orbit vetting with acceleration fallback flagged 0 of 40 synthetic null trials on repeated cadences. Fit completion counts are unavailable. No failure-adjusted bound is reported. These trials exclude residual, eclipse and joint radial-velocity searches.
- Orbit vetting alone recovered 46/90 injections.
- Verification rejected 6/6 synthetic adversarial cases.
- 7/7 reference benchmarks had zero verification failures.
- Published parameter comparisons were available for 7/7 fitted benchmarks. The largest reported discrepancy was 0.85 standard deviations.
- **Current catalog**: `50` vetted orbit candidates exported.

The ten-pillar verification engine (`starnoodle/verify.py`) tests each candidate against Gaia 63-day precession and 0.5/1-year aliases, scan-angle `cos(2*psi)` PSF ellipticity and Rayleigh `R_2psi` coverage uniformity, odd/even out-of-sample transit cross-validation, Shapiro-Wilk normality and Durbin-Watson residual autocorrelation, dark-companion luminosity exclusion from SB1 dilution, Gaia 10-arcsec neighbor blend risk and publication status in five Gaia DR4 NSS tables, LOTO plus posterior ESS stability, multi-wavelength UV/IR/X-ray/variability follow-up (GALEX, 2MASS, AllWISE, eRASS1, 2RXS, TESS EB, ASAS-SN, SB9, APOGEE, LAMOST), RV/SB1 orbital consistency, and CMD binary-sequence lift plus parallax-orbit degeneracy.
