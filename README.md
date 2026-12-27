# Starbuster

Starbuster searches Gaia DR4 astrometry and radial velocities for candidate orbits. It retains exact fit observations, estimates local posterior intervals, retains competing RV periods, compares eclipse-motion models, and checks candidates against physical and archival evidence. Catalogs and manuscript bundles remain drafts until the scientific evidence supports publication.

## Architecture

- `starnoodle/`: Gaia data access, orbit and eclipse-motion solvers, ten evidence checks, the SQLite catalog, discovery daemon, branch calibration, plots, exports and CLI.
- `papers/opentex-2026-12-13/`: Three checked research papers, exact JSON-pointer claim ledgers, deterministic figures, sealed bundle manifest and OpenTeX field tests.
- `results/`: Tracked verified catalog outputs (`discoveries.json`, `discoveries.md`), orbit SVG plots (`plots/`), paper artifacts (`paper/`), and the publication submission bundle (`submission/`).
- `web/`: Next.js portal displaying the verified catalog, `/verification`, `/scholarly`, `/publications`, `/methods`, `/design`, and submission bundle downloads.
- `scripts/task`: Unified task runner (`fmt`, `fmt:check`, `lint`, `validate:papers`, `test:fast`, `test:ci`, `test:release`, `test`, `build`, `check`, `status`) shared by local development, git hooks, and CI.
- `scripts/validate_papers.py`, `scripts/build_papers.py`, `scripts/paper_figures.py`: Paper evidence validator, OpenTeX/pdfLaTeX builder, and deterministic figure generator.
- `scripts/agent`: Worktree and pull-request workflow CLI (`doctor`, `start`, `check`, `commit`, `pr`, `sync`, `done`, `prune`, `status`, `list`). See [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md).
- `tests/`: Unit tests (`tests/unit/`) and local-data integration tests (`tests/integration/`).

## Quickstart

Use [uv](https://docs.astral.sh/uv/getting-started/installation/) and Node.js.
CI uses uv 0.13.9, Python 3.13.18 and Node.js 24.22.3. The package requires Python 3.13 or later.

```bash
# Install the locked Python dependencies and development tools.
uv sync --locked --python 3.13.18
(cd web && npm ci)

# Optional for live archive access.
cp .env.example .env

git config core.hooksPath .githooks
./scripts/agent doctor
./scripts/task fmt:check
./scripts/task lint
./scripts/task validate:papers
./scripts/task test:ci
./scripts/task build
```

`test:ci` runs unit tests and deterministic orbit recovery without archive access.
It lists skipped tests and accepts only local Gaia cache or database skips.
`test:fast` runs the unit subset. `check` includes formatting, lint, tests and web build.

For a science release, also run `./scripts/task test:release`. This requires
the local Gaia benchmark files, the `data/raw/hunt_v2` sample and
`data/discoveries.db`. Any skipped test fails the release check.
Run `uv lock --check` to verify that the lock matches the project.

## Research strategy

The [comparative research review](docs/research-2026-12-12/README.md) compares
orbitize!, orvara, The Joker, PHOEBE, ellc and Gaia validation efforts. It sets
an implementation order and measurable release criteria for evidence states,
posterior inference, eclipse motion and discovery calibration.

## Verification and writing

The [critical academic audit](docs/academic-audit-2026-12-13/README.md) covers every
Python module, data service, publication path and operating boundary. It records
remaining limits as well as fixes. The [audit replay](results/academic-2026-12-13/README.md)
keeps immutable evidence and distinguishes screening passes from research drafts.
No candidate in these runs is an independently confirmed new discovery.

The [verification standards review](docs/verification-standards-2026-12-12/README.md)
sets a limited research-draft policy using 17 primary sources. The pipeline binds
reports to source files, retained observations, code and external evidence. Three
chronological holdouts refit each orbit and an acceleration null on training data.
Every required check must pass before a source enters the durable writer queue.

```bash
starbuster --db data/discoveries.db --verify-and-write results/writer \
  --verify-catalogs data/raw/verification_catalogs.json \
  --multiwavelength data/raw/multiwavelength.json --no-live-metadata --workers 4
```

The command refreshes verification, evaluates all screened sources and writes each
qualified dossier. The daemon runs the same handoff after each cycle. Use
`--daemon --no-writer` to disable that handoff. Cached predictions require matching
input, configuration, solver dependencies and runtime versions. Failed predictions
are retried. Jobs recover expired leases and stop after three failed attempts.
Reruns check existing file hashes. They do not overwrite an edited draft.

Each source receives a Markdown draft, an AASTeX draft, evidence, references, a
claim ledger and file hashes under its dossier hash. The credited author is
**Oddur Sigurdsson, Serre AI**. Drafts stay local. Author review, contact details,
disclosures and submission decisions remain unresolved. A passing draft policy
cannot establish novelty, independent confirmation or companion identity.

The [recorded run](results/verification-2026-12-12/README.md) retains the decisions
and drafts. The portal's `/verification` page displays the daemon snapshot. For a
standalone run, copy its `pipeline.json` to `results/verification-pipeline.json`
after checking the run.

## Scholarly Review

The [novelty and release-readiness review](docs/scholarly-review-2026-12-13/README.md)
searches primary and supplementary Gaia orbit tables, verifies cross-release
identities, and records bounded Crossref and arXiv searches. It separates an older
observation, a companion signal, and a prior orbital solution. The writer and daemon
run this final stage automatically. Run a standalone review with `--scholarly-review`,
and pass `--search-literature` for fresh queries:

```bash
starbuster --db data/discoveries.db --scholarly-review results/scholarly-review.json
```

The portal's `/scholarly` view shows prior work, independent rubric dimensions,
search limits and release blockers. No score overrides a failed scientific gate.

## Research Papers

The [checked paper bundle](papers/opentex-2026-12-13/README.md) stores three
unsubmitted manuscripts (catalog audit, validation report, and prior-work audit),
exact JSON-pointer claim ledgers, deterministic figures, and OpenTeX field-test records.

```bash
# Verify every claim pointer, figure hash, and sealed paper bundle file
python3 scripts/validate_papers.py

# Rebuild PDFs, bibliographies, and source archives through OpenTeX and pdfLaTeX
python3 scripts/build_papers.py --out /tmp/starbuster-paper-build

# Regenerate deterministic figures from frozen snapshots (requires Matplotlib)
python scripts/paper_figures.py
```

## Discovery search records

The drip engine (`scripts/drip.py`) continues this search without an end. See [ops/README.md](ops/README.md).

The [first drip finds](results/drip-finds-2026-12-27/README.md) are a candidate for three stars that all eclipse, with the next event near 22 January 2027, and 35 more eclipsing stars.

The [search for triple stars](results/triple-stars-2026-12-27/README.md) found two known triples again and a second new candidate.

The [eclipse calendar](results/eclipse-calendar-2026-12-27/README.md) checks the 163 new eclipsing stars in the TESS images and predicts their eclipses in 2027.

The [predicted eclipse run](results/predicted-eclipses-2026-12-27/README.md) calculates eclipse dates from Gaia orbits and finds the dips in TESS data. 922 stars eclipse on the predicted date, against 17 on wrong dates. 163 of them have no earlier record in our search.

The [deep timing run](results/deep-timing-2026-12-27/README.md) times 31,643 more stars. In 15 of them, a signal follows the companion at the orbit phase that Gaia measured. One is the naked-eye star HR 6826.

The [multi-signal run](results/multi-clock-2026-12-27/README.md) follows up to six signals per star. In 18 systems, two to six independent signals of the companion agree on the mass ratio. It adds 31 confirmed companion signals.

The [companion timing run](results/pair-clock-2026-12-25/README.md) times the flicker of heavy companions with TESS. 101 signals follow the Gaia orbit of the companion, and 60 of them have no earlier record in our search. The test needs no eclipse.

The [orbit census](results/orbit-census-2026-12-25/README.md) measures companion light for 334,802 Gaia DR4 orbits. 863 heavy companions emit light but are too faint to be one star. Of these candidate hidden pairs, 86 contain a known eclipsing binary.

The [compact-object light test](results/sb1-light-2026-12-25/README.md) checks 151 published candidates. Of 16 open candidates that the data can judge, 15 have luminous companions and none is dark. The published white dwarf candidate J0107-2827 also has a luminous companion.

The [photocentre dilution run](results/dilution-2026-12-25/README.md) measures companion light for 104 stars. It gives the first inclination that we know of for the published white dwarf binary J1111+5515, and one new white dwarf candidate, HD 54621.
||||||| parent of c0d9201 (feat: rank fresh Gaia orbit targets and test 49 candidates)

The [14 December target ranking test](results/scout-2026-12-14/README.md) screened 49 fresh targets after checking earlier Gaia orbits. Eleven candidates passed all three prediction blocks. None passed full verification. The report includes commands to select a new sample and fetch epoch pairs from ESA's bulk archive.

The [broadening discovery run](results/broadening-2026-12-12/README.md) fixes all four broadened Gaia DR4 TAP queries, harvests 66 fresh targets via ESA's DR4 CDN VOParquet repository, and adds 12 screened orbits (`BH-039`–`BH-050`, six DR3 NSS recoveries/upgrades and six new orbital leads) alongside honest null yields in the bright white-dwarf and nearby M-dwarf niches.

The [RV alternatives run](results/rv-modes-2026-12-12/README.md) retains 222 fits across 22 sources, checks 90 paired simulations, and exposes ambiguous periods in the portal. The branch keeps primary decisions unchanged and reports incomplete searches.

The [research-grade engine run](results/release-2026-12-12/README.md) compares fixed predictions with orbitize!, retains exact observation masks, tests 728 primary/residual simulations, and scores eclipse motion with chronological holdouts. The run records failures and limits alongside successful recoveries.

The [strengthened engine run](results/engine-2026-12-12/README.md) reprocesses 101 fits, scores residuals for all 98 usable fits and refreshes verification and the public catalog. It records research-based changes, calibration limits and the pending download queue.

The [deep eclipse-motion run](results/deep-2026-12-12/README.md) tests independent optical and infrared eclipse timing and competing motion models. The [creative search](results/creative-2026-12-12/README.md) examines rejected-fit residuals and multi-band signals. The resulting physical interpretations remain unconfirmed.

The [12 December run](results/run-2026-12-12/README.md) produced no new fits because epoch downloads failed. It preserves a 33-target retry queue, six new metadata selections, broader prior-catalog checks and a ten-check reassessment of the earlier candidates.

The [11 December search report](results/search-2026-12-11.md) records 17 newly screened targets, seven screening passes, and two leads without a prior orbit found in the checked catalogs. It includes verification results, prior-catalog matches, input hashes, and diagnostic plots. The leads remain unconfirmed.

## CLI Usage

The package installs the `starbuster` command (and keeps `stjarna` and `starnoodle` as aliases). The Python module keeps the name `starnoodle` because recorded evidence hashes refer to its paths.
Catalog subcommands require `--db`:

```bash
# Inspect catalog summary and queue state
starbuster --db data/discoveries.db --status

# Run the continuous discovery and verification daemon
starbuster --db data/discoveries.db --daemon

# Retain RV alternatives without changing primary screening
starbuster --db data/discoveries.db --score-rv-modes

# Re-run the ten evidence checks across catalog entries
starbuster --db data/discoveries.db --verify-all

# Run the standalone scholarly novelty and release-readiness review
starbuster --db data/discoveries.db --scholarly-review results/scholarly-review.json

# Export paper tables, VOTable, ECSV, and BibTeX to results/paper/
starbuster --db data/discoveries.db --export-paper

# Export the filtered RNAAS manuscript, Zenodo metadata, ECSV/VOTable, and SHA256SUMS
starbuster --db data/discoveries.db --export-submission
```

## Live Portal

The interactive catalog, verification pipeline, `/scholarly` review, publications hub,
`/design` system reference, and submission bundle viewer are served at
[https://starbuster.oddurs.com](https://starbuster.oddurs.com).

To run the portal locally:

```bash
cd web
npm run dev
```

## Scientific Disclaimer

Orbit solutions in this repository derive from Gaia DR4 epoch astrometry, Gaia radial velocities, and archival multi-wavelength catalogs. Compact-object and dark-companion candidates are provisional until confirmed by independent high-resolution spectroscopy, multi-epoch radial-velocity monitoring, and photometric follow-up.

## Citation and Acknowledgments

This work uses data from the European Space Agency (ESA) mission [Gaia](https://www.cosmos.esa.int/gaia), processed by the Gaia Data Processing and Analysis Consortium (DPAC). This project also uses the SIMBAD database and the VizieR catalogue access tool, operated at CDS, Strasbourg, France, and the [Astropy](https://www.astropy.org/) software package.

See `results/paper/references.bib` and `results/submission/references.bib` for full BibTeX citations, and `results/submission/.zenodo.json` for dataset deposit metadata.

## License

MIT License. See [LICENSE](LICENSE).
