"""Academic publication export bundle: AASTeX 7.0.2, BibTeX, Astropy ECSV, IVOA VOTable 1.4, and provenance."""

from __future__ import annotations

import hashlib
import io
import json
from pathlib import Path
from typing import Any

import numpy as np
from astropy import units as u
from astropy.io.votable import from_table, writeto
from astropy.table import Column, Table

from starnoodle.benchmark import SYSTEMATICS_SUMMARY
from starnoodle.catalog import DiscoveryCatalog
from starnoodle.integrity import atomic_write, atomic_write_bytes, sanitize_json
from starnoodle.pipeline import current_draft_dossier
from starnoodle.sources.provenance import build_provenance_record, format_bibtex, utc_now_iso
from starnoodle.writer import DEFAULT_AFFILIATION, DEFAULT_AUTHOR, dossier_sha256, tex_text

SIGMA_PLX_SYS_MAS = float(SYSTEMATICS_SUMMARY["parallax_sys_sigma_mas"])


def _atomic_write_text(path: Path, text: str) -> None:
    """Write text atomically via starnoodle.integrity.atomic_write."""
    atomic_write(path, text)


def _fmt_asym_tex(
    row: dict[str, Any],
    key: str,
    err_key: str,
    *,
    decimals: int = 2,
    post_key: str | None = None,
) -> str:
    """Format a parameter as LaTeX asymmetric credible interval or symmetric +/- error."""
    post = row.get("posterior")
    q_key = post_key or key
    if isinstance(post, dict):
        q = (post.get("quantiles") or {}).get(q_key)
        if isinstance(q, dict) and all(q.get(k) is not None for k in ("p16", "p50", "p84")):
            p50 = float(q["p50"])
            hi = float(q["p84"]) - p50
            lo = p50 - float(q["p16"])
            if np.isfinite(p50) and np.isfinite(hi) and np.isfinite(lo) and min(hi, lo) >= 0:
                return f"${p50:.{decimals}f}^{{+{hi:.{decimals}f}}}_{{-{lo:.{decimals}f}}}$"

    val = row.get(key)
    err = row.get(err_key)
    if val is None or not np.isfinite(float(val)):
        return "\\nodata"
    if err is None or not np.isfinite(float(err)):
        return f"${float(val):.{decimals}f}$"
    return f"${float(val):.{decimals}f} \\pm {float(err):.{decimals}f}$"


def render_aastex_table(discoveries: list[dict[str, Any]]) -> str:
    """Render an AASTeX 7.0.2 deluxetable* of screened Gaia DR4 orbit candidates."""
    lines = [
        "% AASTeX 7.0.2 table of screened Gaia DR4 orbit candidates",
        "\\begin{deluxetable*}{lllrrrrrrrrll}",
        "\\tabletypesize{\\scriptsize}",
        "\\tablecaption{Screened Gaia DR4 Orbit Candidates\\label{tab:discoveries}}",
        "\\tablehead{",
        "  \\colhead{Desig.} & \\colhead{Gaia DR4 Source ID} & \\colhead{Class} & \\colhead{$P$} & \\colhead{$e$} & "
        "\\colhead{$a_0$} & \\colhead{$i$} & \\colhead{$K_1$} & \\colhead{$f_M$} & "
        "\\colhead{$M_2$} & \\colhead{$\\Delta\\mathrm{BIC}_j$} & \\colhead{Tier} & \\colhead{SIMBAD ID} \\\\",
        "  \\colhead{} & \\colhead{} & \\colhead{} & \\colhead{(d)} & \\colhead{} & "
        "\\colhead{(mas)} & \\colhead{(deg)} & \\colhead{(km\\,s$^{-1}$)} & \\colhead{($M_\\odot$)} & "
        "\\colhead{($M_\\odot$)} & \\colhead{} & \\colhead{} & \\colhead{}",
        "}",
        "\\startdata",
    ]
    for r in discoveries:
        des = str(r.get("designation") or "").strip()
        cname = str(r.get("custom_name") or "").strip()
        if des and cname:
            des_tex = f"{tex_text(des)} ({tex_text(cname)})"
        elif des:
            des_tex = tex_text(des)
        elif cname:
            des_tex = tex_text(cname)
        else:
            des_tex = "\\nodata"
        sid = tex_text(str(r["source_id"]))
        cls = tex_text(str(r.get("classification") or r.get("mode") or "-"))
        p_s = _fmt_asym_tex(r, "period", "period_error", decimals=2)
        e_s = _fmt_asym_tex(r, "eccentricity", "eccentricity_error", decimals=3)
        a0_s = _fmt_asym_tex(r, "semi_major_axis", "semi_major_axis_error", decimals=3)
        i_s = _fmt_asym_tex(r, "inclination", "inclination_error", decimals=1)
        k1 = r.get("semi_amplitude_kms")
        k1_s = f"${float(k1):.1f}$" if k1 is not None and np.isfinite(float(k1)) else "\\nodata"
        fm = r.get("mass_function")
        fm_s = f"${float(fm):.4f}$" if fm is not None and np.isfinite(float(fm)) else "\\nodata"
        m2_s = _fmt_asym_tex(r, "m2", "m2_error", decimals=3, post_key="m2")
        dj = r.get("dbic_vs_jerk")
        dj_s = f"${float(dj):.1f}$" if dj is not None and np.isfinite(float(dj)) else "\\nodata"
        tier = tex_text(str(r.get("tier") or "-"))
        s_id = r.get("simbad_id")
        lit = tex_text(str(s_id)) if s_id else "\\nodata"
        lines.append(
            f"{des_tex} & {sid} & {cls} & {p_s} & {e_s} & {a0_s} & {i_s} & {k1_s} & {fm_s} & {m2_s} & {dj_s} & {tier} & {lit} \\\\"
        )

    lines.extend(
        [
            "\\enddata",
            "\\tablecomments{Screening candidates only. Tiers and classes describe model outputs. "
            "A missing SIMBAD identifier does not establish novelty. "
            "Asymmetric intervals use conditional posterior percentiles (16, 50, 84). "
            "Symmetric errors come from the primary fit. Companion masses depend on the assumed stellar mass "
            "and light distribution. A fitted acceleration does not establish a hierarchical system.}",
            "\\end{deluxetable*}",
            "",
        ]
    )
    return "\n".join(lines)


def build_astropy_table(discoveries: list[dict[str, Any]]) -> Table:
    """Build an Astropy Table with explicit physical units and IVOA UCDs for ECSV and VOTable export."""

    def _col_float(key: str, *, unit=None, ucd: str | None = None, name: str | None = None) -> Column:
        vals = [float(r[key]) if r.get(key) is not None and np.isfinite(float(r[key])) else np.nan for r in discoveries]
        col = Column(np.array(vals, dtype=float), name=name or key, unit=unit)
        if ucd:
            col.meta["ucd"] = ucd
        return col

    def _col_str(vals: list[str], *, name: str, ucd: str | None = None) -> Column:
        col = Column(np.array(vals, dtype=str), name=name)
        if ucd:
            col.meta["ucd"] = ucd
        return col

    def _post_delta(key: str, field: str) -> list[float]:
        out: list[float] = []
        for r in discoveries:
            post = r.get("posterior")
            q = (post.get("quantiles") or {}).get(key) if isinstance(post, dict) else None
            if isinstance(q, dict) and q.get(field) is not None and np.isfinite(float(q[field])):
                out.append(float(q[field]))
            else:
                out.append(np.nan)
        return out

    fm_sys = []
    for r in discoveries:
        plx = r.get("parallax")
        fm = r.get("mass_function")
        if plx is not None and fm is not None and float(plx) > 0.0 and np.isfinite(float(fm)):
            fm_sys.append(3.0 * (SIGMA_PLX_SYS_MAS / float(plx)) * float(fm))
        else:
            fm_sys.append(np.nan)

    def _check_metric(row: dict[str, Any], check_name: str, metric_key: str) -> float:
        ver = row.get("verification")
        if not isinstance(ver, dict):
            return np.nan
        for chk in ver.get("checks") or []:
            if isinstance(chk, dict) and chk.get("name") == check_name:
                val = (chk.get("metrics") or {}).get(metric_key)
                if val is not None and np.isfinite(float(val)):
                    return float(val)
        return np.nan

    def _dark_sigma(row: dict[str, Any], key: str) -> float:
        de = (row.get("verification") or {}).get("dark_exclusion") or {}
        val = de.get(key) if isinstance(de, dict) else None
        if val is None or isinstance(val, bool):
            return np.nan
        f = float(val)
        return f if np.isfinite(f) else np.nan

    def _flag(key: str, name: str) -> Column:
        values = []
        for row in discoveries:
            mw = (row.get("verification") or {}).get("multiwavelength") or {}
            value = (mw.get("flags") or {}).get(key)
            values.append(float(value) if isinstance(value, bool) and not mw.get("error_type") else np.nan)
        return Column(np.array(values, dtype=float), name=name, meta={"ucd": "meta.code"})

    table = Table(
        [
            _col_str([str(r["source_id"]) for r in discoveries], name="source_id", ucd="meta.id;meta.main"),
            _col_str([str(r.get("designation") or "") for r in discoveries], name="designation", ucd="meta.id"),
            _col_str([str(r.get("custom_name") or "") for r in discoveries], name="custom_name", ucd="meta.id.assoc"),
            _col_str([str(r.get("niche") or "") for r in discoveries], name="niche", ucd="meta.code"),
            _col_str([str(r.get("tier") or "") for r in discoveries], name="tier", ucd="meta.code.qual"),
            _col_str([str(r.get("classification") or "") for r in discoveries], name="classification", ucd="src.class"),
            _col_str([str(r.get("mode") or "") for r in discoveries], name="mode", ucd="meta.code"),
            _col_str([str(r.get("dossier_sha256") or "") for r in discoveries], name="dossier_sha256", ucd="meta.id"),
            _col_str(
                [str((r.get("posterior") or {}).get("method") or "") for r in discoveries],
                name="posterior_method",
                ucd="meta.code",
            ),
            Column(
                np.array(_post_delta("period", "p50"), dtype=float),
                name="period_median",
                unit=u.day,
                meta={"ucd": "stat.median;time.period"},
            ),
            _col_float("period", unit=u.day, ucd="time.period"),
            _col_float("period_error", unit=u.day, ucd="stat.error;time.period"),
            Column(
                np.array(_post_delta("period", "plus"), dtype=float),
                name="period_err_plus",
                unit=u.day,
                meta={"ucd": "stat.error;time.period;stat.max"},
            ),
            Column(
                np.array(_post_delta("period", "minus"), dtype=float),
                name="period_err_minus",
                unit=u.day,
                meta={"ucd": "stat.error;time.period;stat.min"},
            ),
            _col_float("eccentricity", ucd="src.orbital.eccentricity"),
            _col_float("eccentricity_error", ucd="stat.error;src.orbital.eccentricity"),
            _col_float("t_periastron", unit=u.day, ucd="time.epoch"),
            _col_float("semi_major_axis", unit=u.mas, ucd="phys.angSize.smajAxis"),
            _col_float("semi_major_axis_error", unit=u.mas, ucd="stat.error;phys.angSize.smajAxis"),
            _col_float("inclination", unit=u.deg, ucd="src.orbital.inclination"),
            _col_float("inclination_error", unit=u.deg, ucd="stat.error;src.orbital.inclination"),
            _col_float("arg_periastron", unit=u.deg, ucd="src.orbital.periastron"),
            _col_float("pos_ascending_node", unit=u.deg, ucd="src.orbital.node"),
            _col_float("parallax", unit=u.mas, ucd="pos.parallax"),
            _col_float("parallax_error", unit=u.mas, ucd="stat.error;pos.parallax"),
            _col_float("semi_amplitude_kms", unit=u.km / u.s, ucd="phys.veloc;src.orbital"),
            _col_float("gamma_kms", unit=u.km / u.s, ucd="spect.dopplerVeloc"),
            _col_float("mass_function", unit=u.Msun, ucd="phys.mass"),
            _col_float("mass_function_error", unit=u.Msun, ucd="stat.error;phys.mass"),
            Column(
                np.array(fm_sys, dtype=float),
                name="mass_function_parallax_sensitivity",
                unit=u.Msun,
                meta={"ucd": "phys.mass"},
            ),
            _col_float("m1", unit=u.Msun, ucd="phys.mass"),
            _col_float("m2", unit=u.Msun, ucd="phys.mass"),
            _col_float("m2_dyn_msun", unit=u.Msun, ucd="phys.mass"),
            _col_float("dilution_ratio", ucd="phot.flux;arith.ratio"),
            _col_float("tuwe_single", ucd="stat.fit.goodness"),
            _col_float("tuwe_orbit", ucd="stat.fit.goodness"),
            _col_float("dbic_vs_jerk", ucd="stat.likelihood"),
            _col_float("loto_max_sigma", ucd="stat.stdev"),
            _col_float("residual_2nd_dbic", ucd="stat.likelihood"),
            _col_str(
                [str((r.get("verification") or {}).get("coverage_status") or "UNKNOWN") for r in discoveries],
                name="verify_coverage",
                ucd="meta.code.qual",
            ),
            _col_str([str(r.get("simbad_id") or "") for r in discoveries], name="simbad_id", ucd="meta.id.cross"),
            _col_str(
                [str((r.get("verification") or {}).get("overall_status") or "") for r in discoveries],
                name="verify_status",
                ucd="meta.code.qual",
            ),
            Column(
                np.array([int((r.get("verification") or {}).get("n_pass") or 0) for r in discoveries], dtype=int),
                name="verify_pass",
                meta={"ucd": "meta.number"},
            ),
            Column(
                np.array([int((r.get("verification") or {}).get("n_warn") or 0) for r in discoveries], dtype=int),
                name="verify_warn",
                meta={"ucd": "meta.number"},
            ),
            Column(
                np.array([int((r.get("verification") or {}).get("n_fail") or 0) for r in discoveries], dtype=int),
                name="verify_fail",
                meta={"ucd": "meta.number"},
            ),
            _col_str(
                [
                    str(((r.get("verification") or {}).get("nss_status") or {}).get("publication_status") or "")
                    for r in discoveries
                ],
                name="publication_status",
                ucd="meta.code.status",
            ),
            _col_str(
                [
                    str(((r.get("verification") or {}).get("neighbor_blend") or {}).get("blend_risk") or "")
                    for r in discoveries
                ],
                name="blend_risk",
                ucd="meta.code.qual",
            ),
            Column(
                np.array([_dark_sigma(r, "dark_sigma_single") for r in discoveries], dtype=float),
                name="dark_sigma_single",
                meta={"ucd": "stat.snr"},
            ),
            Column(
                np.array([_dark_sigma(r, "dark_sigma_binary") for r in discoveries], dtype=float),
                name="dark_sigma_binary",
                meta={"ucd": "stat.snr"},
            ),
            _col_str(
                [
                    str(((r.get("verification") or {}).get("multiwavelength") or {}).get("sed_interpretation") or "")
                    for r in discoveries
                ],
                name="sed_interpretation",
                ucd="src.class",
            ),
            _flag("xray_detected", "xray_detected"),
            _flag("is_eclipsing_binary", "is_eb"),
            Column(
                np.array([_check_metric(r, "scan_angle_psf", "rayleigh_r2psi") for r in discoveries], dtype=float),
                name="rayleigh_r2psi",
                meta={"ucd": "stat.fit.goodness"},
            ),
            Column(
                np.array([_check_metric(r, "cmd_and_degeneracy", "cmd_delta_mg") for r in discoveries], dtype=float),
                name="cmd_delta_mg",
                unit=u.mag,
                meta={"ucd": "phot.mag;arith.diff"},
            ),
            Column(
                np.array([_check_metric(r, "cmd_and_degeneracy", "corr_plx_a0") for r in discoveries], dtype=float),
                name="corr_plx_a0",
                meta={"ucd": "stat.correlation"},
            ),
            Column(
                np.array([_check_metric(r, "cmd_and_degeneracy", "plx_err_ratio") for r in discoveries], dtype=float),
                name="plx_err_ratio",
                meta={"ucd": "stat.error;arith.ratio"},
            ),
        ]
    )
    table.meta["description"] = "Screened Gaia DR4 astrometric and joint astrometry+RV orbit candidates."
    table.meta["generated_at_utc"] = utc_now_iso()
    table.meta["parallax_reference_scale_mas"] = SIGMA_PLX_SYS_MAS
    return table


def _calibration_notes(calibration: dict[str, Any]) -> list[str]:
    """Share the same denominators and scope in the methods and manuscript."""
    notes = []
    far = calibration.get("far") or {}
    if far.get("n_null"):
        text = (
            f"Astrometric orbit vetting with acceleration fallback flagged {far['n_false_positives']} "
            f"of {far['n_null']} synthetic null trials on repeated cadences. "
        )
        if far.get("n_failed") is None or far.get("n_completed") is None:
            text += "Fit completion counts are unavailable. No failure-adjusted bound is reported."
        else:
            text += f"{far['n_completed']} completed and {far['n_failed']} failed."
            if far.get("far_upper_95cl") is not None:
                text += (
                    f" Counting failed fits as possible alerts gives a one-sided 95% binomial upper bound "
                    f"of {100 * far['far_upper_95cl']:.2f}%."
                )
        notes.append(text + " These trials exclude residual, eclipse and joint radial-velocity searches.")
    comp = calibration.get("completeness") or {}
    if comp.get("n_injections"):
        text = f"Orbit vetting alone recovered {comp['n_recovered']}/{comp['n_injections']} injections."
        if comp.get("n_failed") is not None:
            text += f" Failed fits counted as misses ({comp['n_failed']} failures)."
        notes.append(text)
    adv = calibration.get("adversarial") or {}
    if adv.get("n_adversarial"):
        notes.append(f"Verification rejected {adv['n_rejected']}/{adv['n_adversarial']} synthetic adversarial cases.")
    if adv.get("n_real_benchmarks"):
        without_failures = adv.get("n_real_benchmarks_without_failures", adv.get("n_real_benchmarks_passed"))
        if without_failures is not None:
            notes.append(
                f"{without_failures}/{adv['n_real_benchmarks']} reference benchmarks had no recorded failure. This can include incomplete checks."
            )
        if "n_real_benchmarks_without_failures" in adv and "n_real_benchmarks_passed" in adv:
            notes.append(
                f"{adv['n_real_benchmarks_passed']}/{adv['n_real_benchmarks']} benchmarks passed verification."
            )
    benches = calibration.get("benchmarks") or []
    if benches:
        pulls = [float(b["max_pull_sigma"]) for b in benches if b.get("max_pull_sigma") is not None]
        text = f"Published parameter comparisons were available for {len(pulls)}/{len(benches)} fitted benchmarks."
        if pulls:
            text += f" The largest reported discrepancy was {max(pulls):.2f} standard deviations."
        notes.append(text)
    return notes


def render_methods_summary(
    discoveries: list[dict[str, Any]],
    calibration: dict[str, Any] | None = None,
) -> str:
    """Describe the screening archive without asserting per-row checks that may not have run."""
    lines = [
        "# Screening methods and limitations",
        "",
        f"The archive contains {len(discoveries)} Gaia DR4 primary screening passes. "
        "It includes sources that may fail verification or lack follow-up. "
        "The archive does not establish novelty, independent confirmation or publication readiness.",
        "",
        "## Orbit models",
        "",
        "The astrometric model fits a Keplerian photocentre orbit with position, proper motion and parallax. "
        "Joint fits also use radial velocities. The acceleration model allows additional sky-plane curvature. "
        "Curvature alone does not identify another companion.",
        "",
        "The period column gives the primary fit. Asymmetric errors refer to period_median. "
        "Posterior intervals are conditional on the model and retained observations. "
        "They can miss aliases. The posterior_method column identifies the sampler where available.",
        "",
        "## Systematics",
        "",
        f"The mass_function_parallax_sensitivity column gives the first-order change in mass function "
        f"for a reference shift of {SIGMA_PLX_SYS_MAS:.3f} mas, using three times the fractional parallax change. "
        "This sensitivity is neither a calibrated DR4 uncertainty nor a correction. "
        "Perspective acceleration is unmodeled. No source-specific upper bound is established here.",
        "",
        "## Calibration",
        "",
        "Synthetic results apply to the simulated cases and selection steps only. "
        "They do not estimate the purity of this catalog or the research draft selection.",
        *[f"- {note}" for note in _calibration_notes(calibration or {})],
    ]
    return "\n".join(lines)


def export_paper_bundle(
    catalog: DiscoveryCatalog,
    out_dir: str | Path,
    *,
    calibration_path: str | Path | None = None,
) -> dict[str, str]:
    """Export AASTeX, BibTeX, ECSV, VOTable 1.4, provenance JSON, and methods markdown."""
    dest = Path(out_dir)
    dest.mkdir(parents=True, exist_ok=True)
    discoveries = catalog.query_results(passed_only=True)

    calibration: dict[str, Any] | None = None
    if calibration_path is not None and Path(calibration_path).exists():
        calibration = json.loads(Path(calibration_path).read_text(encoding="utf-8"))

    tex_path = dest / "discoveries_table.tex"
    bib_path = dest / "references.bib"
    ecsv_path = dest / "discoveries.ecsv"
    vot_path = dest / "discoveries.vot"
    prov_path = dest / "provenance.json"
    methods_path = dest / "methods_summary.md"

    atomic_write(tex_path, render_aastex_table(discoveries))
    atomic_write(bib_path, format_bibtex())

    table = build_astropy_table(discoveries)
    ecsv_buf = io.StringIO()
    table.write(ecsv_buf, format="ascii.ecsv")
    atomic_write(ecsv_path, ecsv_buf.getvalue())

    vot = from_table(table)
    vot_buf = io.BytesIO()
    writeto(vot, vot_buf)
    atomic_write_bytes(vot_path, vot_buf.getvalue())

    atomic_write(methods_path, render_methods_summary(discoveries, calibration=calibration))

    v_counts = {"PASS": 0, "WARN": 0, "FAIL": 0, "ERROR": 0, "UNKNOWN": 0}
    for r in discoveries:
        ver_obj = r.get("verification")
        vst = ver_obj.get("overall_status") if isinstance(ver_obj, dict) else None
        if isinstance(vst, str) and vst in v_counts:
            v_counts[vst] += 1
        else:
            v_counts["UNKNOWN"] += 1

    prov = build_provenance_record(
        extra={
            "software": "starbuster",
            "catalog_db": Path(catalog.db_path).name,
            "scope": "Primary screening passes only. No submission or discovery claim.",
            "input_hashes": {
                str(r["source_id"]): {
                    "fit_signature": r.get("data_signature"),
                    "astrometry": (r.get("astrometry_mask") or {}).get("input_sha256"),
                    "rv": (r.get("rv_mask") or {}).get("input_sha256"),
                }
                for r in discoveries
            },
            "artifact_sha256": {
                f.name: hashlib.sha256(f.read_bytes()).hexdigest()
                for f in (tex_path, bib_path, ecsv_path, vot_path, methods_path)
            },
            "n_discoveries": len(discoveries),
            "verification_summary": v_counts,
            "systematics": SYSTEMATICS_SUMMARY,
            "artifacts": {
                "latex": tex_path.name,
                "bibtex": bib_path.name,
                "ecsv": ecsv_path.name,
                "votable": vot_path.name,
                "methods": methods_path.name,
                "calibration": Path(calibration_path).name if calibration is not None and calibration_path else None,
            },
        }
    )
    atomic_write(prov_path, json.dumps(sanitize_json(prov), indent=2, allow_nan=False))

    return {
        "latex": str(tex_path),
        "bibtex": str(bib_path),
        "ecsv": str(ecsv_path),
        "votable": str(vot_path),
        "provenance": str(prov_path),
        "methods": str(methods_path),
    }


def _compute_e_sb1_delta(row: dict[str, Any]) -> float | None:
    ver = row.get("verification") or {}
    de = ver.get("dark_exclusion") if isinstance(ver, dict) else None
    if isinstance(de, dict) and de.get("e_astro_sb1_delta") is not None:
        return float(de["e_astro_sb1_delta"])
    e_astro = row.get("eccentricity")
    meta = row.get("metadata") or {}
    sb1_meta = row.get("sb1_metadata") or {}
    e_sb1 = meta.get("sb1_eccentricity") if isinstance(meta, dict) else None
    if e_sb1 is None and isinstance(sb1_meta, dict):
        e_sb1 = sb1_meta.get("eccentricity")
    if e_astro is not None and e_sb1 is not None and np.isfinite(float(e_astro)) and np.isfinite(float(e_sb1)):
        return abs(float(e_astro) - float(e_sb1))
    return None


def filter_publishable_discoveries(
    discoveries: list[dict[str, Any]],
    *,
    catalog: DiscoveryCatalog | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Require a current written research draft and the extra catalog cuts. No submission is authorized."""
    publishable: list[dict[str, Any]] = []
    excluded: list[dict[str, Any]] = []

    for r in discoveries:
        reasons: list[str] = []
        ver = r["verification"] if isinstance(r.get("verification"), dict) else {}
        v_status = ver.get("overall_status")
        checks = [c for c in ver.get("checks") or [] if isinstance(c, dict)]
        failed_names = [str(c.get("name")) for c in checks if c.get("status") == "FAIL"]
        if not ver:
            reasons.append("missing_verification")
        elif v_status == "FAIL" or ver.get("n_fail") or failed_names:
            reasons.append("verification_fail:" + ",".join(failed_names) if failed_names else "verification_fail")
        elif v_status == "WARN":
            reasons.append("verification_warn")
        elif v_status != "PASS":
            reasons.append("unknown_verification_status")

        if ver.get("n_error") or any(c.get("status") == "ERROR" for c in checks):
            reasons.append("verification_error")
        if (
            ver.get("coverage_status") != "COMPLETE"
            or ver.get("n_unavailable")
            or any(
                c.get("status") == "UNAVAILABLE" or (c.get("metrics") or {}).get("coverage_status") == "INCOMPLETE"
                for c in checks
            )
        ):
            reasons.append("incomplete_verification_coverage")

        nss = ver["nss_status"] if isinstance(ver.get("nss_status"), dict) else {}
        pub_status = nss.get("publication_status")
        if nss.get("coverage_status") != "COMPLETE" or nss.get("failed_tables"):
            reasons.append("incomplete_nss_coverage")
        if pub_status == "PUBLISHED_ASTRO":
            reasons.append("published_in_gaia_dr4_nss")
        elif pub_status not in {"UNMODELED", "ACCEL_UPGRADED", "SB1_UPGRADED", "VIM_FLAGGED"}:
            reasons.append("unknown_nss_publication_status")

        de_val = _compute_e_sb1_delta(r)
        if de_val is not None and de_val > 0.35:
            reasons.append(f"eccentricity_discrepancy_pending_rv(|de|={de_val:.3f})")

        # Guard against 1-year parallax-orbit degeneracy on astrometry-only fits without RV constraints.
        n_rv = int(r.get("n_rv") or 0)
        per_v = r.get("period")
        inc_err = r.get("inclination_error")
        post_ess = (r.get("posterior") or {}).get("ess") if isinstance(r.get("posterior"), dict) else None
        if (
            n_rv == 0
            and not r.get("rv_confirmed")
            and per_v is not None
            and np.isfinite(float(per_v))
            and abs(float(per_v) - 365.25) / 365.25 < 0.02
            and (
                (inc_err is not None and np.isfinite(float(inc_err)) and float(inc_err) > 45.0)
                or (post_ess is not None and np.isfinite(float(post_ess)) and float(post_ess) < 100.0)
            )
        ):
            reasons.append("one_year_alias_degeneracy_pending_rv")

        if not isinstance(r.get("posterior"), dict) or not r.get("posterior"):
            reasons.append("missing_posterior")
        if not isinstance(r.get("stellar_params"), dict) or not r.get("stellar_params"):
            reasons.append("missing_stellar_params")

        dossier = current_draft_dossier(catalog, r) if catalog is not None and not reasons else None
        if not reasons and dossier is None:
            reasons.append("missing_or_stale_written_draft")
        if reasons:
            excluded.append(
                {
                    "source_id": str(r["source_id"]),
                    "designation": r.get("designation"),
                    "custom_name": r.get("custom_name"),
                    "simbad_id": r.get("simbad_id"),
                    "tier": r.get("tier"),
                    "classification": r.get("classification"),
                    "period": r.get("period"),
                    "eccentricity": r.get("eccentricity"),
                    "verification_status": v_status,
                    "publication_status": pub_status,
                    "e_astro_sb1_delta": round(de_val, 4) if de_val is not None else None,
                    "exclusion_reasons": reasons,
                }
            )
        else:
            assert dossier is not None
            publishable.append(
                {
                    **r,
                    "dossier_sha256": dossier_sha256(dossier),
                    "policy_sha256": dossier["qualification"]["policy_sha256"],
                    "draft_author": dossier["author"],
                }
            )

    return publishable, excluded


def render_rnaas_manuscript(
    publishable: list[dict[str, Any]],
    excluded: list[dict[str, Any]],
    *,
    author_name: str = DEFAULT_AUTHOR,
    affiliation: str = DEFAULT_AFFILIATION,
    calibration: dict[str, Any] | None = None,
    followup: dict[str, Any] | None = None,
) -> str:
    """Render a local review note. The historical filename does not imply journal clearance."""
    if any(
        not r.get("dossier_sha256") or r.get("draft_author") != {"name": author_name, "affiliation": affiliation}
        for r in publishable
    ):
        raise ValueError("a matching written dossier is required for every included candidate")
    matched = sum(str(row["source_id"]) in (followup or {}).get("targets", {}) for row in publishable)
    lines = [
        r"\documentclass{aastex702}",
        r"\begin{document}",
        r"\title{Unsubmitted research draft. Gaia DR4 candidate orbital solutions}",
        rf"\author{{{tex_text(author_name)}}}",
        rf"\affiliation{{{tex_text(affiliation)}}}",
        r"% Author contact is required before AASTeX 7 compilation.",
        r"\begin{abstract}",
        f"I retained {len(publishable)} candidate orbits for author review and excluded {len(excluded)} other "
        r"primary screening passes. These checks do not establish novelty, independent confirmation, "
        r"a hierarchical system or the nature of any companion.",
        r"\end{abstract}",
        "",
        r"I used \texttt{starbuster} to assess Gaia DR4 orbital solutions \citep{gaia_dr4}. "
        "The local selection requires a current written dossier, complete verification, "
        "matching observation and posterior records, and a chronological prediction test. "
        "Each held-out block must favor the orbit over acceleration alone in log score. "
        "The pooled root mean square residual must also decrease. The comparison uses fitted "
        "parameters and reuses the selected targets. It does not estimate survey purity.",
        "",
        "Additional exclusions address previously cataloged astrometric solutions, "
        "spectroscopic eccentricity discrepancies, possible annual aliases and missing stellar data. "
        "The source identifiers and dossier digests link the included rows to their evidence. "
        r"See \texttt{excluded\_systems.json} for the other decisions.",
        "",
        *(tex_text(note) for note in _calibration_notes(calibration or {})),
    ]
    if matched:
        lines.append(
            f"The supplied follow-up index lists {matched} retained sources. Its entries require individual review."
        )
    if publishable:
        lines.append(render_aastex_table(publishable[:10]))
        if len(publishable) > 10:
            lines.append("The table shows the first ten rows. The machine-readable catalog contains all retained rows.")
    else:
        lines.append("No source qualifies for this draft.")
    lines.extend(
        [
            "",
            "This draft uses European Space Agency Gaia products processed by DPAC. "
            "The author must verify data access and citations, supply contact and postal details, "
            "complete disclosures and approve the scientific claims. No submission or deposit has been made by this export.",
            r"\bibliographystyle{aasjournalv7.1}",
            r"\bibliography{references}",
            r"\end{document}",
            "",
        ]
    )
    return "\n".join(lines)


def build_zenodo_metadata(
    publishable: list[dict[str, Any]],
    excluded: list[dict[str, Any]],
    *,
    author_name: str = DEFAULT_AUTHOR,
    affiliation: str = DEFAULT_AFFILIATION,
    version: str = "0.1.0",
) -> dict[str, Any]:
    """Prepare local metadata for author review before any deposit."""
    return {
        "title": "Starbuster: Gaia DR4 Astrometric and Joint Orbit Candidates",
        "upload_type": "dataset",
        "version": version,
        "description": (
            f"Unsubmitted research draft with {len(publishable)} Gaia DR4 candidate orbital solutions. "
            f"The exclusion manifest lists {len(excluded)} other primary screening passes. "
            "These local analyses require independent follow-up and author review."
        ),
        "creators": [{"name": author_name, "affiliation": affiliation}],
        "license": "CC-BY-4.0",
        "keywords": ["Gaia DR4", "astrometry", "orbital elements", "VOTable"],
        "notes": "Proposed metadata only. Confirm licensing, credit and data citations before deposit.",
    }


def export_submission_bundle(
    catalog: DiscoveryCatalog,
    out_dir: str | Path = "results/submission",
    *,
    calibration_path: str | Path | None = None,
    followup_path: str | Path | None = None,
    author_name: str = DEFAULT_AUTHOR,
    affiliation: str = DEFAULT_AFFILIATION,
) -> dict[str, Any]:
    """Export an RNAAS and Zenodo draft bundle for author review."""
    dest = Path(out_dir)
    dest.mkdir(parents=True, exist_ok=True)

    discoveries = catalog.query_results(passed_only=True)
    publishable, excluded = filter_publishable_discoveries(discoveries, catalog=catalog)

    calibration: dict[str, Any] | None = None
    if calibration_path is not None and Path(calibration_path).exists():
        calibration = json.loads(Path(calibration_path).read_text(encoding="utf-8"))

    followup: dict[str, Any] | None = None
    if followup_path is not None and Path(followup_path).exists():
        followup = json.loads(Path(followup_path).read_text(encoding="utf-8"))

    manuscript_path = dest / "manuscript_rnaas.tex"
    bib_path = dest / "references.bib"
    ecsv_path = dest / "catalog_publishable.ecsv"
    vot_path = dest / "catalog_publishable.vot"
    excluded_path = dest / "excluded_systems.json"
    zenodo_path = dest / ".zenodo.json"
    checksums_path = dest / "SHA256SUMS.txt"

    atomic_write(
        manuscript_path,
        render_rnaas_manuscript(
            publishable,
            excluded,
            author_name=author_name,
            affiliation=affiliation,
            calibration=calibration,
            followup=followup,
        ),
    )
    atomic_write(bib_path, format_bibtex())

    table = build_astropy_table(publishable)
    table.meta["description"] = "Unsubmitted candidate research draft. Dossier hashes identify the reviewed evidence."
    ecsv_buf = io.StringIO()
    table.write(ecsv_buf, format="ascii.ecsv")
    atomic_write(ecsv_path, ecsv_buf.getvalue())

    vot = from_table(table)
    vot_buf = io.BytesIO()
    writeto(vot, vot_buf)
    atomic_write_bytes(vot_path, vot_buf.getvalue())

    excluded_payload = {
        "status": "DRAFT_UNSUBMITTED",
        "scope": "Current written dossiers passing additional catalog checks. No publication approval.",
        "included": [
            {
                "source_id": str(row["source_id"]),
                "dossier_sha256": row["dossier_sha256"],
                "policy_sha256": row["policy_sha256"],
            }
            for row in publishable
        ],
        "generated_at_utc": utc_now_iso(),
        "software": "starbuster",
        "n_total_vetted": len(discoveries),
        "n_publishable": len(publishable),
        "n_excluded": len(excluded),
        "excluded": excluded,
    }
    atomic_write(excluded_path, json.dumps(sanitize_json(excluded_payload), indent=2, allow_nan=False))

    zenodo_payload = build_zenodo_metadata(publishable, excluded, author_name=author_name, affiliation=affiliation)
    atomic_write(zenodo_path, json.dumps(sanitize_json(zenodo_payload), indent=2, allow_nan=False))

    # Compute SHA-256 checksums for every artifact in the submission bundle.
    artifact_files = sorted(
        [manuscript_path, bib_path, ecsv_path, vot_path, excluded_path, zenodo_path],
        key=lambda p: p.name,
    )
    sum_lines = []
    for af in artifact_files:
        digest = hashlib.sha256(af.read_bytes()).hexdigest()
        sum_lines.append(f"{digest}  {af.name}")
    atomic_write(checksums_path, "\n".join(sum_lines) + "\n")

    return {
        "out_dir": str(dest),
        "status": "DRAFT_UNSUBMITTED",
        "n_total_vetted": len(discoveries),
        "n_publishable": len(publishable),
        "n_excluded": len(excluded),
        "files": {
            "manuscript": str(manuscript_path),
            "bibtex": str(bib_path),
            "ecsv": str(ecsv_path),
            "votable": str(vot_path),
            "excluded": str(excluded_path),
            "zenodo": str(zenodo_path),
            "checksums": str(checksums_path),
        },
    }
