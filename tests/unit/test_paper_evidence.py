import contextlib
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

    def test_published_paper_evidence(self):
        with contextlib.redirect_stdout(io.StringIO()):
            validate_papers.validate()


if __name__ == "__main__":
    unittest.main()
