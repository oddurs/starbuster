"""Rehearse the literature workflow without credentials or external requests."""

import hashlib
import json
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from starnoodle import literature as lit
from starnoodle.sources.http import GaiaServiceError

SID = "2019208922116329856"
DOI = "10.1234/Test"


def crossref(items=(), total=None):
    return json.dumps(
        {
            "status": "ok",
            "message-type": "work-list",
            "message": {"total-results": len(items) if total is None else total, "items": items},
        }
    ).encode()


def atom(entry="", total=0):
    return f"""<feed xmlns="http://www.w3.org/2005/Atom" xmlns:o="http://a9.com/-/spec/opensearch/1.1/"
    xmlns:x="http://arxiv.org/schemas/atom"><o:startIndex>0</o:startIndex><o:totalResults>{total}</o:totalResults>
    {entry}</feed>""".encode()


def paper(title):
    return {"title": [title], "DOI": DOI, "published": {"date-parts": [[2025, 2, 3]]}}


class LiteratureTests(unittest.TestCase):
    def setUp(self):
        self.cache = Path(self.enterContext(TemporaryDirectory()))
        self.candidate = {"source_id": SID, "simbad_id": "HD  344394", "aliases": ["HD 344394", "γ Peg"]}
        self.enterContext(patch.dict(os.environ, {"ADS_DEV_KEY": ""}))
        self.network = self.enterContext(patch.object(lit, "_fetch", side_effect=self.reply))
        self.arxiv = atom()
        self.crossref = crossref()

    def reply(self, provider, url, token, timeout):
        return {"arxiv": self.arxiv, "crossref": self.crossref}[provider]

    def collect(self, live=True, **kwargs):
        return lit.collect_literature(self.candidate, cache_dir=self.cache, live=live, **kwargs)

    def test_zero_is_a_retrieval_not_a_claim(self):
        self.assertEqual(self.collect(False)["status"], "INCOMPLETE")
        self.network.assert_not_called()
        report = self.collect()
        self.assertEqual(report["status"], "COMPLETE")
        self.assertFalse(report["novelty_established"])
        self.assertEqual(report["hits"], [])
        self.assertEqual(report["counts"]["required"], 8)
        self.assertEqual(self.network.call_count, 8)
        for q in report["queries"]:
            if q["provider"] == "ads":
                self.assertEqual(q["status"], "UNAVAILABLE")
                self.assertFalse(q["required"])
                self.assertIsNone(q["total"])
            else:
                self.assertEqual(q["total"], 0)
                self.assertEqual(q["status"], "COMPLETE")
                self.assertFalse(q["truncated"])
                self.assertTrue(q["retrieved_utc"])
                self.assertEqual(q["response_sha256"], hashlib.sha256(getattr(self, q["provider"])).hexdigest())
        self.assertIn("%CE%B3", str(report["queries"]))
        self.collect()
        self.assertEqual(self.network.call_count, 8)

    def test_page_limit_and_dropped_rows_have_distinct_statuses(self):
        self.crossref = crossref([paper("Candidate")], total=4)
        report = self.collect(limit=1)
        self.assertEqual(report["retrieval_status"], "COMPLETE")
        self.assertEqual(report["coverage_status"], "INCOMPLETE")
        self.assertEqual(report["counts"]["truncated"], 4)
        self.assertEqual(len(report["hits"]), 1)
        self.crossref = crossref([paper("Candidate"), {}], total=4)
        partial = self.collect(limit=4)
        self.assertEqual(partial["retrieval_status"], "INCOMPLETE")
        self.assertEqual(partial["queries"][1]["status"], "PARTIAL")
        self.assertEqual(len(partial["hits"]), 1)
        self.crossref = crossref()
        self.assertEqual(self.collect(limit=4)["coverage_status"], "COMPLETE")

    def test_failure_receipts_sanitize_errors_and_retry(self):
        self.network.side_effect = GaiaServiceError("SECRET")
        report = self.collect()
        self.assertEqual(report["queries"][0]["status"], "ERROR")
        self.assertNotIn("SECRET", str(report))
        self.assertNotIn("SECRET", "".join(f.read_text() for f in self.cache.iterdir()))
        self.assertEqual(self.collect(False)["queries"][0]["status"], "ERROR")
        self.network.side_effect = self.reply
        self.assertEqual(self.collect()["status"], "COMPLETE")

    def test_corrupt_cache_query_changes_and_expiration(self):
        report = self.collect()
        first = report["queries"][0]
        path = self.cache / (first["query_sha256"] + ".json")
        saved = json.loads(path.read_text())
        saved["receipt"]["body"] = "dGFtcGVyZWQ="
        path.write_text(json.dumps(saved))
        self.assertEqual(self.collect(False)["queries"][0]["status"], "MALFORMED")
        self.assertEqual(self.collect()["status"], "COMPLETE")
        self.assertEqual(self.network.call_count, 9)
        self.assertEqual(self.collect(False, max_age_days=0)["queries"][0]["status"], "STALE")
        self.assertEqual(self.collect(False, limit=5)["queries"][0]["status"], "MISSING")
        self.candidate["aliases"] = ["HD 46"]
        self.assertNotEqual(self.collect(False)["plan_sha256"], report["plan_sha256"])

    def test_failed_retry_does_not_retain_prior_partial_hits(self):
        self.crossref = crossref([paper("Candidate"), {}], total=4)
        first = self.collect(limit=4)
        self.assertTrue(first["hits"])
        self.network.side_effect = GaiaServiceError("offline")
        retry = self.collect(limit=4)
        self.assertEqual(retry["hits"], [])
        for query in retry["queries"]:
            if query["provider"] == "crossref":
                self.assertEqual(query["status"], "ERROR")
                self.assertEqual(query["returned"], 0)
                self.assertIsNone(query["response_sha256"])
        self.assertEqual(self.collect(False, limit=4)["hits"], [])

    def test_receipt_from_another_query_is_rejected(self):
        report = self.collect()
        first, second = [q for q in report["queries"] if q["provider"] == "crossref"][:2]
        path = self.cache / (first["query_sha256"] + ".json")
        saved = json.loads(path.read_text())
        donor = json.loads((self.cache / (second["query_sha256"] + ".json")).read_text())
        saved.update(receipt=donor["receipt"], receipt_sha256=donor["receipt_sha256"])
        path.write_text(json.dumps(saved))
        query = next(q for q in self.collect(False)["queries"] if q["query_sha256"] == first["query_sha256"])
        self.assertEqual(query["status"], "MALFORMED")
        self.assertEqual(query["hits"], [])
        self.assertIsNone(query["response_sha256"])
        self.assertIsNone(query["retrieved_utc"])

    def test_malformed_replies_never_establish_zero(self):
        for bad, xml in (
            (b"{}", b"<html/>"),
            (crossref(total=-1), atom(total=-1)),
            (crossref(total=False), atom("<entry><id>http://arxiv.org/api/errors#bad</id></entry>", 1)),
        ):
            self.crossref = bad
            self.arxiv = xml
            report = self.collect()
            self.assertTrue(all(q["status"] == "MALFORMED" for q in report["queries"] if q["required"]))
            self.assertEqual(report["counts"]["required_complete"], 0)

    def test_shared_topic_cache_recomputes_identity_for_each_target(self):
        self.crossref = crossref([paper("Gaia DR4 " + SID)])
        first = self.collect()
        self.assertEqual(first["hits"][0]["identity_evidence"]["status"], "IDENTIFIER")
        self.candidate = {"source_id": "2019208922116329857"}
        second = self.collect(False)
        self.assertEqual(second["hits"][0]["identity_evidence"]["status"], "NONE")
        self.assertEqual(second["hits"][0]["provenance"][0]["scope"], "topic")

    def test_identifier_ambiguity_and_alias_boundaries(self):
        for title, expected in (
            ("Gaia DR3 " + SID, "AMBIGUOUS"),
            ("Gaia DR4 " + SID + "0", "NONE"),
            ("HD 344394", "ALIAS"),
            ("HD 3443940", "NONE"),
            ("HD 344394 and Gaia DR4 6789", "AMBIGUOUS"),
            (SID, "AMBIGUOUS"),
        ):
            self.assertEqual(lit._identity(self.candidate, title)["status"], expected)

    def test_doi_deduplication_preserves_search_trace_and_metadata(self):
        self.arxiv = atom(
            f"""<entry><title>Orbital analysis</title><id>https://arxiv.org/abs/2612.12345v2</id>
        <summary>Gaia DR4 {SID}</summary><published>2026-12-01T00:00:00Z</published>
        <x:doi>{DOI}</x:doi></entry>""",
            1,
        )
        self.crossref = crossref([paper("Independent title")])
        (hit,) = self.collect()["hits"]
        self.assertEqual(hit["arxiv_id"], "2612.12345")
        self.assertEqual(hit["doi"], DOI.lower())
        self.assertEqual(len(hit["provenance"]), 8)
        self.assertEqual({p["provider"] for p in hit["provenance"]}, {"crossref", "arxiv"})
        self.assertEqual(hit["identity_evidence"]["status"], "IDENTIFIER")

    def test_ads_token_never_enters_export_or_cache(self):
        token = "private-token-value"
        os.environ["ADS_DEV_KEY"] = token

        def fake(provider, url, credential, timeout):
            self.assertNotIn(token, url)
            if provider == "ads":
                self.assertEqual(credential, token)
                return json.dumps(
                    {
                        "responseHeader": {"status": 0},
                        "response": {
                            "start": 0,
                            "numFound": 1,
                            "docs": [{"bibcode": "Example", "title": ["Stars"], "year": "2025", "doi": [DOI]}],
                        },
                    }
                ).encode()
            return self.reply(provider, url, credential, timeout)

        self.network.side_effect = fake
        report = self.collect()
        self.assertEqual(report["hits"][0]["bibcode"], "Example")
        self.assertNotIn(token, str(report))
        self.assertNotIn(token, "".join(f.read_text() for f in self.cache.iterdir()))

    def test_invalid_inputs_are_rejected_before_network(self):
        for kwargs in ({"limit": 0}, {"timeout": float("nan")}, {"max_age_days": -1}):
            with self.assertRaises(ValueError):
                self.collect(**kwargs)
        self.candidate["source_id"] = float(SID)
        with self.assertRaises(ValueError):
            self.collect()
        self.network.assert_not_called()
