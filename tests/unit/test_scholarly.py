"""A complete search is insufficient without an exact fit, explicit comparison and intact draft."""

import json
import unittest
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from starnoodle import pipeline, scholarly
from starnoodle.catalog import DiscoveryCatalog
from tests.unit.test_literature import atom, crossref
from tests.unit.test_qualification import qualification_inputs


class ScholarlyTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.catalog = DiscoveryCatalog(self.root / "test.db", self.root / "raw")
        self.row, self.prov, cv = qualification_inputs()
        self.row.update(fit_result_sha256="2" * 64, designation="BH-001")
        self.sid = sid = self.row["source_id"]
        self.rows = [self.row]
        with self.catalog._connect() as conn:
            conn.execute(
                "INSERT INTO targets(source_id,niche,updated_at) VALUES (?, 'test', CURRENT_TIMESTAMP)", (sid,)
            )
        self.enterContext(patch.object(self.catalog, "query_results", return_value=self.rows))
        self.enterContext(patch.object(pipeline, "_validation_signature", return_value="1" * 64))
        self.enterContext(patch.object(pipeline, "_validate_job", return_value=(sid, "1" * 64, cv)))
        self.enterContext(patch.object(pipeline, "assess_provenance", return_value=self.prov))
        self.enterContext(patch.object(scholarly, "assess_provenance", return_value=self.prov))
        self.enterContext(patch.dict("os.environ", {"ADS_DEV_KEY": ""}))
        self.fetch = self.enterContext(
            patch("starnoodle.literature._fetch", side_effect=lambda p, *args: atom() if p == "arxiv" else crossref())
        )
        self.assertEqual(pipeline.evaluate_candidates(self.catalog, workers=1)["READY"], 1)
        self.assertEqual(pipeline.dispatch_writer(self.catalog, self.root / "drafts")["written"], 1)
        utc = datetime.now(UTC).isoformat()
        table = "gaiadr4.nss_two_body_orbit"
        query = {
            "id": "main",
            "row_count": 1,
            "table": table,
            "endpoint": "https://example.org/tap",
            "http_status": 200,
            "query": f"SELECT source_id, period FROM {table} WHERE source_id = {sid}",
            "utc": utc,
            "sha256": "b" * 64,
            "status": "COMPLETE",
        }
        orbit = {
            "source_id": sid,
            "solution_type": "SB1",
            "eccentricity": 0.25,
            "period_error_days": 0.2,
            "period_days": 120.0,
            "table": table,
            "receipt_id": "main",
        }
        common = {
            "source_id": sid,
            "prior_status": "KNOWN_ORBIT",
            "prior_orbits": [orbit],
            "search_coverage": "COMPLETE",
        }
        self.prior = {
            **common,
            "dr3_source_id": "8",
            "identity_status": "UNIQUE_PROBABLE",
            "probable_match_count": 1,
            "dr3_matches": [{"dr3_source_id": "8", "probable_match": True}],
        }
        url = "https://example.org/orbit"
        self.case = {
            **common,
            "identity": {"status": "UNIQUE_PROBABLE", "dr3_source_id": "8"},
            "aliases": ["HR 6902", "HIP 90313"],
            "assessment": "The published 120-day period agrees with this astrometric recovery.",
            "same_orbit": True,
            "same_orbit_basis": "Same component, period and geometry.",
            "local_result": {"fit_result_sha256": "2" * 64, "period": 120.0},
            "claim_kind": "recovery",
            "prior_evidence_ids": ["paper"],
            "primary_urls": [url],
            "blockers": [],
        }
        shared = {"schema_version": 1, "reviewed_utc": utc, "searches": [query]}
        self.evidence = {
            **shared,
            "assessments": [self.case],
            "references": [{"id": "paper", "url": url, "title": "Published orbit"}],
        }
        queries = [dict(query)]
        for name, other, count, source in (
            ("supp", table + "_supp", 0, sid),
            ("cross", "gaiadr4.dr3_neighbourhood", 1, sid),
            ("dr3", "gaiadr3.nss_two_body_orbit", 0, "8"),
        ):
            queries.append(
                dict(
                    query,
                    id=name,
                    table=other,
                    row_count=count,
                    query=f"SELECT * FROM {other} WHERE source_id = {source}",
                )
            )
        self.priors = {**shared, "sources": [self.prior], "searches": queries}
        self.out = self.root / "scholarly.json"
        baseline = self.review()
        self.case["evidence_basis"] = baseline["evidence_basis"]
        self.case["reviewed_search_sha256"] = baseline["search_basis_sha256"]

    def review(self):
        p = self.root / "priors.json"
        e = self.root / "evidence.json"
        p.write_text(json.dumps(self.priors))
        e.write_text(json.dumps(self.evidence))
        report = scholarly.run_scholarly_review(
            self.catalog, self.out, assessments_path=e, catalog_priors_path=p, live=True
        )
        self.assertEqual(json.loads(self.out.read_text()), report)
        self.assertEqual(report["summary"]["candidates"], 1)
        return report["rows"][0]

    def test_recovery_can_reach_only_author_review_with_zero_orbital_novelty(self):
        row = self.review()
        self.assertEqual(
            row["release"], {"ready_for_author_review": True, "status": "READY_FOR_AUTHOR_REVIEW", "blockers": []}
        )
        self.assertEqual(row["prior_status"], "KNOWN_ORBIT")
        self.assertEqual(row["venue"]["status"], "SCOPE_COMPATIBLE")
        self.assertEqual({d["id"]: d["score"] for d in row["dimensions"]}["novelty"], 0)
        self.assertFalse(row["search"]["novelty_established"])

    def test_changed_provenance_revokes_qualification(self):
        self.prov["verification_current"] = False
        row = self.review()
        self.assertEqual(row["scientific_status"], "BLOCKED")
        self.assertFalse(row["release"]["ready_for_author_review"])

    def test_missing_manuscript_is_not_a_venue_pass(self):
        next((self.root / "drafts").rglob("manuscript.md")).unlink()
        row = self.review()
        self.assertEqual(row["venue"]["status"], "UNASSESSED")
        self.assertTrue(all(r["status"] == "UNAVAILABLE" for r in row["venue"]["requirements"]))
        self.assertFalse(row["release"]["ready_for_author_review"])

    def test_empty_queries_do_not_establish_priority(self):
        self.evidence["assessments"] = []
        self.prior.update(prior_status="NO_MATCH_IN_SCOPE", prior_orbits=[])
        self.priors["searches"][0]["row_count"] = 0
        row = self.review()
        self.assertEqual(row["search"]["coverage_status"], "COMPLETE")
        self.assertEqual(row["novelty_status"], "UNRESOLVED")
        self.assertFalse(row["release"]["ready_for_author_review"])

    def test_known_system_does_not_necessarily_identify_this_orbit(self):
        self.evidence["assessments"] = []
        self.prior["prior_orbits"][0]["period_days"] = 1.852
        row = self.review()
        self.assertEqual(row["prior_status"], "KNOWN_ORBIT")
        self.assertEqual(row["novelty_status"], "UNRESOLVED")
        self.assertIsNone(next(d["score"] for d in row["dimensions"] if d["id"] == "novelty"))

    def test_catalog_orbit_blocks_first_claim(self):
        self.case["claim_kind"] = "new_orbit"
        row = self.review()
        self.assertEqual(row["novelty_status"], "PRIOR_ORBIT_FOUND")
        self.assertFalse(row["release"]["ready_for_author_review"])

    def test_interpretation_blocker_survives_high_scores(self):
        self.case["blockers"] = ["Known SB2 requires a blended-light interpretation."]
        row = self.review()
        self.assertEqual(row["scientific_status"], "READY")
        self.assertTrue(any(d["score"] == 4 for d in row["dimensions"]))
        self.assertEqual(row["release"]["blockers"], self.case["blockers"])
        self.assertFalse(row["release"]["ready_for_author_review"])

    def test_changed_comparison_or_expired_evidence_is_unresolved(self):
        self.case["local_result"]["fit_result_sha256"] = "4" * 64
        self.assertEqual(self.review()["novelty_status"], "UNRESOLVED")
        self.case["local_result"]["fit_result_sha256"] = "2" * 64
        self.evidence["reviewed_utc"] = (datetime.now(UTC) - timedelta(days=32)).isoformat()
        row = self.review()
        self.assertEqual(row["novelty_status"], "UNRESOLVED")
        self.assertFalse(row["release"]["ready_for_author_review"])

    def test_wrong_source_and_duplicate_records_fail_before_publication(self):
        original = self.out.read_bytes()
        self.case["source_id"] = "14"
        with self.assertRaisesRegex(ValueError, "wrong source"):
            self.review()
        self.case["source_id"] = self.sid
        self.evidence["assessments"].append(deepcopy(self.case))
        with self.assertRaisesRegex(ValueError, "duplicate"):
            self.review()
        self.assertEqual(self.out.read_bytes(), original)

    def test_invalid_reference_or_unrelated_receipt_cannot_pass(self):
        self.evidence["references"][0]["url"] = "https://user:password@example.org/private"
        with self.assertRaises(ValueError):
            self.review()
        self.evidence["references"][0]["url"] = self.case["primary_urls"][0]
        self.evidence["searches"][0]["table"] = "gaiadr4.dr3_neighbourhood"
        with self.assertRaisesRegex(ValueError, "query receipt"):
            self.review()

    def test_alias_collection_requires_a_verified_cross_release_id(self):
        names = scholarly.prepare_candidate(self.row, self.case, self.prior)["aliases"]
        self.assertEqual(names, ["Gaia DR3 8", "HR 6902", "HIP 90313"])
        self.assertNotIn("Gaia DR3 " + self.sid, names)
        self.assertEqual(scholarly.prepare_candidate(self.row, self.case, None)["aliases"], [])

    def test_changed_inputs_during_search_keep_previous_report(self):
        original = self.out.read_bytes()
        collect = scholarly.collect_literature

        def mutate(*args, **kwargs):
            self.row["data_signature"] = "3" * 64
            return collect(*args, **kwargs)

        with (
            patch.object(scholarly, "collect_literature", side_effect=mutate),
            self.assertRaisesRegex(RuntimeError, "changed"),
        ):
            self.review()
        self.assertEqual(self.out.read_bytes(), original)

    def test_catalog_reconciles_empty_rows_and_scope(self):
        self.prior.update(prior_status="NO_MATCH_IN_SCOPE", prior_orbits=[])
        with self.assertRaisesRegex(ValueError, "receipt count"):
            self.review()
        self.priors["searches"][0]["row_count"] = 0
        self.priors["searches"].pop()
        with self.assertRaisesRegex(ValueError, "source coverage"):
            self.review()

    def test_crossmatch_is_not_an_orbit(self):
        self.prior["prior_orbits"] = [
            dict(self.prior["prior_orbits"][0], table="gaiadr4.dr3_neighbourhood", receipt_id="cross")
        ]
        with self.assertRaisesRegex(ValueError, "query receipt"):
            self.review()

    def test_new_catalog_record_requires_new_comparison(self):
        self.prior["prior_orbits"] = [dict(self.prior["prior_orbits"][0], period_days=134)]
        row = self.review()
        self.assertEqual({r["period_days"] for r in row["prior_evidence"]["orbits"]}, {120, 134})
        self.assertFalse(row["release"]["ready_for_author_review"])

    def test_missing_cache_fallback_and_failed_refresh_preserve_prior(self):
        (self.root / "catalog-priors.json").write_text(json.dumps(self.priors))
        with patch.object(scholarly, "_DOCS", self.root):
            offline = scholarly.run_scholarly_review(self.catalog, self.out)
            self.assertEqual(offline["inputs"]["catalog_priors"]["origin"], "packaged")
            self.assertEqual(offline["summary"]["known_orbit"], 1)
            with patch("starnoodle.prior_catalogs._fetch", side_effect=ValueError("invalid response")):
                report = scholarly.run_scholarly_review(self.catalog, self.out, live=True)
            self.assertEqual(report["inputs"]["catalog_priors"]["status"], "INCOMPLETE")
            row = report["rows"][0]
            self.assertEqual(row["prior_status"], "KNOWN_ORBIT")
            self.assertEqual(row["novelty_status"], "UNRESOLVED")
            self.assertFalse(row["release"]["ready_for_author_review"])

    def test_changed_evidence_during_search_keep_previous_report(self):
        original = self.out.read_bytes()
        collect = scholarly.collect_literature

        def mutate(*args, **kwargs):
            (self.root / "priors.json").write_text("{}")
            return collect(*args, **kwargs)

        with (
            patch.object(scholarly, "collect_literature", side_effect=mutate),
            self.assertRaisesRegex(RuntimeError, "changed"),
        ):
            self.review()
        self.assertEqual(self.out.read_bytes(), original)

    def test_complete_refresh_cannot_clear_a_published_orbit_silently(self):
        (self.root / "catalog-priors.json").write_text(json.dumps(self.priors))
        refreshed = deepcopy(self.priors)
        refreshed["status"] = "COMPLETE"
        refreshed["sources"][0].update(prior_status="NO_MATCH_IN_SCOPE", prior_orbits=[])
        refreshed["searches"][0]["row_count"] = 0
        with (
            patch.object(scholarly, "_DOCS", self.root),
            patch("starnoodle.prior_catalogs.collect_catalog_priors", return_value=refreshed),
        ):
            report = scholarly.run_scholarly_review(self.catalog, self.out, live=True)
        self.assertEqual(report["inputs"]["catalog_priors"]["status"], "INCOMPLETE")
        row = report["rows"][0]
        self.assertEqual(row["prior_status"], "KNOWN_ORBIT")
        self.assertFalse(row["release"]["ready_for_author_review"])
        self.assertTrue(any("Reconcile" in reason for reason in row["release"]["blockers"]))

    def test_measurement_extension_requires_linked_change_and_uncertainty(self):
        self.case["claim_kind"] = "measurement_extension"
        valid = {
            "description": "Added a sky-plane orbit.",
            "uncertainty": "Period uncertainty is 0.2 days.",
            "reference_id": "paper",
        }
        for change in (
            True,
            " ",
            "unlinked",
            {},
            dict(valid, reference_id="unknown"),
            dict(valid, description=" "),
            dict(valid, uncertainty=True),
        ):
            with self.subTest(change=change):
                self.case["measurement_change"] = change
                self.assertFalse(self.review()["release"]["ready_for_author_review"])
        self.case["measurement_change"] = valid
        self.assertTrue(self.review()["release"]["ready_for_author_review"])

    def test_invalid_orbital_elements_fail_before_publication(self):
        original = self.out.read_bytes()
        for field, value in (
            ("period_days", -1),
            ("period_days", 0),
            ("period_days", False),
            ("period_days", float("inf")),
            ("eccentricity", 1),
            ("eccentricity", -0.1),
            ("eccentricity", float("nan")),
            ("period_error_days", -1),
            ("solution_type", " "),
        ):
            with self.subTest(field=field, value=value), self.assertRaisesRegex(ValueError, "Invalid orbital solution"):
                self.case["prior_orbits"] = [dict(self.prior["prior_orbits"][0], **{field: value})]
                self.review()
        self.assertEqual(self.out.read_bytes(), original)

    def test_unreconciled_curated_period_preserves_both_records(self):
        self.case["prior_orbits"] = [dict(self.prior["prior_orbits"][0], period_days=1.13)]
        row = self.review()
        self.assertEqual(row["novelty_status"], "UNRESOLVED")
        self.assertEqual({o["period_days"] for o in row["prior_evidence"]["orbits"]}, {1.13, 120.0})
        self.assertFalse(row["release"]["ready_for_author_review"])
        self.assertTrue(any("Reconcile" in reason for reason in row["release"]["blockers"]))

    def test_zero_row_curated_receipt_cannot_support_an_orbit(self):
        self.evidence["searches"][0]["row_count"] = 0
        with self.assertRaisesRegex(ValueError, "receipt count"):
            self.review()

    def test_prior_measurements_need_linked_references_and_physical_values(self):
        valid = {"quantity": "photometric modulation", "reference_id": "paper", "period_days": 120.0}
        for field in ("prior_signals", "prior_observations"):
            for record in (
                {},
                dict(valid, quantity=" "),
                dict(valid, reference_id="unknown"),
                dict(valid, delta_rv_kms=True),
                dict(valid, period_days=-1),
                dict(valid, period_error_days="unknown"),
            ):
                with (
                    self.subTest(field=field, record=record),
                    self.assertRaisesRegex(ValueError, "Prior record|Invalid prior"),
                ):
                    self.case[field] = [record]
                    self.review()
            self.case[field] = [valid]
        self.assertTrue(self.review()["release"]["ready_for_author_review"])

    def test_declared_table_and_source_must_match_actual_query(self):
        for receipt in (self.evidence["searches"][0], self.priors["searches"][0]):
            original = receipt["query"]
            for query in (
                f"SELECT source_id FROM gaiadr4.gaia_source WHERE source_id={self.sid}",
                f"SELECT source_id FROM {receipt['table']} WHERE source_id=9 -- {self.sid}",
            ):
                with self.subTest(query=query), self.assertRaisesRegex(ValueError, "query receipt"):
                    receipt["query"] = query
                    self.review()
            receipt["query"] = original

    def test_dr3_matches_must_belong_to_reviewed_source(self):
        self.prior["dr3_matches"][0]["source_id"] = "1111"
        with self.assertRaisesRegex(ValueError, "Wrong DR4 source"):
            self.review()

    def test_unresolved_measurement_uncertainty_blocks_review(self):
        self.case["claim_kind"] = "measurement_extension"
        for value in ("unknown", "unresolved", "unknown for 2 days", "inf days", "0 days", "-1 day", "0.2"):
            self.case["measurement_change"] = {
                "description": "Added a new orbit.",
                "uncertainty": value,
                "reference_id": "paper",
            }
            with self.subTest(value=value):
                self.assertFalse(self.review()["release"]["ready_for_author_review"])
