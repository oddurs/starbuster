# Screening methods and limitations

The archive contains 48 Gaia DR4 primary screening passes. It includes sources that may fail verification or lack follow-up. The archive does not establish novelty, independent confirmation or publication readiness.

## Orbit models

The astrometric model fits a Keplerian photocentre orbit with position, proper motion and parallax. Joint fits also use radial velocities. The acceleration model allows additional sky-plane curvature. Curvature alone does not identify another companion.

The period column gives the primary fit. Asymmetric errors refer to period_median. Posterior intervals are conditional on the model and retained observations. They can miss aliases. The posterior_method column identifies the sampler where available.

## Systematics

The mass_function_parallax_sensitivity column gives the first-order change in mass function for a reference shift of 0.017 mas, using three times the fractional parallax change. This sensitivity is neither a calibrated DR4 uncertainty nor a correction. Perspective acceleration is unmodeled. No source-specific upper bound is established here.

## Calibration

Synthetic results apply to the simulated cases and selection steps only. They do not estimate the purity of this catalog or the research draft selection.
- Astrometric orbit vetting with acceleration fallback flagged 0 of 100 synthetic null trials on repeated cadences. 78 completed and 22 failed. Counting failed fits as possible alerts gives a one-sided 95% binomial upper bound of 29.90%. These trials exclude residual, eclipse and joint radial-velocity searches.
- Orbit vetting alone recovered 46/90 injections. Failed fits counted as misses (2 failures).
- Verification rejected 6/7 synthetic adversarial cases.
- 7/7 reference benchmarks had no recorded failure. This can include incomplete checks.
- 0/7 benchmarks passed verification.
- Published parameter comparisons were available for 0/7 fitted benchmarks.