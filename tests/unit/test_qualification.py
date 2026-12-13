"""Draft readiness needs every link from the primary observations to the predictive test."""

import json
import unittest
from copy import deepcopy

from starnoodle.qualification import POLICY_SHA256, qualify_candidate


def qualification_inputs() -> tuple[dict, dict, dict]:
    names = (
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
    digest = "a" * 64
    report = {
        "overall_status": "PASS",
        "coverage_status": "COMPLETE",
        "n_pass": 10,
        "n_tested": 10,
        "n_fail": 0,
        "n_error": 0,
        "n_unavailable": 0,
        "n_warn": 0,
        "n_not_applicable": 0,
        "checks": [
            {
                "name": name,
                "status": "PASS",
                "detail": "Fixture measurement",
                "metrics": {"coverage_status": "COMPLETE"},
            }
            for name in names
        ],
        "nss_status": {
            "publication_status": "SB1_UPGRADED",
            "coverage_status": "COMPLETE",
            "failed_tables": [],
            "nss_solution_types": ["SB1"],
            "novelty_established": False,
        },
    }
    values = {"period": 120.0, "eccentricity": 0.1, "semi_major_axis": 0.5, "parallax": 2.0}
    row = {
        "source_id": "1234567890123456789",
        "mode": "astro",
        "passed": True,
        "tier": "VERIFIED",
        "n_transits": 30,
        "n_ccd_total": 90,
        "n_ccd_kept": 90,
        "data_signature": "f" * 64,
        **values,
        "period_error": 0.01,
        "loto_max_sigma": 0.5,
        "alias_dbic": 30.0,
        "metadata": {"sb1_period": 120.0, "sb1_eccentricity": 0.1},
        "astrometry_mask": {"input_sha256": digest, "retained_sha256": digest, "n_input": 90},
        "posterior": {
            "method": "marginalized_student_t_is",
            "n_draws": 4000,
            "ess": 1000.0,
            "acceptance_rate": 1.0,
            "assumptions": {
                "mask": "exact retained fit observations",
                "n_transits": 30,
                "astrometry_sha256": digest,
                "rv_sha256": None,
            },
            "quantiles": {
                k: {"p16": v - 0.01, "p50": v, "p84": v + 0.01, "minus": 0.01, "plus": 0.01} for k, v in values.items()
            },
        },
        "verification": report,
    }
    provenance = {
        "status": "PASS",
        "verification_current": True,
        "posterior_current": True,
        "astrometry_mask_valid": True,
        "rv_mask_valid": None,
        "evidence_signature": "b" * 64,
        "raw_astro_sha256": "c" * 64,
        "raw_rv_sha256": None,
        "checks": [
            {"name": name, "status": "NOT_APPLICABLE" if name == "rv_mask" else "PASS", "detail": "Fixture input"}
            for name in ("input_files", "astrometry_mask", "rv_mask", "verification_snapshot", "posterior_snapshot")
        ],
    }
    scores = {
        "orbit_rms_mas": 0.05,
        "null_rms_mas": 0.4,
        "orbit_neg2loglik": 1.0,
        "null_neg2loglik": 5.0,
        "delta_log_score": 2.0,
    }
    validation = {
        "status": "PASS",
        "reason": "all_blocks_improved",
        "n_completed": 3,
        "n_transits": 30,
        "n_ccd": 90,
        "input_sha256": digest,
        "config": {
            "n_folds": 3,
            "min_period": 10.0,
            "max_period": 10000.0,
            "top_k": 6,
            "max_nfev": 200,
            "acceleration": False,
        },
        "folds": [
            {
                "status": "scored",
                "fold_index": i,
                "n_train": 20,
                "n_test": 10,
                "train_sha256": str(i + 1) * 64,
                "test_sha256": str(i + 4) * 64,
                "test_transit_ids": [str(j) for j in range(10 * i, 10 * (i + 1))],
                "scores": dict(scores),
                "orbit": {"period_days": 120.0, "starts_attempted": 6, "starts_converged": 5},
                "null": {"starts_attempted": 1, "starts_converged": 1},
            }
            for i in range(3)
        ],
        "pooled": dict(
            scores, delta_log_score=6.0, worst_block_delta_log_score=2.0, orbit_neg2loglik=3.0, null_neg2loglik=15.0
        ),
    }
    return row, provenance, validation


class TestQualification(unittest.TestCase):
    def setUp(self):
        self.row, self.prov, self.cv = qualification_inputs()

    def check(self):
        return qualify_candidate(self.row, provenance=self.prov, validation=self.cv)

    def test_ready_is_local_and_has_no_publication_permission(self):
        original = deepcopy((self.row, self.prov, self.cv))
        result = self.check()
        self.assertEqual(result["status"], "READY")
        self.assertIn("SB1", result["allowed_claims"][0])
        self.assertIn("Independent confirmation", result["prohibited_claims"])
        self.assertTrue(result["submission_blockers"])
        self.assertEqual(result["policy_sha256"], POLICY_SHA256)
        self.assertEqual(len(POLICY_SHA256), 64)
        self.assertEqual((self.row, self.prov, self.cv), original)
        self.assertEqual(result, self.check())
        json.dumps(result, allow_nan=False)

    def test_one_nonpass_or_missing_verification_check_blocks(self):
        checks = self.row["verification"]["checks"]
        for c in checks:
            for status in ("WARN", "FAIL", "UNAVAILABLE", "ERROR", "NOT_APPLICABLE"):
                with self.subTest(name=c["name"], status=status):
                    c["status"] = status
                    result = self.check()
                    self.assertEqual(result["status"], "BLOCKED")
                    self.assertIn("verification." + c["name"], result["reasons"])
                    self.assertFalse(result["allowed_claims"])
            c["status"] = "PASS"
        checks[0] = checks[-1]
        self.assertEqual(self.check()["status"], "BLOCKED")

    def test_stale_or_unavailable_inputs_cannot_pass(self):
        for key, value in (
            ("verification_current", False),
            ("posterior_current", False),
            ("evidence_signature", None),
            ("raw_astro_sha256", "stale"),
            ("astrometry_mask_valid", False),
        ):
            with self.subTest(field=key):
                p = dict(self.prov, **{key: value})
                self.assertEqual(qualify_candidate(self.row, provenance=p, validation=self.cv)["status"], "BLOCKED")
        self.row["verification"]["nss_status"]["failed_tables"] = ["unreachable"]
        self.assertIn("nss", self.check()["reasons"])
        self.assertEqual(qualify_candidate({}, provenance={}, validation={})["status"], "BLOCKED")

    def test_joint_requires_exact_rv_mask_and_sampler(self):
        self.row["mode"] = "joint"
        self.assertIn("provenance.rv_mask", self.check()["reasons"])
        self.prov["checks"][2]["status"] = "PASS"
        self.prov.update(rv_mask_valid=True, raw_rv_sha256="d" * 64)
        self.row["rv_mask"] = {"retained_sha256": "e" * 64}
        post = self.row["posterior"]
        post["assumptions"]["rv_sha256"] = "e" * 64
        self.assertIn("posterior", self.check()["reasons"])
        post.update(method="goodman_weare_mcmc", acceptance_rate=0.3)
        self.assertEqual(self.check()["status"], "READY")
        post["acceptance_rate"] = 0
        self.assertIn("posterior", self.check()["reasons"])

    def test_ess_quantiles_and_mask_are_checked_even_if_report_says_pass(self):
        post = self.row["posterior"]
        for bad in (None, False, float("nan"), float("inf"), 49.99, 4001):
            post["ess"] = bad
            self.assertIn("posterior", self.check()["reasons"])
        post["ess"] = 50.0
        self.assertEqual(self.check()["status"], "READY")
        post["quantiles"]["period"]["p84"] = 0
        self.assertIn("posterior", self.check()["reasons"])
        post["quantiles"]["period"]["p84"] = 120.01
        post["assumptions"]["astrometry_sha256"] = "2" * 64
        self.assertIn("posterior", self.check()["reasons"])

    def test_every_block_and_pooled_score_must_support_improvement(self):
        for status in ("WARN", "FAIL", "UNAVAILABLE", "ERROR"):
            self.cv["status"] = status
            self.assertIn("blocked_cv", self.check()["reasons"])
        self.cv["status"] = "PASS"
        for changes in ({"n_completed": 2}, {"folds": []}, {"config": {"n_folds": 3}}):
            self.assertIn(
                "blocked_cv",
                qualify_candidate(self.row, provenance=self.prov, validation={**self.cv, **changes})["reasons"],
            )
        fold = self.cv["folds"][1]
        fold["scores"]["delta_log_score"] = -1
        self.assertIn("blocked_cv", self.check()["reasons"])
        fold["scores"]["delta_log_score"] = 2.0
        fold["test_transit_ids"][0] = "1"
        self.assertIn("blocked_cv", self.check()["reasons"])
        fold["test_transit_ids"][0] = "10"
        self.cv["pooled"]["orbit_rms_mas"] = float("nan")
        self.assertIn("blocked_cv", self.check()["reasons"])

    def test_spectroscopic_label_alone_does_not_identify_a_known_sb1(self):
        nss = self.row["verification"]["nss_status"]
        for types in (None, [], ["SB2"], "SB1"):
            nss["nss_solution_types"] = types
            self.assertIn("nss", self.check()["reasons"])
        nss.update(publication_status="UNMODELED", nss_solution_types=[])
        self.assertEqual(self.check()["status"], "READY")
        self.assertNotIn("SB1", self.check()["allowed_claims"][0])

    def test_inconsistent_fold_or_pooled_likelihood_cannot_pass(self):
        self.cv["folds"][0]["scores"]["orbit_neg2loglik"] = 3.0
        self.assertIn("blocked_cv", self.check()["reasons"])
        self.cv["folds"][0]["scores"]["orbit_neg2loglik"] = 1.0
        self.cv["pooled"]["null_neg2loglik"] = 13.0
        self.assertIn("blocked_cv", self.check()["reasons"])

    def test_failed_fold_fit_or_wrong_input_count_blocks_draft(self):
        self.cv["n_ccd"] = 80
        self.assertIn("blocked_cv", self.check()["reasons"])
        self.cv["n_ccd"] = 90
        self.cv["folds"][1]["orbit"]["starts_converged"] = 0
        self.assertIn("blocked_cv", self.check()["reasons"])

    def test_prediction_must_match_all_input_ccds_even_if_count_matches(self):
        mask = self.row["astrometry_mask"]
        mask["input_sha256"] = "f" * 64
        self.assertIn("blocked_cv", self.check()["reasons"])
        self.cv["input_sha256"] = mask["input_sha256"]
        self.assertEqual(self.check()["status"], "READY")
        del mask["input_sha256"]
        del self.cv["input_sha256"]
        self.assertIn("blocked_cv", self.check()["reasons"])
