"""Bind reports to exact observations, metadata and verification inputs."""

import json
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd

from starnoodle import catalog, evidence
from starnoodle.gaia import load_epoch_astrometry, load_epoch_rv
from starnoodle.hunt import VettingCriteria
from starnoodle.integrity import fingerprint, posterior_signature
from starnoodle.solvers.astrometry import fit_orbit
from starnoodle.solvers.radial_velocity import fit_joint_orbit, radial_velocity_model
from starnoodle.sources.datalink import NS_PER_YEAR
from starnoodle.verify import VerificationCheck, VerificationReport
from tests.unit.test_validation import sample


def report() -> VerificationReport:
    check = VerificationCheck("input", "Input", "PASS", 1, "1", "Present")
    return VerificationReport("PASS", 1, 0, 0, [check], companion_class="stellar_or_wd_binary")


class ProvenanceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.path = self.root / "7.epoch_astrometry.csv"
        d = sample(False)
        self.ccds = pd.DataFrame(
            {
                "source_id": 7,
                "transit_id": d.transit_id,
                "used_by_agis_al": True,
                "centroid_pos_al": d.w,
                "centroid_pos_error_al": d.err,
                "obs_time_tcb": (d.t + 7.5) * NS_PER_YEAR,
                "obs_time_bary_corr": 0,
                "scan_pos_angle": np.degrees(d.theta),
                "parallax_factor_al": d.f_al,
            }
        )
        self.ccds.to_csv(self.path, index=False)
        self.fit = fit_orbit(load_epoch_astrometry(self.path), min_period=25, max_period=120, top_k=2)
        self.row = {
            **self.fit.to_dict(),
            "source_id": 7,
            "mode": "astro",
            "classification": "stellar_or_wd_binary",
            "astro_path": str(self.path),
            "metadata": {"m1": 1.2},
        }
        self.cat = self.root / "catalog.json"
        self.cat.write_text('{"sources":{}}')
        self.external = evidence.external_files({"catalogs": self.cat})
        self.stamp_fit()
        self.bind()
        self.assertEqual(evidence.assess_provenance(self.row)["status"], "PASS")

    def stamp_fit(self):
        metadata = self.row.get("metadata") or {}
        job = {
            key: metadata.get(key)
            for key in (
                "m1",
                "phot_g_mean_mag",
                "parallax",
                "bp_rp",
                "sb1_period",
                "sb1_eccentricity",
                "sb1_t_periastron",
                "sb1_k1",
                "ipd_harmonic",
            )
        }
        job.update(
            source_id=self.row["source_id"],
            astro_path=self.row["astro_path"],
            rv_path=self.row.get("rv_path"),
            use_rv=True,
            check_triples=True,
            run_loto=True,
            criteria=VettingCriteria(),
        )
        self.row["fit_inputs"] = catalog._fit_inputs(job)
        self.row["data_signature"] = fingerprint(self.row["fit_inputs"])
        self.row["fit_result_sha256"] = fingerprint(self.fit.to_dict())
        self.row["posterior"] = {"status": "COMPLETE", "input_signature": posterior_signature(self.row)}

    def bind(self) -> None:
        self.row["verification"] = evidence.bind_verification(
            self.row, report().to_dict(), evidence.verification_snapshot(self.row), self.external
        )

    def test_reorder_preserves_mask_but_requires_current_file_hash(self) -> None:
        self.ccds.iloc[::-1].to_csv(self.path, index=False)
        changed = evidence.assess_provenance(self.row)
        self.assertTrue(changed["astrometry_mask_valid"])
        self.assertFalse(changed["verification_current"])
        self.assertEqual(changed["status"], "ERROR")
        self.stamp_fit()
        self.bind()
        self.assertEqual(evidence.assess_provenance(self.row)["status"], "PASS")

    def test_changed_likelihood_data_or_mask_fails_even_after_reverification(self) -> None:
        original = self.path.read_bytes()
        self.ccds.loc[0, "centroid_pos_al"] += 0.0001
        self.ccds.to_csv(self.path, index=False)
        self.bind()
        result = evidence.assess_provenance(self.row)
        self.assertFalse(result["astrometry_mask_valid"])
        self.assertEqual(result["status"], "ERROR")
        self.path.write_bytes(original)
        self.row["astrometry_mask"]["retained_rows"].reverse()
        self.bind()
        self.assertFalse(evidence.assess_provenance(self.row)["astrometry_mask_valid"])

    def test_file_identity_required_on_every_row(self) -> None:
        wrong = self.ccds.copy()
        wrong.loc[5, "source_id"] = 8
        for frame in (wrong, self.ccds.drop(columns="source_id")):
            frame.to_csv(self.path, index=False)
            self.bind()
            result = evidence.assess_provenance(self.row)
            self.assertTrue(result["astrometry_mask_valid"])
            self.assertEqual(result["status"], "ERROR")
            self.assertEqual(result["checks"][0]["status"], "ERROR")

    def test_joint_velocity_replacement_preserves_astrometry_but_invalidates_rv_mask(self) -> None:
        days = np.linspace(-135.0, 148.0, 24)
        rv_path = self.root / "7.epoch_rv.csv"
        fit = self.fit
        velocities = radial_velocity_model(
            days,
            fit.period,
            fit.eccentricity,
            fit.t_periastron,
            fit.parallax,
            fit.semi_major_axis,
            fit.inclination,
            fit.arg_periastron,
            12.0,
        )
        rv = pd.DataFrame(
            {
                "source_id": 7,
                "transit_id": 2**59 + np.arange(len(days)),
                "obs_time_rv": days + 7.5 * 365.25,
                "radial_velocity": velocities,
                "radial_velocity_error": 0.5,
                "rv_validity_flag": True,
            }
        )
        rv.to_csv(rv_path, index=False)
        joint = fit_joint_orbit(
            load_epoch_astrometry(self.path), load_epoch_rv(rv_path), min_period=52, max_period=62, top_k=2
        )
        self.row.update(**joint.to_dict(), mode="joint", rv_path=str(rv_path))
        self.stamp_fit()
        self.bind()
        self.assertEqual(evidence.assess_provenance(self.row)["status"], "PASS")
        rv.loc[1, "radial_velocity"] += 0.25
        rv.to_csv(rv_path, index=False)
        self.bind()
        result = evidence.assess_provenance(self.row)
        self.assertTrue(result["astrometry_mask_valid"])
        self.assertFalse(result["rv_mask_valid"])
        self.assertEqual(result["status"], "ERROR")

    def test_missing_raw_file_and_joint_input_fail_closed(self) -> None:
        joint = {**self.row, "mode": "joint", "rv_path": None}
        self.assertFalse(evidence.assess_provenance(joint)["rv_mask_valid"])
        self.path.unlink()
        result = evidence.assess_provenance(self.row)
        self.assertFalse(result["verification_current"])
        self.assertFalse(result["astrometry_mask_valid"])
        self.assertEqual(result["status"], "ERROR")

    def test_metadata_and_report_changes_invalidate_but_editorial_names_do_not(self) -> None:
        self.row.update(custom_name="Field sample", designation="FIELD-12")
        self.assertEqual(evidence.assess_provenance(self.row)["status"], "PASS")
        changed = deepcopy(self.row)
        changed["metadata"]["m1"] = 1.3
        self.assertFalse(evidence.assess_provenance(changed)["verification_current"])
        changed = deepcopy(self.row)
        changed["verification"]["checks"][0]["detail"] = "Revised"
        self.assertFalse(evidence.assess_provenance(changed)["verification_current"])

    def test_software_change_or_missing_report_prevents_reuse(self) -> None:
        revised = {**evidence.source_hashes(), "solvers/astrometry.py": "1" * 64}
        with patch.object(evidence, "source_hashes", return_value=revised):
            self.assertFalse(evidence.assess_provenance(self.row)["verification_current"])
        del self.row["verification"]
        missing = evidence.assess_provenance(self.row)
        self.assertFalse(missing["verification_current"])
        self.assertEqual(missing["status"], "ERROR")

    def test_report_integrity_includes_input_record_and_effective_class(self) -> None:
        changed = deepcopy(self.row)
        changed["verification"]["provenance"]["files"]["astro_path"] = "invalid"
        self.assertEqual(evidence.assess_provenance(changed)["status"], "ERROR")
        self.row["classification"] = "dark_compact_candidate"
        self.assertFalse(evidence.assess_provenance(self.row)["verification_current"])
        self.assertEqual(evidence.assess_provenance(self.row)["status"], "ERROR")

    def test_malformed_receipts_are_unusable_without_stopping_later_reviews(self) -> None:
        for path in (
            ("verification",),
            ("verification", "provenance"),
            ("verification", "provenance", "external_files"),
            ("verification", "provenance", "external_files", "catalogs"),
        ):
            with self.subTest(path=path):
                changed = deepcopy(self.row)
                parent = changed
                for key in path[:-1]:
                    parent = parent[key]
                parent[path[-1]] = ["malformed"]
                result = evidence.assess_provenance(changed)
                self.assertFalse(result["verification_current"])
                self.assertEqual(result["status"], "ERROR")

    def test_external_change_or_removal_of_provenance_cannot_reuse_report(self) -> None:
        self.cat.write_text('{"sources":{"7":{"blend_risk":"HIGH"}}}')
        self.assertFalse(evidence.assess_provenance(self.row)["verification_current"])
        del self.row["verification"]["provenance"]["external_files"]
        self.assertFalse(evidence.assess_provenance(self.row)["verification_current"])

    def test_mutation_during_verification_prevents_binding(self) -> None:
        before = evidence.verification_snapshot(self.row)
        self.cat.write_text("{}")
        with self.assertRaises(ValueError):
            evidence.bind_verification(self.row, report().to_dict(), before, self.external)
        self.path.write_bytes(self.path.read_bytes() + b"\n")
        with self.assertRaises(ValueError):
            evidence.bind_verification(self.row, report().to_dict(), before)

    def seed_catalog(self) -> catalog.DiscoveryCatalog:
        self.ccds.assign(source_id=8).to_csv(self.root / "8.epoch_astrometry.csv", index=False)
        db = catalog.DiscoveryCatalog(self.root / "catalog.db", self.root)
        self.assertEqual(db.ingest_directory("trial", self.root), 2)
        with db._connect() as conn:
            for sid in (7, 8):
                conn.execute(
                    """INSERT INTO fits(source_id,mode,passed,tier,result_json,reasons_json,
                        data_signature,fitted_at,verification_json)
                        VALUES(?,'astro',1,'GOLD',?,'[]','test','2026-12-12',?)""",
                    (sid, json.dumps(self.fit.to_dict()), json.dumps(report().to_dict())),
                )
        return db

    def test_missing_input_replaces_old_pass_and_does_not_block_other_sources(self) -> None:
        db = self.seed_catalog()
        self.path.unlink()
        with patch.object(catalog, "verify_discovery", return_value=report()) as verify:
            result = db.verify_all(catalogs_path=self.cat)
        verify.assert_called_once()
        self.assertEqual(result["verified"], 2)
        self.assertEqual(result["counts"], {"PASS": 1, "WARN": 0, "FAIL": 0, "ERROR": 1})
        bad = result["sources"]["7"]
        self.assertEqual(bad["overall_status"], "ERROR")
        self.assertEqual(bad["coverage_status"], "INCOMPLETE")
        self.assertEqual(bad["n_error"], 1)
        for key in ("n_pass", "n_warn", "n_fail", "n_tested", "n_unavailable", "n_not_applicable"):
            self.assertEqual(bad[key], 0)
        saved = {r["source_id"]: r for r in db.query_results()}
        self.assertEqual(saved[7]["verification"]["overall_status"], "ERROR")
        self.assertEqual(saved[7]["verification"]["checks"], [])
        self.assertTrue(evidence.assess_provenance(saved[8])["verification_current"])
        self.assertFalse(evidence.assess_provenance(saved[8])["posterior_current"])
        self.cat.unlink()
        self.assertEqual(evidence.assess_provenance(saved[8])["status"], "ERROR")

    def test_interruption_after_error_keeps_checkpoint_and_hides_exception_message(self) -> None:
        db = self.seed_catalog()
        first = db.query_results()[0]["source_id"]
        with (
            patch.object(catalog, "verify_discovery", side_effect=[ValueError("sensitive detail"), KeyboardInterrupt]),
            self.assertRaises(KeyboardInterrupt),
        ):
            db.verify_all()
        saved = {r["source_id"]: r["verification"] for r in db.query_results()}
        self.assertEqual(saved[first]["overall_status"], "ERROR")
        self.assertEqual(saved[first]["error_type"], "ValueError")
        self.assertNotIn("sensitive detail", json.dumps(saved[first]))
