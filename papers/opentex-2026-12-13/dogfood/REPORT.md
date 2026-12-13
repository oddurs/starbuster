# OpenTeX field test with three astronomy papers

13 December 2026 · OpenTeX CLI 1.4.0 · revision `95ba416df45189651121c435cdbea7fc765afe40`

**Fix PDF readiness first.** The catalog paper passed all six preflight checks. The local PDF command exited successfully with an empty warning list. The resulting PDF lacked its bibliography. A second risk affects the handoff to another researcher. The CLI uploaded the source but omitted the PDF and PNG copies of every figure.

The test used the catalog audit, validation report and prior-work audit. These are unsubmitted technical papers that share data. The checks below concern document preparation only.

## Implementation order

| Priority | Defect | Deliverable |
| --- | --- | --- |
| P1 | PDF success with missing bibliography and unresolved references | `paper-build-readiness.patch` |
| P1 | Successful pull writes zero-byte PNGs | `binary-project-pull.patch` |
| P1 | Metadata extraction corrupts valid LaTeX | `multiline-hypersetup.patch` |
| P2 | Push silently omits binary figure formats | Reproduction and transfer acceptance test |
| P2 | SVG and extensionless paths fail in Studio preview | Seven import controls and a PNG workaround |
| P2 | Author–year settings produce numeric preview citations | Full-paper guest reproduction |

## First use and project transfer

The landing page exposed **Open Studio** without a sign-in step. Guest Studio showed a starter paper, a preview thumbnail, a Research Paper option and a guest counter of 1/2 documents. Neither page recorded a browser error. The starter paper already occupied the first position. Label the example as a sample and explain whether it uses the guest allowance. This visit did not test offline persistence.

With the Serre AI Lab account, the authenticated CLI doctor passed all seven checks. The CLI created and linked three real projects. Each push preview matched its corresponding push. The MCP client discovered the tools, read lines 1–12 of the catalog project's `main.tex` and created a folder. The client moved all three projects into that folder and created one snapshot per project. A DOI lookup returned one Crossref record for the Golub and Pereyra paper. Later checks exercised MCP edits, a review comment and its resolution, project resources, review prompts and file search. The final projects contain complete PNG assets through MCP project creation. Their status is author review; no manuscript was submitted.

| Initial CLI push | Files reported | SVG included | PDF omitted | PNG omitted |
| --- | ---: | ---: | ---: | ---: |
| Catalog | 5 | 2 | 2 | 2 |
| Validation | 7 | 4 | 4 | 4 |
| Prior work | 4 | 1 | 1 | 1 |

Each source directory contained TeX, BibTeX, TOML, a JSON evidence ledger and three formats of each figure. The CLI extension list in `bin/opentex.mjs` includes SVG and excludes PDF, PNG and JSON. The push lists reflect that rule. Standard pdfLaTeX cannot use SVG directly with the papers' ordinary `graphicx` setup. Anyone copying only the pushed files would need to supply or convert the figures.

**Acceptance test for sync.** Put a PDF, PNG and SVG beside a source that includes the figure by basename. Preview, push and pull into an empty directory. Compare file hashes and compile there. List skipped files and the reason in both preview and final output. Flag any figure that loses its last compatible format. Offer explicit inclusion for research data files. Keep arbitrary local files private by default. This is a proposed test. The local build patches below do not change sync.

## Local PDF readiness and preflight

The catalog's default arXiv profile returned `ready: true`, score 100 and six passes. The checks covered configuration, length, citation keys, labels, media and draft markers. The source had four citation keys and three labels. The local build log still contained undefined citations, undefined figure references and `No file main.bbl.` The JSON output said `ok: true`, `pdfExists: true` and `warnings: []`. The log tail missed the diagnostics.

The [minimal build case](cli-build/README.md) reproduces the problem without a network connection. One pdfLaTeX pass printed **Section ?? cites [?].** Running BibTeX and two further pdfLaTeX passes produced **Section 1 cites [1].** and a reference entry. The build prototype completed the fixture and the catalog paper in three pdfLaTeX passes and one BibTeX run each. A missing citation key returned exit 1 after four passes. Biber used a simulated executable. Multiple bibliographies and a real Biber installation remain untested.

Show separate results for source checks, transfer completeness and final PDF checks. Inspect the complete final log, expose the backend and pass count, and fail if references remain unresolved at the pass limit. A venue profile cannot certify scientific merit or editorial acceptance.

## Metadata corruption

The validation paper exposed a separate failure in the local composer. Direct pdfLaTeX preserved the title and author in the [metadata fixture](cli-metadata/README.md). The CLI split a multiline `\hypersetup` command, left the author option outside the command and failed with `Missing \begin{document}`. A single line still produced a stray brace and an empty author. Moving the fields into the TOML metadata section preserved both values.

The prototype reads the balanced argument and preserves the title and author in the compiled fixture. Tests cover single-line and multiline options. Arbitrary macro expansion remains outside the test scope. The real validation source also required removing a duplicated extracted math macro and flattening a multiline title before composition. Those source workarounds are retained in the paper configuration; the metadata patch does not claim to solve all preamble extraction cases.

## Prototype checks

The two patches apply together under `git apply --check` at the revision above. Each had a separate clean checkout with Node.js 24.22.3 and pnpm 10.34.10. The [review archive](opentex-three-patch-review.tar.gz) contains all three patches, smoke checks and the check record. Individual patches are in [patches/](patches/).

| Patch | Focused tests before | Focused tests after | Separate full suite |
| --- | --- | --- | --- |
| `paper-build-readiness.patch` | 5 failed, 13 passed | 18 passed | 665 passed in 60 files |
| `multiline-hypersetup.patch` | 2 failed, 4 passed | 6 passed | 662 passed in 60 files |

Both `scripts/agent check` runs passed formatting, lint, types, tests and production build. Both builds warned about chunks larger than 500 kB. The full suites ran separately. Neither result establishes a combined release or a deployed service fix. The fixtures use trusted local TeX sources. No paper was submitted.


## Studio previews and downloaded assets

[Seven controlled guest imports](guest-svg/README.md) exposed two SVG limitations. Standard XML declarations prevent the native SVG parser from recognizing the source. Removing the declaration still produces an empty image source because the preview permits raster data URLs. Extensionless graphic paths also fail in the tested preview. Explicit PNG paths with PNG assets render both catalog figures. Preserve the sanitizer boundary; do not solve the problem by admitting arbitrary active content.

The final three manuscripts use that PNG workaround in Studio. Fresh anonymous imports displayed all seven figures at their original 2,100 pixel width. The previews displayed 9, 11 and 10 pages and 4, 5 and 15 bibliography entries. They showed no missing-citation markers or figure placeholders. The prior-work preview still used numbered citations despite author–year options in TeX and TOML. The checked TeX PDFs have 6, 8 and 8 pages. Preview pagination is a separate rendering result.

**New high-priority pull defect.** The original CLI successfully pulled all three complete projects but wrote seven zero-byte PNG files. The source files remained correct. MCP `resources/read` returned all seven original binary files with matching SHA-256 hashes. Those resources restored a separate download copy; all three papers then compiled with BibTeX and repeated LaTeX passes, with no unresolved citations, references or overfull boxes. The failed original downloads remain in the private test archive. A successful pull response must not imply asset integrity without checking decoded bytes.

The source-only CLI uploads and zero-byte binary downloads are separate defects. MCP project creation accepts binary PNG assets, and MCP resource reads preserve their bytes. This tested path produced complete projects without changing the hosted service.

The two original build patches also passed **together**: 24 focused tests and 667 tests across 60 files, plus formatting, lint, types and production build. All three papers compiled through the patched CLI with three LaTeX passes and one BibTeX run. A missing citation failed after four passes. These results apply to the pinned revision and local fixtures.

## Test boundaries

Authenticated CLI and MCP tests used the normal account and public interfaces. Browser checks used fresh anonymous Guest Studio sessions. They did not inspect an authenticated browser session, concurrent editing, invitations, billing or a hosted TeX engine. No public share link or journal submission was created. Biber used a simulated executable. Scientific review remains separate from PDF readiness.


## Binary pull patch and combined verification

The [binary pull reproduction](cli-pull/README.md) uses the actual API response shape in an offline test. Two regressions fail before the fix and pass after it. The focused suite changes from 2 failed and 38 passed to 40 passed. The pull-only full check passes 662 tests. With all three patches applied, the full check passes **669 tests across 60 files**, including formatting, lint, types and production build.

An offline transfer of the seven original PNGs reports success but preserves zero of seven hashes before the fix. After the fix, all seven hashes match and all **1,064,726 bytes** are preserved. The patched pull uses mocked API responses. Live binary integrity was checked separately through MCP resources, as described above.

Apply the three patches to the pinned OpenTeX revision, run the bundled smoke checks, and run the full project check before a product release. The archive contains SHA-256 checksums for its files. The patches do not fix SVG preview, citation style or omitted binary uploads. Those issues have separate reproduction steps and acceptance tests in this report.
