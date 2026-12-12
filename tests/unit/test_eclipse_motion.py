"""Regression tests for eclipse shapes, flux cancellation and withheld rows."""

import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd

from starnoodle.solvers.eclipse import (
    MODEL_COMPONENTS,
    EclipseLightCurve,
    _fit_motion,
    chronological_folds,
    compare_eclipse_motion,
    vim_multiplier,
)


def catalog_model(name="TWOGAUSSIANS"):
    return {
        "model_type": name,
        "frequency": 0.5,
        "reference_time": 2739.375,
        "geom_model_reference_level": 12.0,
        "geom_model_gaussian1_phase": 0.97,
        "geom_model_gaussian1_sigma": 0.04,
        "geom_model_gaussian1_depth": 0.4,
        "geom_model_gaussian2_phase": 0.43,
        "geom_model_gaussian2_sigma": 0.13,
        "geom_model_gaussian2_depth": 0.1,
        "geom_model_cosine_half_period_amplitude": 0.2,
        "geom_model_cosine_half_period_phase": 0.43 if name.endswith("ECLIPSE2") else 0.97,
    }


class EclipseTests(unittest.TestCase):
    def test_all_six_shapes_match_direct_catalog_equations(self):
        phase = np.linspace(0, 1, 501, endpoint=False)
        for name, (count, has_cosine) in MODEL_COMPONENTS.items():
            row = catalog_model(name)
            model = EclipseLightCurve.from_catalog(row)
            expected = np.full(len(phase), 12.0)
            for j in range(1, count + 1):
                for k in range(-2, 3):
                    expected += row[f"geom_model_gaussian{j}_depth"] * np.exp(
                        -((phase - row[f"geom_model_gaussian{j}_phase"] - k) ** 2)
                        / (2 * row[f"geom_model_gaussian{j}_sigma"] ** 2)
                    )
            if has_cosine:
                expected += 0.2 * np.cos(4 * np.pi * (phase - row["geom_model_cosine_half_period_phase"]))
            np.testing.assert_allclose(model.magnitude_at_phase(phase), expected, atol=1e-13)
            np.testing.assert_allclose(model.magnitude_at_phase(phase + 7), expected, atol=1e-13)
            np.testing.assert_allclose(
                model.relative_flux(2739.375 + phase / 0.5), 10 ** (-0.4 * (expected - 12)), atol=1e-12
            )

    def test_missing_components_are_not_invented(self):
        row = catalog_model("ONEGAUSSIAN")
        for key in list(row):
            if "gaussian2" in key or "cosine" in key:
                row[key] = None
        model = EclipseLightCurve.from_catalog(row)
        self.assertEqual(len(model.gaussians), 1)
        self.assertEqual(model.cosine_amplitude, 0)
        row["model_type"] = "TWOGAUSSIANS"
        with self.assertRaises(ValueError):
            EclipseLightCurve.from_catalog(row)

    def test_invalid_required_values_fail(self):
        for key, value in (
            ("frequency", 0),
            ("geom_model_gaussian1_sigma", -0.1),
            ("geom_model_gaussian1_depth", float("nan")),
            ("model_type", "UNKNOWN"),
        ):
            row = catalog_model()
            row[key] = value
            with self.assertRaises(ValueError):
                EclipseLightCurve.from_catalog(row)

    def test_unnormalized_motion_survives_cancellation(self):
        flux = np.array([1.0, 0.8, 0.5])
        np.testing.assert_allclose(vim_multiplier(flux, 1), [0, -0.25, -1])
        q = 0.7
        normalized = vim_multiplier(flux, q) / (1 - q)
        np.testing.assert_allclose(normalized, 1 + q / (q - 1) * (1 / flux - 1))
        with self.assertRaises(ValueError):
            vim_multiplier(np.array([0.0]), 1)

    def test_simultaneous_measurements_stay_together(self):
        times = np.array([4, 1, 3, 1, 2, 5, 4, 6], dtype=float)
        folds = chronological_folds(times, 3)
        self.assertEqual(sorted(np.concatenate(folds).tolist()), list(range(len(times))))
        self.assertTrue(any(1 in f and 3 in f for f in folds))
        self.assertTrue(any(0 in f and 6 in f for f in folds))
        self.assertLess(times[folds[0]].max(), times[folds[1]].min())

    def test_variability_only_in_heldout_rows_cannot_identify_motion(self):
        n = 60
        data = pd.DataFrame(
            {
                "t": np.arange(n) / 10,
                "theta": np.arange(n),
                "f_al": np.sin(np.arange(n)),
                "w": np.zeros(n),
                "err": np.full(n, 0.1),
            }
        )
        flux = np.ones(n)
        flux[-10:] = 0.5
        with self.assertRaisesRegex(ValueError, "unidentifiable"):
            _fit_motion(data, flux, "moving", np.arange(n - 10), [(620, 0.2, 0.1)], (100, 10000), 20)

    def test_each_holdout_is_disjoint_and_errors_are_retained(self):
        n = 60
        points = pd.DataFrame(
            {
                "t": np.linspace(-2, 2, n),
                "theta": np.linspace(0, 6, n),
                "f_al": np.zeros(n),
                "w": np.arange(n) / 10,
                "err": np.full(n, 0.1),
            }
        )
        training = []

        def fake_fit(data, flux, model, train, starts, bounds, budget):
            training.append(set(train))
            if model == "static" and len(train) < n:
                raise RuntimeError("failed fold")
            return {"jitter_mas": 0.1}, np.zeros(n)

        with patch("starnoodle.solvers.eclipse._fit_motion", side_effect=fake_fit):
            result = compare_eclipse_motion(
                points,
                EclipseLightCurve.from_catalog(catalog_model()),
                starts=[(620, 0.2, 0.1)],
                models=["orbit", "static"],
            )
        self.assertEqual(result["status"], "error")
        self.assertFalse(result["promoted"])
        orbit = result["models"]["orbit"]
        self.assertEqual(orbit["status"], "scored")
        for train, fold in zip(training[1:6], orbit["folds"], strict=True):
            self.assertFalse(train.intersection(fold["test_rows"]))
            self.assertEqual(len(train) + len(fold["test_rows"]), n)
        self.assertEqual(len(result["models"]["static"]["folds"]), 5)
        self.assertNotIn("pooled_rms_mas", result["models"]["static"])


if __name__ == "__main__":
    unittest.main()
