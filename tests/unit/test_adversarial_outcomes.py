"""Stress cases must retain their trial denominator after numerical failures."""

import unittest
from unittest.mock import patch

from starnoodle import verify
from starnoodle.verify import VerificationReport
from tests.unit.test_validation import sample


class StressOutcomes(unittest.TestCase):
    def test_failed_fit_does_not_hide_a_later_pass_or_count_a_warning_as_pass(self) -> None:
        df = sample(False)
        orbit = verify.fit_orbit(df, min_period=50, max_period=60, top_k=2)
        cases = {name: (df, name) for name in ("error", "warn", "pass", "reject")}
        reports = [
            VerificationReport("WARN", 0, 1, 0, []),
            VerificationReport("PASS", 1, 0, 0, []),
            VerificationReport("FAIL", 0, 0, 1, []),
        ]
        with (
            patch.object(verify, "generate_adversarial_datasets", return_value=cases),
            patch.object(verify, "fit_orbit", side_effect=[RuntimeError("private"), orbit, orbit, orbit]),
            patch.object(verify, "verify_discovery", side_effect=reports) as check,
        ):
            out = verify.run_adversarial_stress_test(df)
        self.assertEqual(check.call_count, 3)
        self.assertEqual([c["overall_status"] for c in out["cases"]], ["ERROR", "WARN", "PASS", "FAIL"])
        self.assertIsNone(out["cases"][0]["rejected"])
        self.assertEqual(out["cases"][0]["error_type"], "RuntimeError")
        self.assertNotIn("private", str(out))
        self.assertEqual(out["n_adversarial"], 4)
        self.assertEqual(out["n_completed"], 3)
        self.assertEqual(out["n_failed"], 1)
        self.assertEqual(out["n_passed"], 1)
        self.assertEqual(out["n_rejected"], 1)
        self.assertEqual(out["fp_pass_rate"], 0.3333)

    def test_empty_completed_denominator_is_unavailable(self) -> None:
        with patch.object(verify, "fit_orbit", side_effect=ValueError("bad fit")):
            out = verify.run_adversarial_stress_test(sample(False))
        self.assertEqual(out["n_failed"], 7)
        self.assertEqual(out["n_completed"], 0)
        self.assertEqual(out["n_rejected"], 0)
        self.assertEqual(out["n_passed"], 0)
        self.assertIsNone(out["fp_pass_rate"])

    def test_programming_error_propagates(self) -> None:
        with patch.object(verify, "fit_orbit", side_effect=KeyError("schema")), self.assertRaises(KeyError):
            verify.run_adversarial_stress_test(sample(False))
