# What qualifies a candidate for a draft?

**READY permits a local research draft about a candidate orbit.** A known Gaia single-lined spectroscopic binary (SB1) can qualify. The draft may describe the fitted orbit and the predictive test. The evidence does not establish a new object, an independent confirmation, the companion's identity or survey purity. BLOCKED retains the evidence and the reasons for review. Neither result permits submission.

The [source register](sources.json) records the versions and guidance consulted on 12 December 2026. Check the live policies again before submission.

## Project policy

[Research draft v1](../../starnoodle/qualification.py) tests the supplied evidence. The caller must obtain current observations, verify the stored analysis and run validation on the same source. A digest can identify bytes. A matching digest alone cannot establish their origin or scientific validity.

| Evidence | Requirement for this draft | Limit |
| --- | --- | --- |
| Primary orbit | Positive period, source ID and passing primary fit | Residual alerts, eclipse diagnostics and RV alternatives do not qualify on their own. |
| Verification | Ten distinct named checks pass. Coverage is complete. Selected Gaia non-single-star tables have no failed queries. A known SB1 claim requires an explicit SB1 solution. | The catalog's upgrade label also covers other spectroscopic types. No match cannot prove novelty. |
| Provenance | Current verification snapshot, raw input digests and exact astrometric mask. Joint fits also need the RV input and mask. | Only the RV mask outside joint fits may be inapplicable. Missing evidence, a warning or a failed required check blocks the draft. |
| Local posterior | Match retained observations. Require ordered physical 16th, 50th and 84th percentiles for period, eccentricity, angular semimajor axis and parallax. Require effective sample size from 50 through the draw count. | Importance sampling reports unit acceptance by convention. A chain must both move and reject proposals. These checks cannot show mixing across distant aliases. |
| Prediction | Three disjoint chronological holdouts. Require positive log-score gain in each and lower pooled transit RMS against acceleration plus jitter. | This tests astrometry even for a joint fit. The same target and model family were selected earlier. |

Use all input CCD measurements to form transit points for prediction. Do not pass the final orbit's clipping mask or period into training. Refit on the complementary blocks. Search 10–10,000 days with up to six starts and 200 function evaluations per start. Keep the acceleration terms for the acceleration branch. Record failed starts. Each model needs a converged fit in each block. Gain equals half the difference between the null and orbital negative twice log likelihoods. Pool squared errors by transit count. A favorable average cannot erase a failed block. The middle holdout tests interpolation. The blocks share training data, so their gains are correlated.

The [tests](../../tests/unit/test_qualification.py) exercise incomplete and inconsistent evidence. The ledger preserves the reported check status and whether the requirement was satisfied. The policy hash identifies the serialized rule set. Retain the implementation revision separately. These cutoffs are project choices. No source below prescribes a universal significance threshold for an orbit.

## What could change the interpretation?

1. **Test a competing artifact on the original measurements.** [Holl et al.][2212.11971v4] show how scan angle creates spurious periods. In the [local simulation](../../results/release-2026-12-12/residual-calibration/README.md), scan bias triggered 22 alerts in 91 trials. All seven residual alerts failed the original-position angle check. After primary subtraction four passed both angle and alias diagnostics. Preserve both fits. These synthetic cases give no survey-wide false-alarm rate.
2. **Measure the search as performed.** [Baluev][1308.6463v1] treats the search over frequencies for sinusoidal models. Clipping, branch selection and Keplerian fits change the search. [Hara et al.][2105.06995v1] examine prior sensitivity in RV detection. A BIC gap does not supply a posterior probability. Freeze target selection, filters, alternatives and stopping rules. Replay every branch on nulls and injected signals with fresh sources and representative cadence, blends and scan systematics. Count unique targets, failures and recoveries separately. [El-Badry et al.][2411.00088v1] demonstrate why Gaia selection matters.
3. **Obtain a discriminating observation.** A second reduction can test a pipeline error. Reused Gaia epochs, catalog solutions derived from them and within-source holdouts cannot supply independent observations. For [TYC 3143-2169-1](../../results/rv-modes-2026-12-12/calibration.md), removing one flagged velocity reversed the 8.04 and 93.64 day ranking. Freeze predictions with uncertainties for both alternatives. Obtain spectra when they disagree. Check line blending and instrument offsets before a joint refit. [Gaia BH1 follow-up][2209.06833] and [later ESPRESSO velocities][2312.05313v2] illustrate testing specific alternatives with new data.
4. **Check priority separately.** Search release-specific IDs, positional matches with proper motion, aliases, prior periods and the literature. Record coverage, dates, versions and service failures. Compare earlier orbital parameters and uncertainties. A new measurement of a known system needs a precise account of what changed.

## Publication and archive rules

- [Research Notes of the AAS][rnaas] accepts work in progress and null results. Notes undergo moderation without peer review. The [instructions][note] limit a Note to 1,500 words including title, headings, captions, acknowledgments and references. Reserve 150 words for the required abstract. Use at most one figure or one table. Single authors write in the first person singular. Check the first-author limit of 20 Notes per 12 months.
- Apply [AAS ethics][ethics]. Verify contributions, author approval, prior credit, permissions and funding disclosures. Check [affiliations and postal details][authors] and obtain [each author's current email][contact]. Never infer an address or identifier. The [preparation policy][preparation] requires supervision and disclosure of covered generative tool use. The author must verify text, figures, data and references. Unsupervised manuscript generation is prohibited. A draft cannot certify compliance.
- Follow the [data guide][data] for machine-readable tables and deposits. Submit the associated files with the manuscript. Document units, time systems, formats, rights and access. [Cite software][software] with the method article and a versioned release identifier where available. Archiving a specific release is good practice. A DOI alone supplies no scientific validation.
- [NASA Exoplanet Archive criteria][planets] govern planet inclusion. They require mass or minimum mass at most 30 Jupiter masses, a bound object, adequate follow-up and validation against false positives, and accepted peer-reviewed literature with orbital or physical details. A Research Note alone cannot meet that peer-review condition. This archive rule does not classify stellar binaries.

## Reproducible handoff

Use the [IVOA provenance model][ivoa] to connect input and output entities through activities and responsible parties. Save the release, source IDs, query and retrieval time, file hashes, retained transit masks, software revision, config, seeds, folds, failed searches and draft. Link each transformation to its inputs. Under [FAIR principles][fair], add persistent identifiers, searchable metadata, standard units and formats, access terms, licenses and provenance. Keep retrieval metadata even for restricted inputs. This mapping guides deposits. Formal conformance has not been tested.

[rnaas]: https://journals.aas.org/research-notes/
[note]: https://journals.aas.org/research-note-preparation-guidelines/
[ethics]: https://journals.aas.org/professional-and-ethical-standards-for-the-aas-journals/
[contact]: https://journals.aas.org/author-emails
[authors]: https://journals.aas.org/manuscript-preparation/
[preparation]: https://journals.aas.org/author-llm-guidelines
[data]: https://journals.aas.org/data-guide/
[software]: https://journals.aas.org/policy-statement-on-software/
[planets]: https://exoplanetarchive.ipac.caltech.edu/docs/exoplanet_criteria.html
[ivoa]: https://www.ivoa.net/documents/ProvenanceDM/20200411/index.html
[fair]: https://www.gofair.foundation/fair-principles
[2212.11971v4]: https://arxiv.org/abs/2212.11971v4
[2411.00088v1]: https://arxiv.org/abs/2411.00088v1
[1308.6463v1]: https://arxiv.org/abs/1308.6463v1
[2105.06995v1]: https://arxiv.org/abs/2105.06995v1
[2209.06833]: https://arxiv.org/abs/2209.06833
[2312.05313v2]: https://arxiv.org/abs/2312.05313v2
