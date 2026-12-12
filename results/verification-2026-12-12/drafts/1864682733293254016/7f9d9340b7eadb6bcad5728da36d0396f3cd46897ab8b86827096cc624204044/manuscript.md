# Candidate orbital solution for Gaia DR4 source 1864682733293254016

Oddur Sigurdsson  
Serre AI

**Research draft. Unsubmitted.**

## Abstract

I assess the astrometric orbit for Gaia DR4 source 1864682733293254016. The fitted period is 211.4146 days. The solution is a candidate for follow-up. The analysis does not establish novelty, companion type or independent confirmation.

## Catalog context

The source is a known Gaia single-lined spectroscopic binary. A separate astrometric fit seeded by the spectroscopic solution uses a period of 211.8853 days. It reuses the astrometry.

## Orbital solution

The primary fit uses 165 astrometric transits. It gives an eccentricity of 0.39207 and a photocentre semimajor axis of 0.896639 mas. I used importance sampling on the retained data. The reported effective sample size is 3591.9. The conditional period posterior has median 211.4127 days and 16th and 84th percentiles of 211.3191 and 211.5114 days. These summaries can miss competing orbital solutions.

## Blocked prediction test

I split 165 astrometric transits into 3 chronological blocks. I held out each block in turn and refit both models on the other blocks. The pooled root mean square residual was 0.053178 mas for the orbital model and 1.6551 mas for the acceleration model without an orbit. The total log score gain was 1726.7. The smallest block gain was 174.04. These scores use fitted noise and orbital parameters. They omit parameter uncertainty. The test is conditional on selection from the same observations.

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
