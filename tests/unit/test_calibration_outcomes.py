"""Failure accounting and publication limits for the astrometric calibration."""

import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pandas as pd

from starnoodle import benchmark
from starnoodle.export import render_methods_summary, render_rnaas_manuscript


class CalibrationOutcomes(unittest.TestCase):
    def test_failed_orbit_and_failed_fallback_are_unresolved(self):
        # One null of each class, followed by two injections at a single grid point.
        df = pd.DataFrame({"transit_id": range(15), "t": range(15), "theta": 0.5, "f_al": 0.1, "err": 0.1, "w": 0.0})
        reject = SimpleNamespace(n_transits=15)
        short = SimpleNamespace(n_transits=14)
        success = SimpleNamespace(period=30.0, semi_major_axis=0.3)
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(benchmark, "load_epoch_astrometry", return_value=df),
            patch.object(benchmark, "run_benchmark_validation", return_value=[]),
            patch.object(benchmark, "run_adversarial_stress_test", return_value={}),
            patch.object(
                benchmark, "fit_orbit", side_effect=[RuntimeError(), reject, reject, short, ValueError(), success]
            ),
            patch.object(benchmark, "fit_orbit_with_acceleration", side_effect=[ValueError(), success]),
            patch.object(benchmark, "vet_orbit", side_effect=lambda res, criteria: (res is success, ())),
        ):
            (Path(tmp) / "1457486023639239296.epoch_astrometry.csv").touch()
            dest = Path(tmp) / "calibration.json"
            payload = benchmark.run_calibration(
                raw_dir=tmp,
                workers=1,
                n_null_per_class=1,
                n_inj_seeds=2,
                periods=(30.0,),
                eccs=(0.1,),
                snrs=(3.0,),
                out_path=dest,
            )
            self.assertEqual(json.loads(dest.read_text()), payload)
        far = payload["far"]
        self.assertEqual(far["n_null"], 4)
        self.assertEqual(far["n_completed"], 2)
        self.assertEqual(far["n_false_positives"], 1)
        self.assertEqual(far["n_possible_alerts"], 3)
        self.assertEqual(far["empirical_far"], 0.5)
        self.assertAlmostEqual(far["far_upper_95cl"], 0.95**0.25)
        self.assertEqual(far["acceleration_fallback"], {"n_eligible": 2, "n_completed": 1, "n_false_positives": 1})
        self.assertEqual([f["stage"] for f in far["failures"]], ["orbit", "acceleration"])
        failed = far["by_class"]["single_high_jitter"]
        self.assertIsNone(failed["empirical_far"])
        self.assertEqual(failed["far_upper_95cl"], 1)
        comp = payload["completeness"]
        for group in (comp, comp["cells"][0]):
            self.assertEqual(group["n_eligible"], 2)
            self.assertEqual(group["n_completed"], 1)
            self.assertEqual(group["n_failed"], 1)
            self.assertEqual(group["n_recovered"], 1)
        self.assertEqual(comp["overall"], 0.5)
        self.assertEqual(comp["cells"][0]["completeness"], 0.5)
        for text in (render_methods_summary([], payload), render_rnaas_manuscript([], [], calibration=payload)):
            self.assertIn("2 completed and 2 failed", text)
            self.assertIn("Counting failed fits as possible alerts", text)
            self.assertIn("exclude residual", text)
            self.assertIn("1/2 injections", text)

    def test_zero_alert_bound_requires_trials(self):
        self.assertIsNone(benchmark._null_summary([])["far_upper_95cl"])
        self.assertIsNone(benchmark._null_summary([])["empirical_far"])
        clean = benchmark._null_summary([{"passed": False}] * 40)
        self.assertAlmostEqual(clean["far_upper_95cl"], 1 - 0.05 ** (1 / 40))

    def test_no_invented_calibration_or_legacy_failure_bound(self):
        legacy = {
            "far": {"n_null": 40, "n_false_positives": 0, "far_upper_95cl": 0.07216},
            "benchmarks": [{"max_pull_sigma": None}],
        }
        for cal in (None, legacy):
            for text in (render_methods_summary([], cal), render_rnaas_manuscript([], [], calibration=cal)):
                self.assertNotIn("7.2", text)
                self.assertNotIn("0.85\\sigma", text)
                if cal:
                    self.assertIn("Fit completion counts are unavailable", text)
                    self.assertIn("0/1 fitted benchmarks", text)
                else:
                    self.assertNotIn("synthetic null trials", text)
