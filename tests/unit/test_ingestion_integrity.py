"""Cross-release identity, service completeness and raw measurement integrity."""

import hashlib
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import pandas as pd

from starnoodle import gaia, hunt
from starnoodle.sources import datalink, gaia_tap, multiwavelength, simbad, verify_catalogs
from starnoodle.sources.http import GaiaServiceError
from tests.unit.test_sources import _astro_csv


def archive(*members):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as bundle:
        for name, content in members:
            bundle.writestr(name, content)
    return data.getvalue()


class EpochIntegrityTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.path = self.root / "12.epoch_astrometry.csv"
        self.name = "EPOCH_ASTROMETRY-Gaia DR4 12.csv"

    def test_bad_bundle_never_overwrites_cached_observations(self):
        self.path.write_text(_astro_csv(12))
        for name, body in (
            (self.name.replace(" 12.", " 123."), _astro_csv(123)),
            (self.name.replace("DR4", "DR3"), _astro_csv(12)),
            (self.name, "source_id,transit_id\n12,1\n"),
            (self.name, _astro_csv(12) + "13,43,236682000000000000,0,90,0.5,1.2,0.1,false\n"),
        ):
            with self.subTest(name=name), patch.object(datalink, "http_fetch", return_value=archive((name, body))):
                with self.assertRaises(GaiaServiceError):
                    gaia.fetch_epoch_astrometry(12, dest_dir=self.root, overwrite=True)
                self.assertEqual(self.path.read_text(), _astro_csv(12))

    def test_overlapping_ids_pair_exactly_and_receipt_detects_subsequent_edit(self):
        raw = archive((self.name.replace(" 12.", " 123."), _astro_csv(123)), (self.name, _astro_csv(12)))
        with patch.object(datalink, "http_fetch", return_value=raw):
            products = gaia.fetch_epoch_astrometry_batch([12, 123], dest_dir=self.root, chunk_size=2)
        for sid, path in products.items():
            self.assertEqual(path.read_text(), _astro_csv(sid))
            receipt = json.loads(path.with_suffix(".csv.json").read_text())
            self.assertEqual(receipt["source_id"], str(sid))
            self.assertEqual(receipt["sha256"], hashlib.sha256(path.read_bytes()).hexdigest())
            self.assertEqual(receipt["release"], "Gaia DR4")
        self.path.write_text(_astro_csv(12).replace("1.2,", "1.3,"))
        with self.assertRaises(GaiaServiceError):
            gaia.fetch_epoch_astrometry(12, dest_dir=self.root)

        with self.assertRaises(ValueError):
            gaia.load_epoch_astrometry(self.path)

    def test_wrong_id_in_existing_cache_or_hunt_cannot_enter_fit(self):
        self.path.write_text(_astro_csv(123))
        with self.assertRaises(GaiaServiceError):
            gaia.fetch_epoch_astrometry(12, dest_dir=self.root)
        with self.assertRaises(ValueError):
            gaia.load_epoch_astrometry(12, raw_dir=self.root)
        with patch.object(hunt, "fit_orbit") as fit:
            (candidate,) = hunt.hunt_directory(self.root)
            fit.assert_not_called()
            self.assertFalse(candidate.passed)

    def test_packed_arrays_of_unequal_lengths_do_not_truncate(self):
        self.path.write_text(_astro_csv(12).replace("236682000000000000", '"(236682000000000000,236682004000000000)"'))
        for flags in (True, False):
            with self.assertRaises(ValueError):
                gaia.load_epoch_astrometry(self.path, include_flags=flags)

    def test_large_transit_id_and_invalid_geometry(self):
        self.path.write_text(_astro_csv(12).replace(",42,", ",9007199254740993,"))
        self.assertEqual(gaia.load_epoch_astrometry(self.path).transit_id.iloc[0], 9007199254740993)
        for old, new in (
            (",42,", ",4.2e1,"),
            (",42,", ",9223372036854775808,"),
            ("true", "invalid"),
            (",90,", ",NaN,"),
            (",0.5,", ",NaN,"),
        ):
            self.path.write_text(_astro_csv(12).replace(old, new))
            with self.assertRaises(ValueError):
                gaia.load_epoch_astrometry(self.path)

    def test_invalid_manifest_and_duplicate_rows_fail(self):
        manifest = self.root / "manifest.csv"
        for raw in ("1.1e18,1", "12,1\n12,2", "9007199254740993,1\n,3"):
            manifest.write_text("source_id,m1\n" + raw + "\n")
            with self.assertRaises(ValueError):
                hunt.hunt_directory(self.root, manifest=manifest)


class CatalogIntegrityTests(unittest.TestCase):
    def test_tap_preserves_ids_and_rejects_missing_lossy_and_error_replies(self):
        self.assertEqual(gaia_tap.parse_tap_csv(b"source_id\n9007199254740993\n").iloc[0, 0], 9007199254740993)
        for payload in (b"", b"<VOTABLE>error</VOTABLE>", b"source_id\n9.007e15\n", b"source_id,x\n,1\n"):
            with self.assertRaises(GaiaServiceError):
                gaia_tap.parse_tap_csv(payload)
        with self.assertRaises(ValueError):
            gaia.verify_unmodeled_batch([float(2**55)])

    def test_wrong_source_or_missing_solution_type_is_incomplete(self):
        for frame in (pd.DataFrame({"source_id": [11], "solution_type": ["SB1"]}), pd.DataFrame({"source_id": [12]})):
            with patch.object(gaia, "tap_query", return_value=frame):
                status = verify_catalogs.fetch_full_nss_status([12])[12]
                self.assertEqual(status["publication_status"], "UNKNOWN")
                self.assertEqual(status["coverage_status"], "INCOMPLETE")

    def test_sb2_or_nonlinear_signal_does_not_establish_sb1(self):
        for table in ("nss_two_body_orbit", "nss_non_linear_spectro"):

            def query(sql, table=table, **kwargs):
                if table in sql:
                    return pd.DataFrame({"source_id": [12], "solution_type": ["SB2"]})
                return pd.DataFrame(columns=["source_id", "solution_type"])

            with patch.object(gaia, "tap_query", side_effect=query):
                self.assertEqual(verify_catalogs.fetch_full_nss_status([12])[12]["publication_status"], "KNOWN_NSS")

    def test_missing_target_in_neighbor_cone_cannot_give_clean_result(self):
        with (
            patch.object(
                gaia, "tap_query", return_value=pd.DataFrame(columns=["source_id", "ra", "dec", "phot_g_mean_mag"])
            ),
            self.assertRaises(GaiaServiceError),
        ):
            verify_catalogs.fetch_nearby_neighbors([(12, 10, 20)])

    def test_other_release_identifier_is_not_a_dr4_crossmatch(self):
        reply = pd.DataFrame({"query_id": ["Gaia DR3 12"], "main_id": ["Other"], "otype_txt": ["SB*"]})
        with patch.object(gaia, "_simbad_tap_query", return_value=reply) as tap:
            record = simbad.crossmatch_simbad_batch([12])[12]
        self.assertIsNone(record["main_id"])
        self.assertIn("Gaia DR4 12", tap.call_args.args[0])
        self.assertNotIn("Gaia DR3", tap.call_args.args[0])

    def test_vizier_requires_catalog_and_separation_units_and_keeps_exact_match_first(self):
        payload = "#Name: II/246/out\n_r\tKmag\narcsec\tmag\n---\t----\n1.20\t15\n0.00\t13\n"
        with patch.object(multiwavelength, "http_fetch", return_value=payload.encode()):
            rows = multiwavelength.query_vizier_cone("II/246/out", 1, 2)
            self.assertEqual(rows[0]["Kmag"], "13")
        for bad in ("<html>timeout", payload.replace("arcsec", "arcmin"), payload.replace("II/246/out", "wrong")):
            with patch.object(multiwavelength, "http_fetch", return_value=bad.encode()):
                summary = multiwavelength.fetch_multiwavelength_batch([(12, 1, 2)], catalogs=["tmass"])[12]
                self.assertIn("tmass", summary["errors"])

    def test_failed_slice_cannot_masquerade_as_empty_survey(self):
        def query(sql, **kwargs):
            if "BETWEEN 1 AND 2" in sql or "source_id >= 1 " in sql:
                raise GaiaServiceError("unavailable")
            return pd.DataFrame(columns=["source_id"])

        with patch.object(gaia, "tap_query", side_effect=query), self.assertRaises(GaiaServiceError):
            gaia.query_unmodeled_candidates(source_id_ranges=[(1, 2), (3, 4)])
