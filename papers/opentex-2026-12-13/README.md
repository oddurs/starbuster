# Stjarna research reports

Oddur Sigurdsson · Serre AI · 13 December 2026

Three unsubmitted reports describe the audit, numerical tests and prior-work review. They share evidence and are companion technical reports. They do not establish three independent discoveries. The screen contains **167 sources, 48 primary passes and zero confirmed new discoveries**. No candidate meets the automated manuscript or author release requirements.

| Report | Checked PDF | Editable source | OpenTeX project |
| --- | --- | --- | --- |
| A failure-aware audit of 167 Gaia orbital screens | [6 pages](pdfs/stjarna-catalog.pdf) | [ZIP](exports/stjarna-catalog-source.zip) · [TeX](catalog/main.tex) | [Open catalog audit](https://opentex.org/app/doc/proj-831253b4-e) |
| Which orbital signals survive a change in the analysis? | [8 pages](pdfs/stjarna-validation.pdf) | [ZIP](exports/stjarna-validation-source.zip) · [TeX](validation/main.tex) | [Open validation report](https://opentex.org/app/doc/proj-75baf994-e) |
| What did the orbit search recover? | [8 pages](pdfs/stjarna-prior-work.pdf) | [ZIP](exports/stjarna-prior-work-source.zip) · [TeX](prior-work/main.tex) | [Open prior-work audit](https://opentex.org/app/doc/proj-80c85a5f-2) |

The OpenTeX projects belong to the Serre AI workspace. They are marked for author review and require account access. Earlier text-only transfer tests are archived. The checked PDFs contain vector figures. The Studio copies use explicit PNG paths because the tested preview does not render the SVG copies. Studio pagination and citation style differ from the TeX output.

## Evidence and figures

The three `claims.json` ledgers record 3,878 exact values with source hashes and JSON pointers. The seven [figures](figures/) include vector PDF, SVG, 300 dpi PNG and chart-data JSON. Their [manifest](figures/manifest.json) records source and output hashes. The ledgers support an audit of recorded values. They do not prove the scientific interpretation or replace a fit replay.

The underlying scientific snapshots are [academic](../../results/academic-2026-12-13/) and [scholarly](../../results/scholarly-2026-12-13/). The methods paper also identifies historical experiments with different cohorts. Raw epoch caches and some live search receipts remain in the private run archive. Independent fit reproduction requires those documented inputs.

Run the evidence check from the repository root:

```sh
python3 scripts/validate_papers.py
```

The unit suite also checks that changed evidence values, source bytes and figure bytes fail validation.

## Rebuild the PDFs

Use OpenTeX CLI 1.4.0 at revision `95ba416df45189651121c435cdbea7fc765afe40`, Python 3.13, pdfLaTeX, BibTeX, Latin Modern fonts and Poppler utilities. The tested TeX installation includes the base, recommended LaTeX, recommended fonts and pictures packages. No cloud login is needed for a local build.

```sh
python3 scripts/build_papers.py --out /tmp/stjarna-paper-build
```

Choose a new output directory. The script validates the evidence, runs OpenTeX configuration checks and source preflight, and exports PDF, TeX and arXiv source. It then runs BibTeX and two explicit LaTeX passes. These extra passes compensate for a verified defect in the tested CLI. The final log must contain no unresolved references, citations or overfull boxes. The command also creates complete source ZIPs with the bibliography. It does not submit a paper.

The archived source ZIPs can be compiled without OpenTeX: extract a ZIP, run `pdflatex -no-shell-escape main.tex`, `bibtex main`, then run pdfLaTeX twice more. Use the vector figure files supplied in the archive.

To regenerate the figures, use a separate environment with Matplotlib 3.11.2 and run `python scripts/paper_figures.py`. The figure manifest records the tested runtime. Keep this dependency outside the engine environment. Two original renders produced identical bytes for all 29 figure artifacts.

## OpenTeX product findings

Read the [field-test report](dogfood/REPORT.md) or its [OpenTeX copy](https://opentex.org/app/doc/proj-66991f9e-2) for reproduced failures, workarounds, tested patches and acceptance tests. The report separates local CLI builds, authenticated MCP operations and anonymous browser previews. The proposed OpenTeX patches are review artifacts; they are not deployed changes.

The [MCP bridge helper](../../scripts/opentex_mcp.py) uses the normal authenticated CLI. It does not read credentials. Keep the CLI credential file outside this repository and all paper bundles.
