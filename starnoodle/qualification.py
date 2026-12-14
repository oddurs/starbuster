"""Evidence required for a limited local research draft. No publication or confirmation decision."""

from __future__ import annotations

import hashlib
import json
import math
import re
from typing import Any, TypeGuard

Row = dict[str, Any]
POLICY_VERSION = "research-draft-v1"
_VERIFY = (
    "scan_law_alias",
    "scan_angle_psf",
    "oos_cv",
    "residual_diagnostics",
    "dark_companion_exclusion",
    "neighbor_and_nss",
    "loto_and_posterior",
    "multiwavelength_sed_var",
    "rv_astro_consistency",
    "cmd_and_degeneracy",
)
_PROVENANCE = ("input_files", "astrometry_mask", "rv_mask", "verification_snapshot", "posterior_snapshot")
_METHODS = ("marginalized_student_t_is", "marginalized_goodman_weare_mcmc")
_JOINT_METHODS = (
    "marginalized_joint_student_t_is",
    "marginalized_joint_demc",
    "goodman_weare_mcmc",
)
_IS_METHODS = ("marginalized_student_t_is", "marginalized_joint_student_t_is")
_CV = {"n_folds": 3, "min_period": 10.0, "max_period": 10000.0, "top_k": 6, "max_nfev": 200}
_POLICY = {
    "version": POLICY_VERSION,
    "screen": "positive signed-64-bit source ID, passing fit, positive period and photocentre axis, eccentricity in [0,1)",
    "verify": _VERIFY,
    "nss": "complete selected tables, explicit SB1 solution required for SB1_UPGRADED",
    "rule": "all required checks PASS with complete coverage",
    "provenance": _PROVENANCE,
    "exception": "rv_mask is NOT_APPLICABLE only outside joint fits",
    "posterior": {
        "astro_and_triple": _METHODS,
        "joint": _JOINT_METHODS,
        "min_ess": 50,
        "quantiles": "ordered physical period, eccentricity, semi-major axis and parallax",
        "acceptance": "one for importance sampling, strictly between zero and one for MCMC",
        "mask": "exact retained fit observations",
    },
    "validation": {
        **_CV,
        "inputs": "match all ordered astrometric CCD rows by count and SHA-256",
        "rule": "converged fits, disjoint holdouts, consistent scores, positive log gain per block and lower pooled RMS",
    },
    "claims": "local candidate orbit analysis only",
}
POLICY_SHA256 = hashlib.sha256(json.dumps(_POLICY, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _record(value: Any) -> Row:
    return value if isinstance(value, dict) else {}


def _finite(value: Any) -> TypeGuard[float]:
    return type(value) in (float, int) and math.isfinite(value)


def _digest(value: Any) -> bool:
    return isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value) is not None


def _posterior_ok(row: Row) -> bool:
    post = _record(row.get("posterior"))
    assumptions = _record(post.get("assumptions"))
    method, ess, n, accept = (post.get(k) for k in ("method", "ess", "n_draws", "acceptance_rate"))
    joint = row.get("mode") == "joint"
    methods = _JOINT_METHODS if joint else _METHODS
    if method not in methods or not (_finite(ess) and type(n) is int and 50 <= ess <= n):
        return False
    # Importance sampling reports 1 by convention. MCMC must have moved and rejected proposals.
    if not _finite(accept) or not (accept == 1 if method in _IS_METHODS else 0 < accept < 1):
        return False
    if type(row.get("n_transits")) is not int or row["n_transits"] <= 0:
        return False
    if assumptions.get("mask") != "exact retained fit observations" or assumptions.get("n_transits") != row.get(
        "n_transits"
    ):
        return False
    for channel in ("astrometry", "rv") if joint else ("astrometry",):
        fingerprint = _record(row.get(channel + "_mask")).get("retained_sha256")
        if not _digest(fingerprint) or fingerprint != assumptions.get(channel + "_sha256"):
            return False
    quantiles = _record(post.get("quantiles"))
    for field in ("period", "eccentricity", "semi_major_axis", "parallax"):
        q = _record(quantiles.get(field))
        low, mid, high = (q.get(key) for key in ("p16", "p50", "p84"))
        if not (_finite(low) and _finite(mid) and _finite(high) and low <= mid <= high):
            return False
        if not (low >= 0 and high < 1 if field == "eccentricity" else low > 0):
            return False
    return True


def _cv_ok(row: Row, validation: Row) -> bool:
    config = _record(validation.get("config"))
    if any(config.get(k) != v for k, v in _CV.items()) or config.get("acceleration") is not (
        row.get("mode") == "triple"
    ):
        return False
    mask = _record(row.get("astrometry_mask"))
    n = validation.get("n_transits")
    folds = validation.get("folds")
    if (
        type(n) is not int
        or n <= 0
        or type(validation.get("n_ccd")) is not int
        or validation["n_ccd"] < n
        or validation["n_ccd"] != mask.get("n_input")
        or not _digest(validation.get("input_sha256"))
        or validation["input_sha256"] != mask.get("input_sha256")
        or validation.get("n_completed") != 3
        or not isinstance(folds, list)
        or len(folds) != 3
    ):
        return False
    seen: set[str] = set()
    gains = []
    totals = {"orbit_neg2loglik": 0.0, "null_neg2loglik": 0.0}
    rms = {"orbit_rms_mas": 0.0, "null_rms_mas": 0.0}
    for i, entry in enumerate(folds):
        f = _record(entry)
        ids = f.get("test_transit_ids")
        if (
            f.get("status") != "scored"
            or f.get("fold_index") != i
            or not isinstance(ids, list)
            or not ids
            or not all(isinstance(t, str) and t for t in ids)
            or len(set(ids)) != len(ids)
            or seen.intersection(ids)
            or f.get("n_test") != len(ids)
            or f.get("n_train") != n - len(ids)
            or not all(_digest(f.get(k)) for k in ("train_sha256", "test_sha256"))
        ):
            return False
        seen.update(ids)
        scores = _record(f.get("scores"))
        gain = scores.get("delta_log_score")
        if not _finite(gain) or gain <= 0:
            return False
        for model in ("null", "orbit"):
            fit = _record(f.get(model))
            attempted, converged = fit.get("starts_attempted"), fit.get("starts_converged")
            if type(attempted) is not int or type(converged) is not int or not 1 <= converged <= attempted:
                return False
            metric = model + "_neg2loglik"
            if not _finite(scores.get(metric)):
                return False
            totals[metric] += scores[metric]
        if not math.isclose(gain, (scores["null_neg2loglik"] - scores["orbit_neg2loglik"]) / 2):
            return False
        gains.append(gain)
        for key in rms:
            v = scores.get(key)
            if not _finite(v) or v < 0:
                return False
            rms[key] += len(ids) * v * v
    pooled = _record(validation.get("pooled"))
    expected = {k: math.sqrt(v / n) for k, v in rms.items()}
    expected.update(totals)
    expected.update(delta_log_score=sum(gains), worst_block_delta_log_score=min(gains))
    return (
        len(seen) == n
        and rms["orbit_rms_mas"] < rms["null_rms_mas"]
        and all(_finite(pooled.get(k)) and math.isclose(pooled[k], v) for k, v in expected.items())
    )


def qualify_candidate(row: Row, *, provenance: Row, validation: Row) -> Row:
    """Check one supplied evidence snapshot without I/O, reranking or changing the primary verdict."""
    checks: list[Row] = []
    reasons: list[str] = []
    sid = str(row.get("source_id") or "")
    mode = row.get("mode")
    joint = mode == "joint"
    report = _record(row.get("verification"))
    provenance, validation = _record(provenance), _record(validation)

    def record(name: str, ok: bool, detail: str, status: Any = None) -> None:
        if not ok:
            reasons.append(name)
        observed = status if status in ("PASS", "FAIL", "WARN", "UNAVAILABLE", "ERROR", "NOT_APPLICABLE") else None
        checks.append(
            {"name": name, "status": observed or ("PASS" if ok else "FAIL"), "detail": detail, "satisfied": ok}
        )

    record(
        "primary",
        sid.isascii()
        and sid.isdecimal()
        and len(sid) <= 19
        and not sid.startswith("0")
        and int(sid) < 2**63
        and row.get("passed") is True
        and mode in ("astro", "joint", "triple")
        and _finite(row.get("period"))
        and row["period"] > 0
        and _finite(row.get("eccentricity"))
        and 0 <= row["eccentricity"] < 1
        and _finite(row.get("semi_major_axis"))
        and row["semi_major_axis"] > 0,
        "Require a passing astrometric orbit fit and a source ID.",
    )
    for group, evidence, names in (("verification", report, _VERIFY), ("provenance", provenance, _PROVENANCE)):
        entries = evidence.get("checks")
        items = [_record(c) for c in entries] if isinstance(entries, list) else []
        record(group + ".inventory", len(items) == len(names), "Require exactly one record per named check.")
        for name in names:
            matches = [c for c in items if c.get("name") == name]
            c = matches[0] if len(matches) == 1 else {}
            status = c.get("status", "UNAVAILABLE")
            expected = "NOT_APPLICABLE" if name == "rv_mask" and not joint else "PASS"
            covered = _record(c.get("metrics")).get("coverage_status", "COMPLETE") == "COMPLETE"
            ok = status == expected and covered
            record(
                group + "." + name, ok, str(c.get("detail") or f"Expected {expected} and complete coverage."), status
            )
    nss = _record(report.get("nss_status"))
    pub = nss.get("publication_status")
    types = nss.get("nss_solution_types")
    record(
        "verification.summary",
        report.get("overall_status") == "PASS"
        and report.get("coverage_status") == "COMPLETE"
        and report.get("n_pass") == report.get("n_tested") == 10
        and all(report.get(k) == 0 for k in ("n_warn", "n_fail", "n_error", "n_unavailable", "n_not_applicable")),
        "Require ten tested passes and complete coverage.",
    )
    record(
        "nss",
        nss.get("coverage_status") == "COMPLETE"
        and nss.get("failed_tables") == []
        and (pub != "SB1_UPGRADED" or (isinstance(types, list) and "SB1" in types))
        and pub in ("SB1_UPGRADED", "ACCEL_UPGRADED", "UNMODELED", "PUBLISHED_ASTRO", "VIM_FLAGGED"),
        f"Selected Gaia tables report {pub or 'unknown'} with solution types {types}.",
    )
    record(
        "provenance.current",
        provenance.get("status") == "PASS"
        and provenance.get("verification_current") is True
        and provenance.get("posterior_current") is True
        and provenance.get("astrometry_mask_valid") is True
        and provenance.get("rv_mask_valid") is (True if joint else None)
        and _digest(provenance.get("evidence_signature"))
        and _digest(provenance.get("raw_astro_sha256"))
        and (not joint or _digest(provenance.get("raw_rv_sha256"))),
        "Require current verification and matching observation hashes and masks.",
    )
    record(
        "posterior",
        _posterior_ok(row),
        "Require local sampler diagnostics, physical quantiles and exact retained observations.",
    )
    cv_status = validation.get("status", "UNAVAILABLE")
    record(
        "blocked_cv",
        cv_status == "PASS" and _cv_ok(row, validation),
        str(validation.get("reason") or "Require three improved time blocks and lower pooled RMS."),
        cv_status if cv_status != "PASS" else None,
    )
    claim = (
        "Local orbit analysis of a known Gaia SB1." if pub == "SB1_UPGRADED" else "Local analysis of a candidate orbit."
    )
    return {
        "status": "BLOCKED" if reasons else "READY",
        "policy_version": POLICY_VERSION,
        "policy_sha256": POLICY_SHA256,
        "source_id": sid,
        "checks": checks,
        "reasons": reasons,
        "allowed_claims": [] if reasons else [claim, "Held-out predictions conditional on target and model selection."],
        "prohibited_claims": [
            "New discovery",
            "Independent confirmation",
            "Confirmed companion identity",
            "Survey completeness or purity",
        ],
        "submission_blockers": [
            "Human scientific review and approval required.",
            "Verify author contact, affiliation and disclosures.",
            "Novelty and independent confirmation have not been established.",
        ],
    }
