import copy
import hashlib
import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from starnoodle.export import build_zenodo_metadata, render_rnaas_manuscript
from starnoodle.qualification import POLICY_SHA256, qualify_candidate
from starnoodle.writer import dossier_sha256, render_dossier
from tests.unit.test_qualification import qualification_inputs


class ExportCreditTests(unittest.TestCase):
    def test_default_credit_matches_deposit_and_manuscript(self) -> None:
        for options, name, affiliation in [
            ({}, "Oddur Sigurdsson", "Serre AI"),
            ({"author_name": "A. Author", "affiliation": "R&D"}, "A. Author", "R&D"),
        ]:
            with self.subTest(name=name):
                tex = render_rnaas_manuscript([], [], **options)
                self.assertIn(r"\author{" + name + "}", tex)
                self.assertIn(r"\affiliation{" + affiliation.replace("&", r"\&") + "}", tex)
                self.assertEqual(
                    build_zenodo_metadata([], [], **options)["creators"], [{"name": name, "affiliation": affiliation}]
                )


class WriterTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        row, provenance, validation = qualification_inputs()
        row.update(
            semi_major_axis=1.233, eccentricity=0.16, sb1_metadata={"period": 119.8}, designation=r"\input{untrusted}"
        )
        q = qualify_candidate(row, provenance=provenance, validation=validation)
        self.assertEqual(q["status"], "READY", q["reasons"])
        self.dossier = {
            "schema_version": 1,
            "source_id": row["source_id"],
            "qualification": q,
            "policy_version": q["policy_version"],
            "candidate": row,
            "provenance": provenance,
            "validation": validation,
            "claim_scope": "Local orbit analysis only.",
            "author": {"name": "Oddur Sigurdsson", "affiliation": "Serre AI"},
            "references": [
                {
                    "id": "gaia-dr4",
                    "title": "Gaia DR4 archive documentation",
                    "url": "https://gea.esac.esa.int/archive/documentation/GDR4/",
                }
            ],
        }

    def render(self, **options: str) -> dict:
        args = {
            "expected_sha256": dossier_sha256(self.dossier),
            "expected_policy": POLICY_SHA256,
            "expected_source_id": self.dossier["source_id"],
        }
        return render_dossier(self.dossier, self.root, **(args | options))

    def test_render_claims_have_evidence_and_retries_preserve_edits(self) -> None:
        result = self.render()
        self.assertFalse(result["reused"])
        path = Path(result["path"])
        self.assertEqual(path, self.root / self.dossier["source_id"] / result["dossier_sha256"])
        manifest = json.loads((path / "manifest.json").read_bytes())
        self.assertEqual(manifest["status"], "DRAFT_UNSUBMITTED")
        self.assertEqual(result["manifest_sha256"], hashlib.sha256((path / "manifest.json").read_bytes()).hexdigest())
        for name, digest in manifest["files"].items():
            self.assertEqual(hashlib.sha256((path / name).read_bytes()).hexdigest(), digest)
        self.assertEqual(result["dossier_sha256"], manifest["files"]["evidence.json"])
        self.assertEqual(json.loads((path / "evidence.json").read_bytes()), self.dossier)
        ledger = json.loads((path / "claim-ledger.json").read_bytes())
        self.assertEqual(ledger["submission_blockers"], self.dossier["qualification"]["submission_blockers"])
        self.assertGreaterEqual(len(ledger["facts"]), 10)
        for fact in ledger["facts"]:
            value = self.dossier
            for k in fact["pointer"].split("/")[1:]:
                value = value[k]
            self.assertEqual(fact["value"], value)
        self.assertEqual(json.loads((path / "references.json").read_bytes()), self.dossier["references"])
        for ext in ("md", "tex"):
            draft = (path / f"manuscript.{ext}").read_text()
            for text in [
                "Oddur Sigurdsson",
                "Serre AI",
                "Unsubmitted",
                "119.8 days",
                "The selected Gaia table reports an SB1 solution.",
                "1.233 mas",
                "0.16",
                "disclosures",
                self.dossier["references"][0]["url"],
            ]:
                self.assertIn(text, draft)
            self.assertNotIn("untrusted", draft)
            self.assertIn("I assess", draft)
            self.assertNotIn("We ", draft)
            self.assertNotIn(r"\email{", draft)
        self.assertTrue(self.render()["reused"])
        md = path / "manuscript.md"
        md.write_text("Author revision")
        with self.assertRaises(FileExistsError):
            self.render()
        self.assertEqual(md.read_text(), "Author revision")
        self.dossier["author"]["affiliation"] = "Survey & Research"
        revised = self.render()
        self.assertNotEqual(result["path"], revised["path"])
        self.assertIn(r"Survey \& Research", (Path(revised["path"]) / "manuscript.tex").read_text())
        self.assertEqual(md.read_text(), "Author revision")

    def test_snapshot_bindings_and_replayed_qualification_fail_closed(self) -> None:
        for options in [{"expected_sha256": "b" * 64}, {"expected_policy": "a" * 64}, {"expected_source_id": "2"}]:
            with self.subTest(options=options), self.assertRaises(ValueError):
                self.render(**options)
        original = self.dossier
        for group, key, value in [
            ("candidate", "source_id", int(original["source_id"])),
            ("candidate", "period", float("nan")),
            ("candidate", "passed", False),
            ("validation", "status", "FAIL"),
            ("provenance", "verification_current", False),
            ("provenance", "posterior_current", False),
            ("qualification", "allowed_claims", ["Unrestricted"]),
            ("qualification", "status", "BLOCKED"),
            ("qualification", "checks", []),
        ]:
            self.dossier = copy.deepcopy(original)
            self.dossier[group][key] = value
            with self.subTest(group=group, key=key), self.assertRaises(ValueError):
                self.render()
        self.dossier["source_id"] = "../escape"
        with self.assertRaises(ValueError):
            self.render()
        self.assertEqual(list(self.root.iterdir()), [])

    def test_disk_failure_cleans_staging_and_retry_succeeds(self) -> None:
        with patch.object(Path, "write_bytes", side_effect=OSError("disk full")), self.assertRaises(OSError):
            self.render()
        self.assertEqual(list((self.root / self.dossier["source_id"]).iterdir()), [])
        self.assertFalse(self.render()["reused"])

    def test_reject_source_symlink_and_edited_manifest(self) -> None:
        source = self.root / self.dossier["source_id"]
        source.symlink_to(self.root, target_is_directory=True)
        with self.assertRaises(FileExistsError):
            self.render()
        source.unlink()
        path = Path(self.render()["path"])
        (path / "manifest.json").unlink()
        with self.assertRaises(FileExistsError):
            self.render()
        self.assertFalse((path / "manifest.json").exists())

    def test_concurrent_retries_only_publish_once(self) -> None:
        with ThreadPoolExecutor(max_workers=4) as pool:
            jobs = [pool.submit(self.render) for _ in range(6)]
        results = [job.result() for job in jobs]
        self.assertEqual(sum(not r["reused"] for r in results), 1)
        self.assertEqual(len({r["manifest_sha256"] for r in results}), 1)
