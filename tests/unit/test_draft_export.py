"""A screening pass is not sufficient evidence for a manuscript."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from starnoodle import DiscoveryCatalog, pipeline
from starnoodle.export import export_submission_bundle, render_aastex_table, render_methods_summary
from tests.unit.test_qualification import qualification_inputs


class DraftExportTests(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.catalog = DiscoveryCatalog(self.root / "test.db", self.root)
        self.row, self.prov, self.cv = qualification_inputs()
        self.row.update(stellar_params={"m1": 1.1}, designation="TEST-123")
        with self.catalog._connect() as conn:
            conn.execute(
                "INSERT INTO targets(source_id,niche,updated_at) VALUES (?, 'test', CURRENT_TIMESTAMP)",
                (self.row["source_id"],),
            )
        self.enterContext(patch.object(self.catalog, "query_results", return_value=[self.row]))
        self.enterContext(patch.object(pipeline, "assess_provenance", return_value=self.prov))
        self.enterContext(patch.object(pipeline, "_validation_signature", return_value="1" * 64))
        self.enterContext(
            patch.object(pipeline, "_validate_job", return_value=(self.row["source_id"], "1" * 64, self.cv))
        )

    def export(self) -> int:
        return export_submission_bundle(self.catalog, self.root / "submission")["n_publishable"]

    def test_only_current_written_unchanged_draft_can_enter_submission_export(self) -> None:
        self.assertEqual(self.export(), 0)
        self.assertEqual(pipeline.evaluate_candidates(self.catalog, workers=1)["READY"], 1)
        self.assertEqual(self.export(), 0)
        self.assertEqual(pipeline.dispatch_writer(self.catalog, self.root)["written"], 1)
        self.assertEqual(self.export(), 1)
        out = self.root / "submission"
        manuscript = (out / "manuscript_rnaas.tex").read_text()
        self.assertNotIn("archived on Zenodo", manuscript)
        self.assertIn("Unsubmitted", manuscript)
        self.assertIn("TEST-123", manuscript)
        self.prov["verification_current"] = False
        self.assertEqual(self.export(), 0)
        self.assertNotIn("TEST-123", (out / "manuscript_rnaas.tex").read_text())
        self.prov["verification_current"] = True
        self.assertEqual(self.export(), 1)
        job = pipeline.pipeline_report(self.catalog)["writer_jobs"][0]
        draft = self.root / self.row["source_id"] / job["dossier_sha256"] / "manuscript.md"
        draft.write_text("Local edit")
        self.assertEqual(self.export(), 0)
        self.assertEqual(draft.read_text(), "Local edit")
        excluded = json.loads((out / "excluded_systems.json").read_text())["excluded"]
        self.assertEqual(excluded[0]["source_id"], self.row["source_id"])

    def test_invalidation_blocks_export_even_if_job_is_still_written(self) -> None:
        pipeline.evaluate_candidates(self.catalog, workers=1)
        pipeline.dispatch_writer(self.catalog, self.root)
        with self.catalog._connect() as conn:
            conn.execute("UPDATE research_reviews SET review_json=json_set(review_json,'$.current',json('false'))")
        self.assertEqual(self.export(), 0)

    def test_no_novelty_or_unmeasured_systematics_in_screening_archive(self) -> None:
        for flag in (None, False):
            table = render_aastex_table([{**self.row, "simbad_known_binary": flag}])
            self.assertNotIn(" & New", table)
            self.assertNotIn("BH-012", table)
            self.assertNotIn("0.22", table)
        self.assertNotIn("0.72", render_methods_summary([]))

    def test_nonphysical_fit_does_not_qualify_even_with_good_posterior(self) -> None:
        for field, value in (("eccentricity", 1.1), ("semi_major_axis", 0.0), ("source_id", "001")):
            q = pipeline.qualify_candidate({**self.row, field: value}, provenance=self.prov, validation=self.cv)
            self.assertEqual(q["status"], "BLOCKED", field)
