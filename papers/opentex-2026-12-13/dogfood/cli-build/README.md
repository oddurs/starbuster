# Local PDF build reports success before references resolve

OpenTeX CLI 1.4.0 at `95ba416` exited 0 after one local pdfLaTeX pass.
The JSON said `"ok": true`, `"pdfExists": true` and `"warnings": []`.
The PDF read **Section ?? cites [?].** and omitted the bibliography.
The same failure affected the catalog paper. A submission script that checks
only the exit code and the JSON can accept an incomplete paper.

## Reproduce offline

Run from this directory. Set `OPENTEX_CLI` to the absolute path of an
installed OpenTeX checkout's `bin/opentex.mjs`. The test uses Node.js,
pdfLaTeX, BibTeX and `pdftotext`. No account is required.

```sh
set -eu
: "${OPENTEX_CLI:?Set OPENTEX_CLI to the absolute CLI entry point}"
work=$(mktemp -d)
cp main.tex references.bib opentex.toml "$work/"
cd "$work"
node "$OPENTEX_CLI" build --format pdf --out out --json > build.json
cat build.json
grep -E 'Warning:|No file main.bbl' out/main.log
pdftotext -layout out/main.pdf -
```

The log reported both undefined labels and `No file main.bbl.`.
The last ten lines in `logTail` omitted those diagnostics.
For a control, continue in the same temporary directory.

```sh
cd out
bibtex main
pdflatex -no-shell-escape -interaction=nonstopmode -halt-on-error main.tex
pdflatex -no-shell-escape -interaction=nonstopmode -halt-on-error main.tex
pdftotext -layout main.pdf -
```

The control printed **Section 1 cites [1].** and the Kepler entry under
References. We tested with Node.js 24.22.3, pdfTeX 1.40.26 and BibTeX
0.99d on 13 December 2026.

## Acceptance checks

In `runBuildCommand` in `bin/opentex-config.mjs`, inspect the fresh job log
and auxiliary files. Choose BibTeX for a bibliography request in the AUX
file or Biber for a fresh BCF file. Use a fixed executable and argument
array with the shell disabled. Bound the number of passes. Report the
backend, pass count and final warnings. Fail on missing tools, stale or
empty output, or unresolved labels at the limit. Keep the remote path
separate.

An isolated prototype completed this fixture and the catalog paper with
one BibTeX run and three pdfLaTeX passes each. A missing citation key
returned exit 1 and `ok: false` after four passes. The Biber test used a
simulated executable. The prototype targets a single bibliography in a
trusted local project. We did not test a real Biber installation or
multiple bibliographies.
