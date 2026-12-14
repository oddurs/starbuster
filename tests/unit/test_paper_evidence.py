import contextlib
import gzip
import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import validate_papers


class PaperEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.papers = self.root / "papers"
        self.source = self.root / "evidence.json"
        self.source.write_text('{"passes": 48}')
        source_hash = hashlib.sha256(self.source.read_bytes()).hexdigest()
        for slug in ("catalog", "validation", "prior-work"):
            folder = self.papers / slug
            folder.mkdir(parents=True)
            (folder / "claims.json").write_text(
                json.dumps(
                    {
                        "schema_version": 1,
                        "claims": [
                            {
                                "id": "passes",
                                "statement": "The screen retains 48 sources.",
                                "evidence": [
                                    {
                                        "file": "evidence.json",
                                        "sha256": source_hash,
                                        "pointer": "/passes",
                                        "value": 48,
                                    }
                                ],
                            }
                        ],
                    }
                )
            )
        figures = self.papers / "figures"
        figures.mkdir()
        self.figure = figures / "screen.svg"
        self.figure.write_text("<svg/>")
        (figures / "manifest.json").write_text(
            json.dumps(
                {
                    "figures": {
                        "screen": {
                            "inputs": {"evidence.json": source_hash},
                            "files": {"screen.svg": hashlib.sha256(self.figure.read_bytes()).hexdigest()},
                        }
                    }
                }
            )
        )

    def check_fixture(self):
        with (
            patch.object(validate_papers, "ROOT", self.root),
            patch.object(validate_papers, "PAPERS", self.papers),
            contextlib.redirect_stdout(io.StringIO()),
        ):
            validate_papers.validate()

    def test_changed_source_bytes_are_rejected(self):
        self.source.write_text('{"passes": 49}')
        with self.assertRaisesRegex(ValueError, "Changed evidence"):
            self.check_fixture()

    def test_changed_claim_value_is_rejected_with_original_source_hash(self):
        ledger = self.papers / "catalog/claims.json"
        data = json.loads(ledger.read_text())
        data["claims"][0]["evidence"][0]["value"] = 49
        ledger.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "Changed evidence"):
            self.check_fixture()

    def test_changed_figure_bytes_are_rejected(self):
        self.figure.write_text("<svg><text>49</text></svg>")
        with self.assertRaisesRegex(ValueError, "Changed figure output"):
            self.check_fixture()

    def seal_bundle(self):
        bundle = self.papers / "bundle-manifest.json"
        files = {
            str(path.relative_to(self.papers)): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in sorted(self.papers.rglob("*"))
            if path.is_file() and path != bundle
        }
        bundle.write_text(json.dumps({"files": files}, indent=2))
        return bundle

    def test_bundle_manifest_tampering_is_rejected(self):
        note = self.papers / "catalog/main.tex"
        note.write_text(r"\documentclass{article}\begin{document}48\end{document}")
        self.seal_bundle()
        self.check_fixture()
        note.write_text(r"\documentclass{article}\begin{document}49\end{document}")
        with self.assertRaisesRegex(ValueError, "Changed paper bundle file"):
            self.check_fixture()

    def test_bundle_manifest_missing_and_unexpected_files_are_rejected(self):
        extra = self.papers / "catalog/extra.tex"
        extra.write_text("sealed")
        self.seal_bundle()
        self.check_fixture()

        extra.unlink()
        with self.assertRaisesRegex(ValueError, "Paper bundle inventory changed"):
            self.check_fixture()

        extra.write_text("sealed")
        self.check_fixture()

        (self.papers / "catalog/unlisted.txt").write_text("unexpected")
        with self.assertRaisesRegex(ValueError, "Paper bundle inventory changed"):
            self.check_fixture()

    def test_path_traversal_outside_repository_is_rejected(self):
        outside = self.root.parent / f"{self.root.name}-outside.json"
        outside.write_text('{"passes": 48}')
        self.addCleanup(outside.unlink, missing_ok=True)
        ledger = self.papers / "catalog/claims.json"
        data = json.loads(ledger.read_text())
        data["claims"][0]["evidence"][0]["file"] = f"../{outside.name}"
        data["claims"][0]["evidence"][0]["sha256"] = hashlib.sha256(outside.read_bytes()).hexdigest()
        ledger.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "Source outside repository"):
            self.check_fixture()

    def test_gzip_evidence_file_is_read_and_verified(self):
        gz_path = self.root / "archive.json.gz"
        gz_bytes = gzip.compress(json.dumps({"nested": {"count": 7}}).encode("utf-8"), mtime=0)
        gz_path.write_bytes(gz_bytes)
        gz_hash = hashlib.sha256(gz_bytes).hexdigest()

        ledger = self.papers / "validation/claims.json"
        data = json.loads(ledger.read_text())
        data["claims"][0]["evidence"].append(
            {
                "file": "archive.json.gz",
                "sha256": gz_hash,
                "pointer": "/nested/count",
                "value": 7,
            }
        )
        ledger.write_text(json.dumps(data))
        self.check_fixture()

        data["claims"][0]["evidence"][-1]["value"] = 8
        ledger.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "Changed evidence"):
            self.check_fixture()

    def test_published_paper_evidence(self):
        with contextlib.redirect_stdout(io.StringIO()):
            validate_papers.validate()


if __name__ == "__main__":
    unittest.main()
