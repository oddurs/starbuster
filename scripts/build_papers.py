"""Build the three research reports through OpenTeX, then complete TeX passes.

OpenTeX 1.4.0 runs one LaTeX pass. Explicit bibliography and reference passes
keep the delivered PDFs usable until the proposed build fix is released.
"""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

from validate_papers import PAPERS, validate

FIGURES = {
    "catalog": ("screening", "checks"),
    "validation": ("calibration", "rv-modes", "residuals", "eclipse"),
    "prior-work": ("prior-overlap",),
}


def run(args, cwd, log):
    env = {**os.environ, "SOURCE_DATE_EPOCH": "1797120000", "FORCE_SOURCE_DATE": "1"}
    result = subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=True, check=False)
    log.write_text(result.stdout + result.stderr)
    if result.returncode:
        raise RuntimeError(f"Command failed ({result.returncode}); see {log}")


def build(output):
    validate()
    output.mkdir(parents=True, exist_ok=True)
    papers: dict[str, dict[str, Any]] = {}
    manifest: dict[str, Any] = {
        "author": "Oddur Sigurdsson",
        "affiliation": "Serre AI",
        "status": "unsubmitted",
        "papers": papers,
    }
    for slug, figures in FIGURES.items():
        target = output / slug
        if target.exists():
            raise ValueError(f"Use a new output directory; refusing to overwrite {target}")
        source, compiled, logs = target / "source", target / "compiled", target / "logs"
        for folder in (source / "figures", compiled, logs):
            folder.mkdir(parents=True)
        for name in ("main.tex", "references.bib", "opentex.toml"):
            shutil.copy2(PAPERS / slug / name, source / name)
        for figure in figures:
            for extension in ("pdf", "svg", "png"):
                shutil.copy2(PAPERS / "figures" / f"{figure}.{extension}", source / "figures")
        run(["opentex", "version", "--json"], source, logs / "version.json")
        run(["opentex", "config", "validate", "--dir", str(source), "--json"], source, logs / "config.json")
        run(
            ["opentex", "preflight", "--venue", "arxiv", "--dir", str(source), "--json"],
            source,
            logs / "preflight.json",
        )
        for format_name, destination in (("pdf", compiled), ("tex", target / "tex"), ("arxiv", target / "arxiv")):
            run(
                [
                    "opentex",
                    "build",
                    "--format",
                    format_name,
                    "--engine",
                    "pdflatex",
                    "--dir",
                    str(source),
                    "--out",
                    str(destination),
                    "--json",
                ],
                source,
                logs / f"opentex-{format_name}.json",
            )
        run(["bibtex", "main"], compiled, logs / "bibtex.txt")
        for number in (2, 3):
            run(
                ["pdflatex", "-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", "main.tex"],
                compiled,
                logs / f"latex-{number}.txt",
            )
        log = (compiled / "main.log").read_text()
        bad = re.findall(r"^.*(?:undefined|Rerun to get|Overfull|Fatal error|LaTeX Error).*$", log, re.MULTILINE)
        if bad:
            raise ValueError(f"Unresolved PDF issues in {slug}: " + "\n".join(bad))
        run(["pdfinfo", "main.pdf"], compiled, logs / "pdfinfo.txt")
        run(["pdffonts", "main.pdf"], compiled, logs / "pdffonts.txt")
        run(["pdftotext", "-layout", "main.pdf", "main.txt"], compiled, logs / "pdftotext.txt")
        if "??" in (compiled / "main.txt").read_text():
            raise ValueError(f"Unresolved cross-reference in extracted text: {slug}")
        final = target / f"stjarna-{slug}.pdf"
        shutil.copy2(compiled / "main.pdf", final)
        # A complete bibliography lets the source archive build without network access.
        for folder in (target / "tex", target / "arxiv"):
            shutil.copy2(compiled / "main.bbl", folder / "main.bbl")
        shutil.make_archive(str(target / f"stjarna-{slug}-source"), "zip", target / "tex")
        papers[slug] = {
            "pdf_sha256": hashlib.sha256(final.read_bytes()).hexdigest(),
            "completed_with": "OpenTeX export, BibTeX, two explicit pdflatex passes",
            "unresolved_citations_or_references": 0,
            "overfull_boxes": 0,
        }
        print(f"PASS {slug}: PDF, bibliography, references, source and arXiv exports", flush=True)
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    build(parser.parse_args().out.resolve())
