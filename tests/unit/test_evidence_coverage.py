"""Regression checks for missing evidence and incomplete catalog searches."""

from __future__ import annotations

import unittest
from unittest import mock

import pandas as pd

from starnoodle.sources.http import GaiaServiceError
from starnoodle.sources.verify_catalogs import fetch_full_nss_status
from starnoodle.verify import (
    VerificationCheck,
    VerificationReport,
    check_cmd_and_degeneracy,
    check_dark_companion_exclusion,
    check_loto_and_posterior,
    check_multiwavelength_sed_var,
    check_neighbor_and_nss,
    check_rv_astro_consistency,
)
from tests.unit.test_verify_engine import _dummy_result


class TestEvidenceCoverage(unittest.TestCase):
    def test_absent_measurements_do_not_pass(self):
        result = _dummy_result()
        checks = [
            check_dark_companion_exclusion(result)[0],
            check_rv_astro_consistency(result),
            check_loto_and_posterior(None, None),
            check_multiwavelength_sed_var(None)[0],
            check_neighbor_and_nss()[0],
        ]
        self.assertEqual([c.status for c in checks], ["UNAVAILABLE"] * 5)
        report = VerificationReport("WARN", 0, 0, 0, checks).to_dict()
        self.assertEqual(report["n_tested"], 0)
        self.assertEqual(report["n_unavailable"], 5)
        self.assertEqual(report["coverage_status"], "INCOMPLETE")

    def test_partial_diagnostics_are_explicit(self):
        check = check_loto_and_posterior(0.5, 100.0)
        self.assertEqual(check.status, "WARN")
        self.assertEqual(check.metrics["coverage_status"], "INCOMPLETE")
        self.assertIn("unavailable: ESS", check.detail)

    def test_gaia_sb1_is_not_independent_confirmation(self):
        check = check_rv_astro_consistency(_dummy_result(), sb1_period=32.145)
        self.assertEqual(check.status, "PASS")
        self.assertFalse(check.metrics["independent_confirmation"])
        self.assertTrue(check.metrics["sb1_same_survey"])

    def test_missing_catalog_coverage_cannot_pass_neighbor_check(self):
        neighbor = {"blend_risk": "NONE", "n_neighbors": 0, "neighbors": []}
        for nss in (None, {"publication_status": "UNMODELED"}, {"coverage_status": "INCOMPLETE"}):
            with self.subTest(nss=nss):
                check, _, _ = check_neighbor_and_nss(neighbor, nss)
                self.assertEqual(check.status, "WARN")
                self.assertEqual(check.metrics["coverage_status"], "INCOMPLETE")

    def test_service_errors_are_not_empty_catalogs(self):
        failure = {"error_type": "GaiaServiceError"}
        self.assertEqual(check_neighbor_and_nss(failure)[0].status, "ERROR")
        self.assertEqual(check_multiwavelength_sed_var(failure)[0].status, "ERROR")
        check = VerificationCheck("lookup", "Lookup", "ERROR", None, "", "")
        self.assertEqual(VerificationReport("WARN", 0, 0, 0, [check]).to_dict()["n_error"], 1)

    def test_all_query_failures_remain_unknown(self):
        for transient in (True, False):
            with (
                self.subTest(transient=transient),
                mock.patch(
                    "starnoodle.gaia.tap_query",
                    side_effect=GaiaServiceError("secret response body", transient=transient),
                ),
            ):
                row = fetch_full_nss_status([1])[1]
            self.assertEqual(row["publication_status"], "UNKNOWN")
            self.assertEqual(row["coverage_status"], "INCOMPLETE")
            self.assertEqual(len(row["failed_tables"]), 5)
            self.assertNotIn("secret response body", str(row))
            self.assertFalse(row["novelty_established"])

    def test_complete_empty_queries_record_limited_scope(self):
        with mock.patch("starnoodle.gaia.tap_query", return_value=pd.DataFrame(columns=["source_id"])):
            row = fetch_full_nss_status([1])[1]
        self.assertEqual(row["publication_status"], "UNMODELED")
        self.assertEqual(row["coverage_status"], "COMPLETE")
        self.assertEqual(len(row["coverage_scope"]), 5)
        self.assertTrue(all(q["row_count"] == 0 and q["parsed_rows_sha256"] for q in row["queries"]))
        self.assertFalse(row["novelty_established"])

    def test_vimo_positive_survives_failure_in_another_table(self):
        def query(adql, **kwargs):
            if "gaiadr4.nss_two_body_orbit" in adql:
                return pd.DataFrame({"source_id": [1], "solution_type": ["VIMO"]})
            raise GaiaServiceError("failed", transient=False)

        with mock.patch("starnoodle.gaia.tap_query", side_effect=query):
            row = fetch_full_nss_status([1])[1]
        self.assertEqual(row["publication_status"], "PUBLISHED_ASTRO")
        self.assertEqual(row["coverage_status"], "INCOMPLETE")
        self.assertEqual(row["nss_solution_types"], ["VIMO"])

    def test_blank_and_malformed_query_responses_are_errors(self):
        for response in (pd.DataFrame(), pd.DataFrame(columns=["html"])):
            with mock.patch("starnoodle.gaia.tap_query", return_value=response):
                row = fetch_full_nss_status([1])[1]
            self.assertEqual(row["coverage_status"], "INCOMPLETE")
            self.assertEqual(row["publication_status"], "UNKNOWN")
            self.assertTrue(all(q["error_type"] == "InvalidResponseSchema" for q in row["queries"]))

    def test_unknown_neighbor_and_absent_cmd_do_not_pass(self):
        check = check_neighbor_and_nss({"blend_risk": "UNKNOWN"}, {"coverage_status": "COMPLETE"})[0]
        self.assertEqual(check.status, "UNAVAILABLE")
        self.assertNotIn("0 Gaia neighbors", check.detail)
        self.assertEqual(check_cmd_and_degeneracy(_dummy_result()).status, "UNAVAILABLE")

    def test_photometry_provider_failures_are_sanitized(self):
        data = {"catalogs_queried": ["galex"], "errors": {"galex": "secret response"}}
        check, output = check_multiwavelength_sed_var(data)
        self.assertEqual(check.status, "ERROR")
        self.assertNotIn("secret response", str(output))
        data["catalogs_queried"] = ["galex", "tmass"]
        self.assertEqual(check_multiwavelength_sed_var(data)[0].status, "WARN")
        data["variability"] = {"is_eclipsing_binary": True}
        self.assertEqual(check_multiwavelength_sed_var(data, classification="dark_compact_candidate")[0].status, "FAIL")

    def test_unknown_gravity_does_not_establish_dark_companion(self):
        check, exclusion = check_dark_companion_exclusion(_dummy_result(), m1=1.16, m2_dyn=1.376, dilution_ratio=1.006)
        self.assertEqual(check.status, "WARN")
        self.assertFalse(exclusion["is_dark_compact"])
