"""Fixed-observation profile likelihood and sparse RV aliases."""

import json
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd

from starnoodle.solvers.astrometry import _restore_observations
from starnoodle.solvers.rv_modes import predict_rv_mode, search_rv_modes, validate_search_config


def daily_sample() -> pd.DataFrame:
    """Integer days make frequencies f and 1-f indistinguishable in the data."""
    rng = np.random.default_rng(88)
    days = np.sort(rng.choice(64, size=30, replace=False))
    return pd.DataFrame(
        {
            "t": days / 365.25,
            "rv": -2.1 + 4.2 * np.sin(days * 2 * np.pi / 2.64 + 0.4) + rng.normal(0, 0.3, len(days)),
            "rv_err": 0.2,
            "transit_id": 2**59 + days,
        }
    )


class RVModeTests(unittest.TestCase):
    def test_daily_aliases_and_followup_predictions(self) -> None:
        data = daily_sample()
        result = search_rv_modes(data, max_period=8, top_k=4, prediction_days=[0, 0.25, 20])
        self.assertEqual(result["status"], "scored")
        self.assertFalse(result["promoted"])
        self.assertEqual(len(result["trials"]), 4)
        a, b = result["modes"][:2]
        self.assertAlmostEqual(1 / a["period_days"] + 1 / b["period_days"], 1, places=6)
        self.assertAlmostEqual(max(a["period_days"], b["period_days"]), 2.64, places=2)
        self.assertEqual(a["delta_bic"], 0.0)
        self.assertLess(b["delta_bic"], 1e-5)
        self.assertLess(result["predictions"][0]["top_two_gap_kms"], 1e-4)
        self.assertGreater(result["predictions"][1]["top_two_gap_kms"], 5)
        self.assertLess(result["predictions"][2]["top_two_gap_kms"], 1e-4)
        for point in result["predictions"]:
            self.assertEqual(point["spread_kms"], np.ptp(point["rv_kms"]))
        json.dumps(result, allow_nan=False)

    def test_same_rows_and_normalized_likelihood_for_every_mode(self) -> None:
        df = daily_sample()
        df.loc[3, "rv"] += 10.0
        df["rv_err"] = np.linspace(0.1, 1.0, len(df))
        result = search_rv_modes(df, max_period=8, top_k=4)
        self.assertEqual(result["status"], "scored")
        self.assertEqual(result, search_rv_modes(df.iloc[::-1], max_period=8, top_k=4))
        self.assertEqual(result["n_rv"], len(df))
        kept = _restore_observations(df, result["rv_mask"], rv=True)
        self.assertCountEqual(kept.transit_id, df.transit_id)
        self.assertCountEqual(result["rv_mask"]["transit_ids"], df.transit_id.astype(str))
        for fit in [result["constant"], *result["modes"]]:
            if "period_days" in fit:
                pred = predict_rv_mode(fit, df.t.values * 365.25)
                self.assertLess(fit["phase"], 1.0)
                self.assertGreaterEqual(fit["phase"], 0.0)
                self.assertAlmostEqual(fit["phase"] * fit["period_days"], fit["t_periastron_days"])
                self.assertLessEqual(fit["eccentricity"], 0.98)
                self.assertTrue(1.5 <= fit["period_days"] <= 8.0)
                self.assertEqual(fit["k"], 7)
                self.assertAlmostEqual(fit["dbic_vs_const"], result["constant"]["bic"] - fit["bic"])
                self.assertAlmostEqual(fit["delta_bic"], fit["bic"] - result["modes"][0]["bic"])
            else:
                pred = fit["gamma_kms"]
                self.assertEqual(fit["k"], 2)
            var = df.rv_err.values**2 + fit["jitter_kms"] ** 2
            nll = float(np.sum((df.rv.values - pred) ** 2 / var + np.log(2 * np.pi * var)))
            self.assertAlmostEqual(nll, fit["neg2loglik"])
            self.assertAlmostEqual(nll + fit["k"] * np.log(len(df)), fit["bic"])

    def test_profiled_jitter_matches_homoscedastic_solution(self) -> None:
        df = daily_sample()
        result = search_rv_modes(df, max_period=8, top_k=1, prediction_days=[1])
        self.assertIsNone(result["predictions"][0]["top_two_gap_kms"])
        for fit in [result["constant"], result["modes"][0]]:
            pred = predict_rv_mode(fit, df.t.values * 365.25) if fit["k"] == 7 else fit["gamma_kms"]
            expected = np.sqrt(max(0.0, np.mean((df.rv.values - pred) ** 2) - 0.2**2))
            self.assertAlmostEqual(fit["jitter_kms"], expected, delta=1e-4)

    def test_zero_jitter_is_compared_and_reported_as_a_boundary(self) -> None:
        data = daily_sample().assign(rv_err=10.0)
        result = search_rv_modes(data, max_period=8, top_k=2)
        self.assertEqual(result["status"], "scored")
        for fit in [result["constant"], *result["modes"]]:
            self.assertIn("jitter", fit["active_bounds"])
            self.assertEqual(fit["jitter_kms"], 0.0)

    def test_rank_failures_are_retained_and_converged_duplicates_linked(self) -> None:
        starts = [(2.0, 0.1, 0.2), (2.64, 0.08, 0.1), (2.64, 0.08, 0.1)]
        with patch("starnoodle.solvers.rv_modes.rv_grid_search", return_value=starts):
            result = search_rv_modes(daily_sample(), max_period=8)
        self.assertEqual(result["status"], "scored")
        self.assertEqual(len(result["modes"]), 1)
        failed, first, repeat = result["trials"]
        self.assertEqual(failed["status"], "error")
        self.assertIn("rank deficient", failed["reason"])
        self.assertEqual(first["mode_index"], repeat["mode_index"])
        self.assertEqual(result["modes"][0]["trial_index"], 1)

    def test_incomplete_or_uninformative_search_has_no_scores(self) -> None:
        df = daily_sample()
        for case in [df.iloc[:7], df.assign(t=1.0), df.assign(rv=1.0)]:
            result = search_rv_modes(case)
            self.assertEqual(result["status"], "excluded")
            self.assertFalse(result["modes"])
        result = search_rv_modes(df, max_nfev=1)
        self.assertEqual(result["status"], "error")
        self.assertFalse(result["modes"])
        self.assertFalse(result["promoted"])

    def test_recorded_config_replays_and_invalid_inputs_fail(self) -> None:
        config = validate_search_config()
        self.assertEqual(validate_search_config(**config), json.loads(json.dumps(config, allow_nan=False)))
        for kwargs in [
            {"min_period": 0},
            {"max_period": 1},
            {"max_period": np.inf},
            {"top_k": False},
            {"top_k": 1.2},
            {"max_nfev": -1},
            {"prediction_days": [np.nan]},
            {"prediction_days": [[2]]},
        ]:
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                validate_search_config(**kwargs)
        df = daily_sample()
        for case in [df.drop(columns="rv"), df.assign(rv=np.nan), df.assign(t=np.inf), df.assign(rv_err=0)]:
            with self.assertRaises(ValueError):
                search_rv_modes(case)
