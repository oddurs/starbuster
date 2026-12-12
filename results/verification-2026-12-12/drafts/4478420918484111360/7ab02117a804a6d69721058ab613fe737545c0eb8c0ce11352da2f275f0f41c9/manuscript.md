# Candidate orbital solution for Gaia DR4 source 4478420918484111360

Oddur Sigurdsson  
Serre AI

**Research draft. Unsubmitted.**

## Abstract

I assess the astrometric orbit for Gaia DR4 source 4478420918484111360. The fitted period is 385.6256 days. The solution is a candidate for follow-up. The analysis does not establish novelty, companion type or independent confirmation.

## Catalog context

The source is a known Gaia single-lined spectroscopic binary. A separate astrometric fit seeded by the spectroscopic solution uses a period of 385.0698 days. It reuses the astrometry.

## Orbital solution

The primary fit uses 85 astrometric transits. It gives an eccentricity of 0.39173 and a photocentre semimajor axis of 1.99049 mas. I used importance sampling on the retained data. The reported effective sample size is 3552.9. The conditional period posterior has median 385.6096 days and 16th and 84th percentiles of 384.8434 and 386.4226 days. These summaries can miss competing orbital solutions.

## Blocked prediction test

I split 85 astrometric transits into 3 chronological blocks. I held out each block in turn and refit both models on the other blocks. The pooled root mean square residual was 0.13784 mas for the orbital model and 1.1928 mas for the acceleration model without an orbit. The total log score gain was 169.54. The smallest block gain was 29.962. These scores use fitted noise and orbital parameters. They omit parameter uncertainty. The test is conditional on selection from the same observations.

## Recorded verification checks

scan\_law\_alias \(PASS\), scan\_angle\_psf \(PASS\), oos\_cv \(PASS\), residual\_diagnostics \(PASS\), dark\_companion\_exclusion \(PASS\), neighbor\_and\_nss \(PASS\), loto\_and\_posterior \(PASS\), multiwavelength\_sed\_var \(PASS\), rv\_astro\_consistency \(PASS\), cmd\_and\_degeneracy \(PASS\)

## Limitations and follow-up

Catalog checks have limited coverage. Blending, scan geometry and aliases can affect the inferred orbit. Compare independent observations at phases where competing solutions predict different motion.

## Author review required

Draft only. Unsubmitted. The author must check the analysis and citations, approve the claims, supply contact details and a postal affiliation, and complete required disclosures. Verify the data and software references before submission.

## Sources for review

- [Gaia DR4 archive documentation](<https://gea.esac.esa.int/archive/documentation/GDR4/>)

- [Cross-validation strategies for data with temporal, spatial, hierarchical, or phylogenetic structure](<https://doi.org/10.1111/ecog.02881>)

- [AAS Journals data guide](<https://journals.aas.org/data-guide/>)
