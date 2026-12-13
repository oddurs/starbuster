# Scholarly Review snapshot

Author: Oddur Sigurdsson. Affiliation: Serre AI.

This snapshot records the final review of 48 screening candidates from 167 sources.
No candidate qualifies for a draft or author release review. No new discovery is confirmed.

The bounded catalog search found reported orbits for 33 systems. A prior orbit in a
system does not establish that the current fit describes the same companion. The
remaining 15 systems have no match in the three queried orbit tables. This result
does not establish novelty.

The search includes exact identifiers, verified aliases and topic queries in arXiv
and Crossref. ADS searches lack credentials. Errors, partial records and truncated
responses remain visible. The ratings describe evidence completeness. They do not
predict journal acceptance. RNAAS format checks concern a non-peer-reviewed venue.

`review.json` stores the decisions and search receipts. `basis.json` binds each
candidate to the fit, data and verification used by the review. `evidence.json`
stores five curated case assessments. `catalog-priors.json` stores the bounded Gaia
search. `software.json` identifies the implementation. `replay.json` records cache
reuse. Private raw responses and the run database remain in the durable run archive.

Run `python results/scholarly-2026-12-13/validate.py` to check the sealed snapshot.
The validator uses only this directory. It checks integrity and internal consistency;
it does not repeat external searches or independently reproduce the scientific fits.
