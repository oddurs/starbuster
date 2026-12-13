# Reading the scholarly review

Open `/scholarly` for the screening passes. Select a Gaia DR4 source ID to see the claim, scientific checks, evidence, literature queries and RNAAS requirements. The same review is available from the source page. The page reads local snapshots. It never sends a query or submits a manuscript.

## Interpreting the evidence

- **Screening** selects an orbit for review. The tier and selected NSS tables describe that screening pass. Read the prior records for additional catalog solutions, including supplements and older releases.
- **Prior work** separates orbital solutions from signals and historical observations. A catalog match can establish a prior solution without resolving whether the local measurement adds information.
- **Search coverage** describes a bounded set of queries. A truncated page may count as retrieved. It leaves coverage incomplete for a required query. An unavailable optional service appears in the log. Metadata matches need a source identity check. An empty search does not establish novelty.
- **Evidence scores** apply to separate dimensions of the proposed claim. Unknown differs from zero. A known orbit may warrant a recovery study even when the orbit itself has no novelty. Scores cannot cancel a scientific blocker or predict journal acceptance.
- **Author review** is an internal step. A matching written dossier and current verification decision are necessary. The author retains responsibility for review and submission.

## Snapshot checks

The server reads `results/scholarly-review.json`, `results/discoveries.json` and `results/verification-pipeline.json`. It checks source IDs as decimal strings, the policy reference, the recorded fit and data signatures, verification evidence, scientific status and dossier hash. It rejects contradictory totals or readiness states. Requests outside the validity interval show a stale notice. Missing or invalid input leaves readiness unavailable.

The portal compares recorded values. It does not recompute the fit, audit raw observations or authenticate the publisher of a file. A matching report can omit work outside its documented search scope.

## Interface choices

The review uses the existing Workbench typeface and navigation so source pages and
review pages form one tool. Blue identifies links. Neutral rules separate evidence
sections. The source list uses a table on desktop and labeled rows on narrow screens.
The cohort totals remain visible because the reviewer must distinguish screening
passes, known systems and author-review eligibility. These are live snapshot counts.
Status text has no animation. Technical hashes and queries use code type; labels and
measurements use the interface typeface. No gradient, glow or decorative icon grid
was added.
