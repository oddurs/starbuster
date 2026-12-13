"""Release-aware query completeness, sample identity and offline replay."""

import json
import tempfile
import unittest
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from starnoodle import prior_catalogs as pc
from starnoodle.integrity import fingerprint

A = "1864682733293254016"
B = "2572477297664367360"
C = "1864682733293254017"
D = "2572477297664367361"


class PriorSearch(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cache = Path(tmp.name)
        self.calls = []
        self.data = {
            "allcross": [f"{A},{C},0.33,0.04,true,true", f"{B},{D},0.08,,true,true"],
            "allmain": [f"{A},SB1,211.88,0.03,0.42"],
            "allsupp": [f"{A},AstroSpectroSB1,211.88,0.003,0.42", f"{A},OrbitalAlternative,83,,0.2"],
            "alld3": [f"{C},Orbital,210.9,0.1,0.4"],
        }
        self.override = {}
        self.broken = set()
        self.counts = {}

    def request(self, request, **kwargs):
        params = parse_qs(urlsplit(request.full_url).query)
        self.assertEqual(params["MAXREC"], ["10000"])
        q = params["QUERY"][0]
        self.calls.append(q)
        table = q.split(" FROM ")[1].split()[0]
        key = next(k for k, v in pc._TABLES.items() if v == table)
        if key in self.broken:
            raise pc.GaiaServiceError("private URL")
        subset = set(q.split(" IN (")[1][:-1].split(","))
        rows = [line for line in self.data[key] if line.split(",")[0] in subset]
        if q.startswith("SELECT COUNT"):
            return f"row_count\n{self.counts.get(key, len(rows))}\n".encode()
        header = q.removeprefix("SELECT ").split(" FROM ")[0]
        return self.override.get(key, "\n".join([header, *rows]) + "\n").encode()

    def collect(self, ids=(A, B), live=True, age=30):
        with patch.object(pc, "http_fetch", side_effect=self.request):
            return pc.collect_catalog_priors(
                [{"source_id": x} for x in ids], cache_dir=self.cache, live=live, max_age_days=age
            )

    def test_exact_identity_multiple_orbits_and_verified_empty_rows(self):
        report = self.collect()
        self.assertEqual(report["status"], "COMPLETE")
        self.assertEqual(len(self.calls), 8)
        self.assertTrue(all(C in q and D in q and A not in q for q in self.calls[-2:]))
        a, b = report["sources"]
        self.assertEqual(a["dr3_source_id"], C)
        self.assertEqual(
            [r["solution_type"] for r in a["prior_orbits"]], ["SB1", "AstroSpectroSB1", "OrbitalAlternative", "Orbital"]
        )
        self.assertEqual(a["prior_orbits"][-1]["source_id"], C)
        self.assertEqual(b["prior_status"], "NO_MATCH_IN_SCOPE")
        self.assertNotIn("count_body", json.dumps(report, allow_nan=False))
        for q in report["searches"]:
            self.assertEqual(len(q["count_sha256"]), 64)
            self.assertEqual(len(q["sha256"]), 64)
        self.assertEqual(report["sources"], self.collect((B, A), live=False)["sources"])
        self.assertEqual(self.collect((A,), live=False)["status"], "MISSING")
        self.assertEqual(len(self.calls), 8)

    def test_missing_failed_and_retried_supplement(self):
        missing = self.collect(live=False)
        self.assertEqual(missing["status"], "MISSING")
        self.assertFalse(self.calls)
        self.broken.add("allsupp")
        failed = self.collect()
        self.assertEqual(failed["status"], "INCOMPLETE")
        self.assertEqual(failed["searches"][2]["status"], "ERROR")
        self.assertIsNone(failed["searches"][2]["row_count"])
        self.assertNotIn("private URL", str(failed))
        a, b = failed["sources"]
        self.assertEqual(a["prior_status"], "KNOWN_ORBIT")
        self.assertEqual(len(a["prior_orbits"]), 2)
        self.assertEqual(b["prior_status"], "UNRESOLVED")
        self.assertEqual(b["search_coverage"], "INCOMPLETE")
        self.assertEqual(self.collect(live=False)["searches"][2]["status"], "MISSING")
        self.calls.clear()
        self.broken.clear()
        self.assertEqual(self.collect()["status"], "COMPLETE")
        self.assertEqual(len(self.calls), 2)

    def test_unshared_probable_match_required_even_across_batches(self):
        self.data["allcross"].extend([f"{B},{C},2,0.1,true,true", f"{A},{D},1,0.4,true,false"])
        with patch.object(pc, "_BATCH", 1):
            out = self.collect()
        a, b = out["sources"]
        self.assertEqual(len(a["dr3_matches"]), 2)
        self.assertEqual(b["probable_match_count"], 2)
        self.assertTrue(all(x["identity_status"] == "AMBIGUOUS" for x in (a, b)))
        self.assertFalse(any("gaiadr3." in q for q in self.calls))
        self.assertEqual(out["status"], "INCOMPLETE")
        self.assertIsNone(a["dr3_source_id"])
        self.assertEqual(b["prior_status"], "UNRESOLVED")

    def test_dropped_records_malformed_and_out_of_scope_rows(self):
        header = "source_id,solution_type,period,period_error,eccentricity\n"
        for body in [
            header,
            "",
            "<html>error</html>",
            header + f"{C},Orbital,43,1,0.5",
            header + f"{A},SB1,43,2",
            header + f"{A},SB1,nan,2,0.9",
            header + f"{A},SB1,0,2,0.3",
            header + f"{A},SB1,43,2,1",
            header + f"{A},,43,2,0.3",
            header + f"{float(A)},SB1,43,2,0.3",
        ]:
            with self.subTest(body=body):
                self.override["allmain"] = body
                out = self.collect()
                self.assertEqual(out["searches"][1]["status"], "MALFORMED")
                self.assertEqual(out["sources"][1]["prior_status"], "UNRESOLVED")
        del self.override["allmain"]
        for n in (-1, 0, 2, 10001, "bad"):
            self.counts["allmain"] = n
            self.assertEqual(self.collect()["status"], "INCOMPLETE")
        self.counts.clear()
        self.data["allmain"] = []
        self.assertEqual(self.collect()["status"], "COMPLETE")

    def test_missing_mapping_is_not_same_numeric_id_evidence(self):
        self.data["allcross"] = []
        out = self.collect()
        self.assertEqual(out["status"], "INCOMPLETE")
        self.assertTrue(all(x["identity_status"] == "UNRESOLVED" for x in out["sources"]))
        self.assertFalse(any("gaiadr3." in q for q in self.calls))
        self.assertTrue(all(x["search_coverage"] == "INCOMPLETE" for x in out["sources"]))

    def test_receipt_transplant_expiry_future_and_corruption(self):
        results = self.collect()
        queries = results["searches"]

        def file(i):
            return self.cache / (queries[i]["query_sha256"] + ".json")

        x = json.loads(file(1).read_bytes())
        y = json.loads(file(2).read_bytes())
        file(1).write_text(json.dumps({**y, "config": x["config"]}))
        self.assertEqual(self.collect(live=False)["searches"][1]["status"], "MALFORMED")
        file(1).write_text(json.dumps(x))
        self.assertEqual(self.collect(live=False, age=0)["status"], "STALE")
        self.assertEqual(self.collect(live=False, age=0)["counts"]["n_known_orbit"], 0)
        x["receipt"]["utc"] = (datetime.now(UTC) + timedelta(days=1)).isoformat()
        x["receipt_sha256"] = fingerprint({k: x[k] for k in ("config", "receipt")})
        file(1).write_text(json.dumps(x))
        file(2).write_text("bad JSON")
        replay = self.collect(live=False)
        self.assertEqual([q["status"] for q in replay["searches"]][1:3], ["MALFORMED"] * 2)
        self.assertEqual(self.collect()["status"], "COMPLETE")

    def test_bounded_batches_and_exact_input_ids(self):
        for invalid in [(float(A),), ("1.9",), ("0001",), (A, A), (True,), ("9223372036854775808",)]:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                self.collect(invalid)
        self.assertFalse(self.calls)
        for k in self.data:
            self.data[k] = []
        ids = [str(10**18 + i) for i in range(201)]
        report = self.collect(ids)
        self.assertEqual(len(report["sources"]), 201)
        for q in self.calls:
            self.assertLessEqual(len(q.split(" IN (")[1].split(",")), 200)
        self.assertEqual(len(self.calls), 12)
        self.assertEqual(self.collect(())["sources"], [])
