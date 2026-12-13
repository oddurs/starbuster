# Scholarly review of the 13 December 2026 orbit screen

**Thirty-three of 48 screened systems have at least one reported orbit in three Gaia tables.** Fifteen had no matching row in those tables. The search leaves priority open for those fifteen. All five systems reviewed in detail remain blocked by the [scientific gate](../../results/academic-2026-12-13/pipeline.json). Neither a catalog tier nor an editorial format changes that decision.

This review uses [the academic snapshot](../../results/academic-2026-12-13/README.md) at `97e0c79`. [Catalog receipts](catalog-priors.json) cover all 48 screening passes. [Case evidence](evidence.json) covers two historical drafts, one recovery, a historical lead whose current fit failed and a surviving lead. These five examples test distinct failure modes. Their outcomes cannot estimate a survey rate or a journal acceptance probability.

## Count systems and solutions separately

| ESA Gaia Archive table | Rows | Distinct systems | Additional systems in this order |
| --- | ---: | ---: | ---: |
| `gaiadr4.nss_two_body_orbit` | 21 | 19 | 19 |
| `gaiadr4.nss_two_body_orbit_supp` | 8 | 7 | 4 |
| `gaiadr3.nss_two_body_orbit` | 19 | 18 | 10 |

The [DR4 neighbourhood](https://gaia.aip.de/metadata/gaiadr4/dr3_neighbourhood/) returned 49 rows for 48 sources. Each source had one probable match after proper-motion propagation. No two selected sources shared a probable DR3 match. All probable IDs happened to agree numerically across releases. We used the match flags and kept the extra, non-probable neighbor of `1977099276019785984`. The archive reports these separations in milliarcseconds. The DR3–2MASS table uses arcseconds.

`KNOWN_ORBIT` means someone reported an orbital solution on the system. The case field `same_orbit` records a separate claim-specific comparison at the level of the reported periodic signal. A null value leaves the question open. Check each component, period, observation channel and solution type. A catalog fit can be wrong. For example, the only matching orbit on `1092115045554263296` has a DR3 spectroscopic period of 1.852 days. The local fit gives 2,228.497 days. The old orbit precludes a claim of previously unknown binarity. The link to this long-period signal remains unresolved. On `5257513176953227648` the DR4 supplement returns two fits near 1,171 days. Retain both and check shared observations before interpreting the agreement.

## Five claim assessments

**BH-023 · `1864682733293254016` · reanalysis.** SIMBAD returned zero bibliographic links. The [DR3 multiplicity catalog](https://doi.org/10.1051/0004-6361/202243782) nevertheless has an astrometric orbit at 210.963 days. DR4 reports a single-lined spectroscopic orbit at 211.885 days. The local 211.415-day fit cannot establish the first sky-plane orbit. DR3 already implies a 0.911 mas photocenter semimajor axis and 106.44° inclination. Compare those with the local 0.897 mas and 104.52°. One of six starts failed. Revisit aliases and quantify the overlap between releases before claiming a gain in precision.

**BH-015 · `4478420918484111360` · reanalysis.** SIMBAD links HD 169689, HD 169690, HIP 90313 and HR 6902. A [10-arcsecond SB9 cone](https://vizier.idia.ac.za/viz-bin/asu-tsv?-source=B%2Fsb9&-c=276.411644+%2B8.031975&-c.rs=10.0&-out.max=20&-out.all=1) returned HIP 90313 at 0.12 arcsec. [SB9 sequence 1050](https://vizier.idia.ac.za/viz-bin/asu-tsv?-source=B%2Fsb9%2Forbits&Seq=1050&-out.max=20&-out.all=1) attributes a 385-day orbit and two velocity amplitudes, 25.3 and 33.1 km/s, to [Griffin and Griffin (1986)](https://doi.org/10.1007/BF02714210). We read the catalog transcription. The original PDF timed out.

[Maceroni (2019), Table 1](https://popups.uliege.be/0037-9565/index.php?file=1&id=9264#page=6) gives 86.223° and eccentricity 0.315. The DR4 main table has a single-lined orbit. Its supplement adds a joint solution at 385.086 days, inclination 92.243° and axis 2.042 mas. The local fit gives 91.121° and 1.990 mas. Two of six starts failed. Check the supplementary Campbell columns even when Thiele–Innes columns are blank. Resolve component and angle conventions, band-dependent light ratios, spectral blending and covariance before interpreting differences. A single-lined classification cannot establish a dark companion.

**BH-039 · `2019208922116329856` · recovery.** DR3 already reports a joint 132.327-day orbit for HD 344394. The local 132.248-day solution tests recovery. One of ten starts failed and posterior mixing remains unresolved. Shared Gaia epochs limit independence.

**BH-045 · `5383818303849948544` · possible measurement extension.** [Desidera et al. (2015), HD 99409](https://openaccess.inaf.it/bitstream/20.500.12386/23971/1/aa23168-13.pdf#page=38) reported a 39 ± 7 day photometric period, a 4.3 km/s velocity difference and suspected binarity. Those observations overlap the [historical 39.798-day lead](../../results/broadening-2026-12-12/README.md). They do not determine a spectroscopic orbit. The current primary fit failed. Test stellar activity and rotation before treating a period match as orbital evidence.

**BH-048 · `2572477297664367360` · possible new orbit.** SIMBAD connects TYC 622-1301-1 to GSC 00622-01301. [Richichi et al. (2006), Table 5](https://www.aanda.org/articles/aa/pdf/2006/03/aa3901-05.pdf#page=12) logs a K-band lunar occultation on 23 November 2004. That identifier does not appear in the positive results in [Table 4](https://doi.org/10.1051/0004-6361:20053901). The observation alone neither establishes nor excludes the proposed companion. The local 110.030-day fit has unresolved posterior mixing and an out-of-sample check error. Obtain an independent velocity series and test the occultation geometry and contrast limit.

## Proposed review rule

Use the following questions separately. A favorable answer cannot compensate for a failed scientific gate. The questions adapt published guidance to this project. They are local recommendations.

1. **Which component does the claim concern?** Record the release, coordinates, epoch, motion, cone radius, all competing matches and aliases. Preserve numeric source IDs as strings. Require adjudication for split, merged or ambiguous objects.
2. **Which earlier work tests the same claim?** Following [PRISMA-S](https://doi.org/10.1186/s13643-020-01542-z), log databases, platforms, exact queries, dates, limits, counts, exclusions and deduplication. Pair [SIMBAD](https://simbad.astro.unistra.fr/simbad/) identifiers with [ADS object, position and text searches](https://ui.adsabs.harvard.edu/help/search/search-syntax). Object tags can share the same underlying index. Inspect machine-readable tables, preprints, errata and citing papers. Group versions by DOI, bibcode and title while retaining conflicting measurements. Repeat before submission. This targeted review did not complete an exhaustive ADS search.
3. **What does the proposed work add?** Compare each prior's data, model, measured quantity and errors against the proposed claim. A prior companion challenges a new-companion claim. A matching prior orbit challenges a new-orbit claim. A measurement extension needs a demonstrated additional constraint. A recovery tests an existing solution. A reanalysis must describe the changed assumption and its effect. [COPE's overlap guidance](https://doi.org/10.24318/cope.2019.2.13) informs disclosure of reused material. It cannot certify originality.
4. **Can the result be checked?** Resolve scientific blockers first. Cite the [specific dataset and canonical publication](https://journals.aas.org/references/). Pin dependencies, preserve input digests, publish lawful access instructions and follow the [AAS software policy](https://journals.aas.org/policy-statement-on-software/) on versioned citation and archiving. Following [PPoPP artifact review](https://ppopp25.sigplan.org/track/PPoPP-2025-artifact-evaluation), distinguish availability, successful execution and an independent team's reproduction. Record discrepancies.
5. **Which outlet fits the evidence?** [RNAAS](https://journals.aas.org/research-notes/) supports short non-peer-reviewed reports, including null results. Its [preparation rules](https://journals.aas.org/research-note-preparation-guidelines) allow 1,500 words including title, headings, captions and references, with 150 reserved for the required abstract. Use at most one figure or one table. A longer analysis needs space for competing models and validation. The [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/docs/exoplanet_criteria.html) separately assesses physical criteria, peer-reviewed evidence and follow-up. Its [reference-specific parameter rows](https://exoplanetarchive.ipac.caltech.edu/docs/API_PS_columns.html) illustrate why a preferred fit, an observation and a discovery have different meanings.

## Replay and limits

Use the exact TAP queries and request parameters in the JSON files. Recheck cardinality, column units and response completeness before comparing rows. The hashes cover raw responses. Without an explicit sort, a different row order can change a hash. The separate VizieR receipts contain encoded URLs. Web search rankings can change. The case file distinguishes failed document retrieval from a successful query with no matching record.

For DR3 point estimates, use the [Thiele–Innes conversion](https://doi.org/10.1051/0004-6361/202243969). With `u = (A²+B²+F²+G²)/2` and `v = AG−BF`, compute `a² = u + √(u²−v²)` and `i = acos(v/a²)`. Convert the angle to degrees. The case file preserves the coefficients. No covariance propagation or independent precision test was performed.

## Automated workflow

The writer hands each screening pass to Scholarly Review after scientific
qualification. Blocked sources receive a preflight report. The stage does not
change the scientific verdict or submit a manuscript. Enable fresh public queries
with `--search-literature`; the default uses recorded evidence and reports missing
or stale coverage. Response caches stay beside the private catalog.

```bash
stjarna --db data/discoveries.db --verify-and-write results/writer \
  --search-literature --literature-cache data/literature_cache
stjarna --db data/discoveries.db --scholarly-review results/scholarly-review.json \
  --search-literature --literature-cache data/literature_cache
```

A writer-enabled daemon runs the same final stage. `--search-literature` enables
its network refresh. `--scholarly-assessments` selects a curated comparison file;
`--catalog-priors` selects a recorded catalog search instead of the automatic
refresh. A supplied file must pass the same schema and provenance checks.

The live catalog search uses exact count queries before each bounded CSV query.
It preserves multiple solutions and probable-match ambiguity. The literature
collector searches Crossref and arXiv with every recorded alias. ADS is explicitly
unavailable without a token. A one-page limit is reported as truncation. Empty
results, malformed responses, dropped records, transport failures and expired
receipts remain distinct. Metadata hits are reading leads, not source identifications.

The five rubric dimensions score identity, search documentation, prior comparison,
claim novelty and reproducibility separately on a project-defined 0–4 scale.
Unknown values stay unknown. Scores never offset a blocker. `READY_FOR_AUTHOR_REVIEW`
means only that the recorded checks permit author review. RNAAS checks address
formatting. They do not predict acceptance, establish peer review or authorize release.

## Completed replay

The final replay retained 48 screening passes from 167 sources. The recorded
period, eccentricity, inclination, angular axis, alias status and fit outcome
match the preceding academic run within 1e-12 numerical tolerance. The four
successful case comparisons were checked against the new fit signatures. The
failed historical case remains excluded. All 167 scientific decisions remain
blocked. No draft or release-ready finding was produced.

The [sealed review](../../results/scholarly-2026-12-13/README.md) stores the current
ratings, evidence bindings and query receipts. The strict local suite executed
335 tests with zero skips. The live search recorded 678 query entries, including
optional unavailable ADS entries and shared topic queries. This is not a count
of unique network requests. Search coverage remains incomplete.
