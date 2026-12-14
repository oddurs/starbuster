"""Blocked astrometry refits, observation isolation and predictive score accounting."""

import json
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd

from starnoodle.solvers import validation
from starnoodle.solvers.astrometry import acceleration_columns, design, single_star_columns, transit_normal_points
from starnoodle.solvers.validation import validate_orbit_prediction


def sample(accel: bool) -> pd.DataFrame:
    rng = np.random.default_rng(37)
    n = 72
    days = np.sort(rng.uniform(-155, 155, n))
    days[24] = days[23]
    df = pd.DataFrame(
        {
            "t": days / 365.25,
            "theta": rng.uniform(-np.pi, np.pi, n),
            "f_al": rng.uniform(-1, 1, n),
            "transit_id": 2**59 + np.arange(n),
            "err": np.full(n, 0.03),
        }
    )
    base = acceleration_columns(df) if accel else single_star_columns(df)
    coef = [1.3, 2.1, 6.0, 3.0, 4.0] + ([12.0, -14.0] if accel else []) + [1.2, -0.3, -0.9, 1.8]
    df["w"] = design(df, 57.0, 0.25, 8.0, base=base) @ coef + rng.normal(0, 0.02, n)
    return df


SETTINGS = {"min_period": 25.0, "max_period": 120.0, "top_k": 2}


class PredictionTests(unittest.TestCase):
    def test_recover_both_models_and_rebuild_all_heldout_scores(self) -> None:
        for accel in (False, True):
            raw = sample(accel)
            result = validate_orbit_prediction(raw, acceleration=accel, **SETTINGS)
            self.assertEqual(result["status"], "PASS")
            self.assertFalse(result["promoted"])
            self.assertEqual(result["n_completed"], 3)
            self.assertEqual(result["n_transits"], 72)
            self.assertEqual(result["n_ccd"], 72)
            seen = []
            errors = {"orbit": [], "null": []}
            totals = {"orbit": 0.0, "null": 0.0}
            points = transit_normal_points(raw, None)
            for fold in result["folds"]:
                self.assertEqual(fold["status"], "scored")
                ids = fold["test_transit_ids"]
                seen.extend(ids)
                is_test = points.transit_id.astype(str).isin(ids)
                test = points.loc[is_test]
                train = points.loc[~is_test]
                self.assertEqual(len(test), fold["n_test"])
                self.assertEqual(fold["n_train"] + fold["n_test"], len(points))
                self.assertEqual(fold["orbit"]["k"], 15 if accel else 13)
                self.assertEqual(fold["null"]["k"], 8)
                self.assertAlmostEqual(fold["orbit"]["period_days"], 57.0, delta=0.1)
                self.assertGreater(fold["null"]["jitter_mas"], 0.5)
                for name in ("orbit", "null"):
                    model = fold[name]
                    matrix = acceleration_columns(test)
                    if name == "orbit":
                        matrix = design(
                            test,
                            model["period_days"],
                            model["eccentricity"],
                            model["t_periastron_days"],
                            base=matrix if accel else single_star_columns(test),
                        )
                    residual = test.w.values - matrix @ model["linear"]
                    pred_var = validation._laplace_predictive_variance(
                        train, test, model, accel if name == "orbit" else True
                    )
                    self.assertTrue(np.all(pred_var > 0.0))
                    var = test.err.values**2 + model["jitter_mas"] ** 2 + pred_var
                    score = float(np.sum(residual**2 / var + np.log(2 * np.pi * var)))
                    self.assertAlmostEqual(score, fold["scores"][name + "_neg2loglik"])
                    totals[name] += score
                    errors[name].extend(residual)
            self.assertEqual(seen, raw.transit_id.astype(str).tolist())
            self.assertEqual([f["n_test"] for f in result["folds"]], [25, 24, 23])
            pooled = result["pooled"]
            for name in ("orbit", "null"):
                self.assertAlmostEqual(pooled[name + "_rms_mas"], float(np.sqrt(np.mean(np.square(errors[name])))))
            self.assertAlmostEqual(pooled["delta_log_score"], (totals["null"] - totals["orbit"]) / 2)
            json.dumps(result, allow_nan=False)

    def test_mutated_test_ccd_changes_scores_but_not_its_training_fit(self) -> None:
        raw = sample(False)
        repeated = pd.concat([raw, raw.iloc[[0, 0]]], ignore_index=True)
        original = validate_orbit_prediction(repeated, **SETTINGS)
        repeated.loc[len(repeated) - 1, "w"] += 12.0
        changed = validate_orbit_prediction(repeated, **SETTINGS)
        self.assertNotEqual(original["input_sha256"], changed["input_sha256"])
        before, after = original["folds"][0], changed["folds"][0]
        self.assertEqual(before["train_sha256"], after["train_sha256"])
        self.assertNotEqual(before["test_sha256"], after["test_sha256"])
        self.assertEqual(before["orbit"], after["orbit"])
        self.assertEqual(before["null"], after["null"])
        # Re-clipping the outlying CCD would hide the held-out prediction error.
        self.assertGreater(after["scores"]["orbit_rms_mas"], 0.7)
        self.assertLess(before["scores"]["orbit_rms_mas"], 0.1)

    def test_failed_orbit_starts_and_incomplete_folds_stay_visible(self) -> None:
        real_fit = validation._fit_start

        def fail_some(train, base, start, config):
            if start is not None and train.t.min() > -0.25:
                raise RuntimeError("training orbit did not converge")
            return real_fit(train, base, start, config)

        with patch.object(validation, "_fit_start", side_effect=fail_some):
            result = validate_orbit_prediction(sample(False), **SETTINGS)
        self.assertEqual(result["status"], "ERROR")
        self.assertEqual(result["n_completed"], 2)
        self.assertEqual(result["n_failed_starts"], 2)
        self.assertEqual(result["n_failed_null_fits"], 0)
        self.assertEqual(result["folds"][0]["orbit"]["starts_converged"], 0)
        self.assertEqual(result["folds"][0]["status"], "error")
        self.assertIsNone(result["pooled"])
        self.assertFalse(result["promoted"])

    def test_insufficient_data_and_rank_deficiency_are_distinct(self) -> None:
        raw = sample(False)
        result = validate_orbit_prediction(raw.iloc[:15])
        self.assertEqual(result["status"], "UNAVAILABLE")
        self.assertEqual([f["status"] for f in result["folds"]], ["unavailable"] * 3)
        self.assertIsNone(result["pooled"])
        self.assertEqual(validate_orbit_prediction(raw.assign(t=0.0))["status"], "UNAVAILABLE")
        broken = validate_orbit_prediction(raw.assign(theta=0.0))
        self.assertEqual(broken["status"], "ERROR")
        self.assertEqual(broken["n_failed_null_fits"], 3)
        self.assertEqual(broken["n_completed"], 0)
        self.assertIsNone(broken["pooled"])

    def test_rule_requires_every_block_gain_and_lower_pooled_rms(self) -> None:
        raw = sample(False)
        for scores, rms, status in [
            ([1, 1, -2], 0.1, "FAIL"),
            ([1, 1, 0], 0.1, "WARN"),
            ([1, 2, 1], 1.1, "WARN"),
            ([1, 2, 1], 0.1, "PASS"),
        ]:
            blocks = [
                {
                    "orbit_neg2loglik": 10.0 - 2 * g,
                    "null_neg2loglik": 10.0,
                    "delta_log_score": g,
                    "orbit_rms_mas": rms,
                    "null_rms_mas": 1.0,
                }
                for g in scores
            ]
            with (
                patch.object(validation, "_scores", side_effect=blocks),
                patch.object(validation, "_fit_orbit", return_value={"starts_attempted": 2, "starts_converged": 1}),
            ):
                result = validate_orbit_prediction(raw, **SETTINGS)
            self.assertEqual(result["status"], status)
            self.assertEqual(result["n_failed_starts"], 3)
            self.assertEqual(result["pooled"]["worst_block_delta_log_score"], min(scores))

    def test_config_and_invalid_measurements(self) -> None:
        for kwargs in (
            {"n_folds": 1},
            {"min_period": 0},
            {"min_period": 50, "max_period": 50},
            {"max_period": np.inf},
            {"top_k": 0},
            {"max_nfev": 0},
            {"acceleration": "no"},
        ):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                validation.validate_prediction_config(**kwargs)
        for data in (
            sample(False).assign(w=np.nan),
            sample(False).assign(err=0),
            sample(False).drop(columns="transit_id"),
        ):
            self.assertEqual(validate_orbit_prediction(data)["status"], "ERROR")
