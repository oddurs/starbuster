# Local composer splits a multiline PDF metadata command

OpenTeX CLI 1.4.0 at `95ba416` changed valid LaTeX into a file that
could no longer compile. The failure affected the validation paper.
The fixture has no citations or figures. It isolates metadata handling
from fonts and bibliography passes.

## Reproduce offline

Set `OPENTEX_CLI` to the absolute path of a local OpenTeX checkout's
`bin/opentex.mjs`. Run from this directory with Node.js, pdfLaTeX and
`pdfinfo` available.

```sh
set -eu
: "${OPENTEX_CLI:?Set OPENTEX_CLI to the absolute CLI entry point}"
work=$(mktemp -d)
cp main.tex "$work/"
cd "$work"
mkdir raw
pdflatex -output-directory=raw -no-shell-escape -halt-on-error main.tex
pdfinfo raw/main.pdf | grep -E '^(Title|Author):'
node "$OPENTEX_CLI" build --format tex --out out --json
grep -nE 'hypersetup|pdfauthor' out/main.tex
node "$OPENTEX_CLI" build --format pdf --out pdf --json
```

On 13 December 2026, direct pdfLaTeX preserved title `Orbit, light and motion`
and author `Oddur Sigurdsson`. The CLI's TeX output inserted an escaped
opening brace into the title and left `pdfauthor={Oddur Sigurdsson}}`
outside the command. The PDF build exited 1 with
`LaTeX Error: Missing \begin{document}.`

Moving both options onto one line produced a PDF with a stray opening
brace in the title and a blank author. For an observed workaround,
remove the entire inline metadata command and put these fields in
`opentex.toml`. The original CLI then preserved both values.

```toml
[metadata]
title = "Orbit, light and motion"
author = "Oddur Sigurdsson"
```

## Acceptance checks

In `src/compiler/preamble-core.mjs`, the option regex stops at the first
closing brace. The exporter drops only the first physical line. Read a
complete balanced argument for parsing, extraction and emission. Preserve
trailing commands, skip commented braces and honor author masking. Check
the actual PDF metadata alongside the build exit code.

An isolated prototype passed both single-line and multiline regression
tests. The compiled fixture preserved the direct pdfLaTeX title and
author. The tests cover ordinary options with the opening brace on the
command line. They do not cover arbitrary TeX macro expansion.
