"""Render a local, unsubmitted research draft from a qualified evidence snapshot."""

from __future__ import annotations

import errno
import hashlib
import json
import math
import re
from collections.abc import Mapping
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from starnoodle.qualification import qualify_candidate

DEFAULT_AUTHOR = "Oddur Sigurdsson"
DEFAULT_AFFILIATION = "Serre AI"


def _canonical(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()


def dossier_sha256(dossier: Mapping[str, Any]) -> str:
    """Digest the UTF-8 canonical evidence payload, without a trailing newline."""
    return hashlib.sha256(_canonical(dict(dossier))).hexdigest()


def tex_text(value: str) -> str:
    """Treat supplied fields as literal text in TeX."""
    special: dict[str, str | int | None] = {c: "\\" + c for c in "#$%&_{}"}
    special.update({"\\": r"\textbackslash{}", "~": r"\textasciitilde{}", "^": r"\textasciicircum{}"})
    return " ".join(value.split()).translate(str.maketrans(special))


def _text(value: Any) -> str:
    if not isinstance(value, str) or not value.strip() or not value.isprintable():
        raise ValueError("expected single-line text")
    return value


def _md(value: str) -> str:
    return re.sub(r"([\\`*{}\[\]()#+!|_<>~])", r"\\\1", value)


def _validate(d: dict[str, Any], source_id: str, policy: str) -> None:
    q, c, v = d["qualification"], d["candidate"], d["validation"]
    if type(d["schema_version"]) is not int or d["schema_version"] != 1:
        raise ValueError("unknown dossier schema")
    if not re.fullmatch(r"[1-9][0-9]{0,18}", source_id) or any(
        record["source_id"] != source_id for record in (d, q, c)
    ):
        raise ValueError("source ID mismatch")
    if (
        not re.fullmatch("[0-9a-f]{64}", policy)
        or q["policy_sha256"] != policy
        or d["policy_version"] != q["policy_version"]
        or not _text(d["policy_version"])
    ):
        raise ValueError("policy mismatch")
    # Replay the policy on exactly the immutable evidence we will publish.
    if q["status"] != "READY" or _canonical(q) != _canonical(
        qualify_candidate(c, provenance=d["provenance"], validation=v)
    ):
        raise ValueError("qualification incomplete or inconsistent")
    if not isinstance(d["references"], list) or not d["references"]:
        raise ValueError("missing references")
    for ref in d["references"]:
        _text(ref["title"])
        _text(ref["id"])
        if not re.fullmatch(r"https://[A-Za-z0-9.-]+/[A-Za-z0-9._~:/?=&%+-]*", _text(ref["url"])):
            raise ValueError("invalid reference URL")


def _sections(d: dict[str, Any]) -> tuple[list[tuple[str, str]], list[dict[str, Any]]]:
    facts: list[dict[str, Any]] = []

    def number(pointer: str, unit: str = "") -> float:
        value: Any = d
        for key in pointer.split("/")[1:]:
            value = value[key]
        if type(value) not in (float, int) or not math.isfinite(value):
            raise ValueError(f"invalid measurement at {pointer}")
        facts.append({"pointer": pointer, "value": value, "unit": unit})
        return float(value)

    c = d["candidate"]
    model = {
        "astro": "astrometric orbit",
        "joint": "joint astrometry and radial velocity orbit",
        "triple": "astrometric orbit with acceleration",
    }[c["mode"]]
    period = number("/candidate/period", "d")
    ecc = number("/candidate/eccentricity")
    axis = number("/candidate/semi_major_axis", "mas")
    n = number("/candidate/n_transits", "transits")
    if not (period > 0 and 0 <= ecc < 1 and axis > 0 and n.is_integer() and n > 0):
        raise ValueError("invalid orbital parameters")
    summary = f"I assess the {model} for Gaia DR4 source {d['source_id']}."
    summary += (
        f" The fitted period is {period:.7g} days. The solution is a candidate for follow-up. "
        "The analysis does not establish novelty, companion type or independent confirmation."
    )
    parameters = (
        f"The primary fit uses {int(n)} astrometric transits. It gives an eccentricity of {ecc:.5g} "
        f"and a photocentre semimajor axis of {axis:.6g} mas."
    )
    prior_context = {
        "SB1_UPGRADED": "The selected Gaia table reports an SB1 solution.",
        "ACCEL_UPGRADED": "The selected Gaia tables already report acceleration.",
        "PUBLISHED_ASTRO": "The selected Gaia tables already contain an astrometric solution.",
        "VIM_FLAGGED": "The selected Gaia tables flag variability-induced motion.",
        "UNMODELED": "The selected Gaia tables did not identify an existing orbital model.",
    }[c["verification"]["nss_status"]["publication_status"]]
    if c.get("sb1_metadata"):
        prior = number("/candidate/sb1_metadata/period", "d")
        if prior <= 0:
            raise ValueError("invalid spectroscopic period")
        prior_context += (
            f" A separate astrometric fit seeded by the spectroscopic solution "
            f"uses a period of {prior:.7g} days. It reuses the astrometry."
        )
    method = {
        "marginalized_student_t_is": "importance sampling",
        "marginalized_goodman_weare_mcmc": "ensemble Markov chain Monte Carlo",
        "marginalized_joint_student_t_is": "importance sampling",
        "marginalized_joint_demc": "differential-evolution Markov chain Monte Carlo",
        "goodman_weare_mcmc": "ensemble Markov chain Monte Carlo",
    }[c["posterior"]["method"]]
    ess = number("/candidate/posterior/ess")
    lo, mid, hi = (number(f"/candidate/posterior/quantiles/period/{key}", "d") for key in ("p16", "p50", "p84"))
    parameters += (
        f" I used {method} on the retained data. The reported effective sample size is {ess:.5g}."
        f" The conditional period posterior has median {mid:.7g} days and "
        f"16th and 84th percentiles of {lo:.7g} and {hi:.7g} days. "
        "These summaries can miss competing orbital solutions."
    )
    n_test = int(number("/validation/n_transits", "transits"))
    nblocks = int(number("/validation/n_completed", "blocks"))
    orbit = number("/validation/pooled/orbit_rms_mas", "mas")
    null = number("/validation/pooled/null_rms_mas", "mas")
    delta = number("/validation/pooled/delta_log_score")
    worst = number("/validation/pooled/worst_block_delta_log_score")
    if not (0 <= orbit < null and delta >= worst > 0):
        raise ValueError("inconsistent pooled validation")
    cv = (
        f"I split {n_test} astrometric transits into {nblocks} chronological blocks. "
        "I held out each block in turn and refit both models on the other blocks. "
        f"The pooled root mean square residual was {orbit:.5g} mas for the orbital model and "
        f"{null:.5g} mas for the acceleration model without an orbit. The total log score gain was "
        f"{delta:.5g}. The smallest block gain was {worst:.5g}. "
        "These scores use fitted noise and linearized parameter variance. "
        "They ignore between-transit predictive covariance. "
        "The test is conditional on selection from the same observations."
    )
    checks = ", ".join(f"{_text(item['name'])} ({item['status']})" for item in c["verification"]["checks"])
    limits = (
        "Catalog checks have limited coverage. Blending, scan geometry and aliases can affect the inferred orbit. "
        "Compare independent observations at phases where competing solutions predict different motion."
    )
    if c["mode"] == "triple":
        limits += " The acceleration term alone cannot establish a hierarchical system."
    return [
        ("Abstract", summary),
        ("Catalog context", prior_context),
        ("Orbital solution", parameters),
        ("Blocked prediction test", cv),
        ("Recorded verification checks", checks),
        ("Limitations and follow-up", limits),
        (
            "Author review required",
            "Draft only. Unsubmitted. The author must check the analysis and citations, approve the claims, supply contact details and a postal affiliation, and complete required disclosures. Verify the data and software references before submission.",
        ),
    ], facts


def _payload(d: dict[str, Any], raw: bytes, digest: str) -> dict[str, bytes]:
    name = _text(d["author"]["name"])
    affiliation = _text(d["author"]["affiliation"])
    title = f"Candidate orbital solution for Gaia DR4 source {d['source_id']}"
    sections, facts = _sections(d)
    md = [f"# {title}", f"{_md(name)}  \n{_md(affiliation)}", "**Research draft. Unsubmitted.**"]
    tex = [
        r"\documentclass{aastex702}",
        r"\begin{document}",
        rf"\title{{Research draft (unsubmitted). {title}}}",
        rf"\author{{{tex_text(name)}}}",
        rf"\affiliation{{{tex_text(affiliation)}}}",
        r"% AASTeX 7 requires an author-supplied email before compilation.",
    ]
    for heading, body in sections:
        md.extend([f"## {heading}", _md(body)])
        if heading == "Abstract":
            tex.extend([r"\begin{abstract}", tex_text(body), r"\end{abstract}"])
        else:
            tex.extend([rf"\section{{{heading}}}", tex_text(body)])
    md.append("## Sources for review")
    tex.append(r"\section{Sources for review}")
    for ref in d["references"]:
        md.append(f"- [{_md(ref['title'])}](<{ref['url']}>)")
        tex.append(rf"{tex_text(ref['title'])}. \url{{{ref['url']}}}\par")
    tex.append(r"\end{document}")
    ledger = {
        "source_id": d["source_id"],
        "dossier_sha256": digest,
        "claim_scope": _text(d["claim_scope"]),
        "facts": facts,
        "context_pointers": [
            "/candidate/mode",
            "/candidate/verification/checks",
            "/candidate/verification/nss_status/publication_status",
            "/candidate/posterior/method",
            "/validation/folds",
            "/references",
        ],
        **{key: d["qualification"][key] for key in ("allowed_claims", "prohibited_claims", "submission_blockers")},
    }
    return {
        "manuscript.md": ("\n\n".join(md) + "\n").encode(),
        "manuscript.tex": ("\n".join(tex) + "\n").encode(),
        "evidence.json": raw,
        "claim-ledger.json": _canonical(ledger),
        "references.json": _canonical(d["references"]),
    }


def _publish(target: Path, files: dict[str, bytes]) -> bool:
    """Publish the complete directory or verify the original bytes on a retry."""
    if target.parent.is_symlink():
        raise FileExistsError("unsafe source directory")
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists() and not target.is_symlink():
        with TemporaryDirectory(dir=target.parent) as temp:
            staging = Path(temp)
            for name, content in files.items():
                (staging / name).write_bytes(content)
            try:
                staging.rename(target)
                return False
            except OSError as exc:
                if exc.errno not in {errno.EEXIST, errno.ENOTEMPTY}:
                    raise
                # A concurrent writer won. Verify its complete bundle below.
    _verify_files(target, files)
    return True


def _verify_files(target: Path, files: dict[str, bytes]) -> None:
    if target.parent.is_symlink() or target.is_symlink() or not target.is_dir():
        raise FileExistsError("unsafe draft destination")
    for name, content in files.items():
        path = target / name
        if path.is_symlink() or not path.is_file() or path.read_bytes() != content:
            raise FileExistsError(f"existing draft differs at {name}")


def _bundle(
    dossier: Mapping[str, Any],
    *,
    expected_sha256: str,
    expected_source_id: str,
    expected_policy: str,
) -> dict[str, bytes]:
    raw = _canonical(dict(dossier))
    digest = hashlib.sha256(raw).hexdigest()
    if digest != expected_sha256:
        raise ValueError("dossier digest mismatch")
    # Read all fields from the same bytes that were checked and will be saved.
    d = json.loads(raw)
    try:
        _validate(d, expected_source_id, expected_policy)
        files = _payload(d, raw, digest)
    except (TypeError, KeyError, OverflowError) as exc:
        raise ValueError("malformed dossier") from exc
    manifest = {
        "schema_version": 1,
        "status": "DRAFT_UNSUBMITTED",
        "source_id": expected_source_id,
        "author": d["author"],
        "policy_sha256": expected_policy,
        "dossier_sha256": digest,
        "files": {name: hashlib.sha256(content).hexdigest() for name, content in files.items()},
    }
    files["manifest.json"] = _canonical(manifest)
    return files


def verify_written_dossier(
    dossier: Mapping[str, Any], output: Mapping[str, Any], *, expected_source_id: str, expected_policy: str
) -> None:
    """Replay qualification and compare the written files without recreating missing drafts."""
    digest = dossier_sha256(dossier)
    target = Path(output["path"])
    if output["dossier_sha256"] != digest or target.name != digest or target.parent.name != expected_source_id:
        raise ValueError("draft output does not match source and dossier")
    files = _bundle(
        dossier, expected_sha256=digest, expected_source_id=expected_source_id, expected_policy=expected_policy
    )
    if hashlib.sha256(files["manifest.json"]).hexdigest() != output["manifest_sha256"]:
        raise ValueError("draft manifest does not match stored output")
    _verify_files(target, files)


def render_dossier(
    dossier: Mapping[str, Any],
    output_dir: Path,
    *,
    expected_sha256: str,
    expected_source_id: str,
    expected_policy: str,
) -> dict[str, Any]:
    """Render one immutable outbox snapshot. Never overwrite edits or submit."""
    files = _bundle(
        dossier, expected_sha256=expected_sha256, expected_source_id=expected_source_id, expected_policy=expected_policy
    )
    digest = expected_sha256
    target = Path(output_dir) / expected_source_id / digest
    reused = _publish(target, files)
    return {
        "path": str(target.absolute()),
        "dossier_sha256": digest,
        "manifest_sha256": hashlib.sha256(files["manifest.json"]).hexdigest(),
        "reused": reused,
    }
