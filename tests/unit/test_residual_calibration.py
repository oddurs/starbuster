"""Paired injection, eligibility and failure accounting for the two astrometric searches."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import numpy as np
import pandas as pd

from starnoodle import residual_calibration as rc


class TestBranchAccounting(unittest.TestCase):
    def test_union_does_not_double_count_known_alerts_on_failed_trials(self):
        rows = []
        for sid, (orbit, acceleration, residual) in enumerate(
            [
                ("pass", "ineligible", "pass"),
                ("pass", "ineligible", "error"),
                ("reject", "pass", "reject"),
                ("reject", "reject", "pass"),
                ("reject", "error", "pass"),
                ("error", "blocked", "blocked"),
                ("reject", "ineligible", "reject"),
            ]
        ):
            rows.append(
                {
                    "source_id": str(sid),
                    "orbit": {"status": orbit},
                    "acceleration": {"status": acceleration},
                    "residual": {"status": residual},
                }
            )
        result = rc._summarize_case("pure_jerk", rows)
        self.assertEqual(result["n_completed"], 4)
        self.assertEqual(result["n_any_alert"], 5)
        self.assertEqual(result["n_both_alert"], 1)
        self.assertEqual(result["n_residual_only_complete"], 1)
        self.assertEqual(result["n_incomplete_no_alert"], 1)
        self.assertEqual(result["n_possible_alerts"], 6)
        self.assertAlmostEqual(result["binomial_upper_95"], 0.95 ** (1 / 7))
        self.assertEqual(result["stages"]["acceleration"]["n_eligible"], 3)
        self.assertEqual(result["stages"]["acceleration"]["n_failed"], 1)
        self.assertEqual(result["stages"]["residual"]["n_completed"], 5)
        self.assertEqual(result["stages"]["residual"]["n_blocked"], 1)

    def test_residual_uses_fallback_only_after_it_passes(self):
        df = pd.DataFrame()
        primary = Mock(n_transits=20)
        alternative = Mock()
        for status in ("pass", "reject", "error"):

            def score(fit, status=status):
                return {"status": status if fit is alternative else "reject"}

            with (
                self.subTest(status=status),
                patch.object(rc, "fit_orbit", return_value=primary),
                patch.object(
                    rc,
                    "fit_orbit_with_acceleration",
                    return_value=alternative,
                    side_effect=RuntimeError() if status == "error" else None,
                ),
                patch.object(rc, "_score", side_effect=score),
                patch.object(rc, "screen_residual_orbit", return_value=(Mock(), 1)) as residual,
            ):
                outcome = rc._search(df)
                self.assertEqual(outcome["acceleration"]["status"], status)
                residual.assert_called_once_with(df, alternative if status == "pass" else primary)

    def test_nonfinite_residual_keeps_primary_verdict(self):
        with (
            patch.object(rc, "fit_orbit"),
            patch.object(rc, "_score", return_value={"status": "pass"}),
            patch.object(rc, "screen_residual_orbit", return_value=(Mock(), float("nan"))),
        ):
            row = rc._search(pd.DataFrame())
        self.assertEqual(row["orbit"]["status"], "pass")
        self.assertEqual(row["residual"]["status"], "error")

    def test_vetting_and_injection_matching_are_separate(self):
        outer = {"status": "pass", "period_days": 620, "a0_mas": 1.2}
        inner = {"status": "pass", "period_days": 115, "a0_mas": 0.22}
        rows = [
            {"source_id": 1, "orbit": outer, "acceleration": {"status": "ineligible"}, "residual": inner},
            {"source_id": 2, "orbit": inner, "acceleration": {"status": "ineligible"}, "residual": outer},
            {"source_id": 3, "orbit": outer, "acceleration": {"status": "ineligible"}, "residual": outer},
            {
                "source_id": 4,
                "orbit": dict(outer, status="reject"),
                "acceleration": {"status": "reject"},
                "residual": inner,
            },
        ]
        counts = rc._summarize_case("pair_115", rows)
        self.assertEqual(counts["n_both_alert"], 3)
        self.assertEqual(counts["n_both_recovered"], 2)
        self.assertEqual(counts["n_inner_after_rejection"], 1)
        self.assertFalse(rc._recovered(inner, 94.5, 0.22))
        self.assertFalse(rc._recovered(inner, 115, 1.2))

    def test_missing_and_duplicate_cadences_fail_closed(self):
        df = pd.DataFrame({"transit_id": range(9), "t": range(9), "theta": 0.5, "f_al": 0.1, "err": 0.1, "w": 0.0})
        with tempfile.TemporaryDirectory() as tmp, patch.object(rc, "load_epoch_astrometry", return_value=df):
            path = Path(tmp) / "123.epoch_astrometry.csv"
            path.touch()
            payload = rc.run_trials(Path(tmp), workers=1)
            self.assertEqual(len(payload["trials"]), 8)
            self.assertEqual(len({r["seed"] for r in payload["trials"] if r["case"] in rc.INNER_DAYS}), 1)
            summary = rc.summarize(payload)
            self.assertEqual(summary["scan_bias"]["n_possible_alerts"], 1)
            self.assertEqual(summary["scan_bias"]["stages"]["residual"]["n_blocked"], 1)
            self.assertEqual(summary["across_null_classes"]["n_possible_alerts"], 1)
            json.dumps(payload, allow_nan=False)
            payload["trials"][-1]["seed"] += 1
            with self.assertRaisesRegex(ValueError, "unpaired"):
                rc.summarize(payload)
            payload["trials"].pop()
            with self.assertRaises(ValueError):
                rc.summarize(payload)
            (Path(tmp) / "copy").mkdir()
            (Path(tmp) / "copy" / path.name).touch()
            with self.assertRaises(ValueError):
                rc.run_trials(Path(tmp), workers=1)

    def test_injections_reuse_noise_and_preserve_cadence(self):
        df = pd.DataFrame({"transit_id": range(10), "t": range(10), "theta": 0.5, "f_al": 0.1, "err": 0.1, "w": 0.0})
        delta = rc._simulate(df, "pair_115", 42).w - rc._simulate(df, "primary_only", 42).w
        expected = rc.design(df, 115.0, 0.1, 30.0)[:, 5:] @ np.array(rc.thiele_innes(0.22, 65, 200, 110))
        np.testing.assert_allclose(delta.values, expected)
        self.assertEqual(df.w.sum(), 0.0)
