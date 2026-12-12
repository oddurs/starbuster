"""Synthetic held-out recovery at complete photocentre cancellation."""

import unittest

import numpy as np
import pandas as pd

from starnoodle.solvers.astrometry import design
from starnoodle.solvers.eclipse import EclipseLightCurve, compare_eclipse_motion, vim_multiplier
from tests.unit.test_eclipse_motion import catalog_model


class EclipseRecoveryTests(unittest.TestCase):
    def test_cancellation_model_predicts_withheld_transits(self):
        rng = np.random.default_rng(1907)
        t = np.sort(rng.uniform(-2.5, 2.5, 120))
        points = pd.DataFrame(
            {
                "t": t,
                "theta": rng.uniform(0, 2 * np.pi, len(t)),
                "f_al": rng.uniform(-1, 1, len(t)),
                "err": np.full(len(t), 0.005),
            }
        )
        light = EclipseLightCurve.from_catalog(catalog_model())
        flux = light.relative_flux((t + 7.5) * 365.25)
        matrix = design(points, 620, 0.25, 62)
        matrix[:, 5:] *= vim_multiplier(flux, 1)[:, None]
        points["w"] = matrix @ np.array([0.2, -0.5, 1.7, 0.05, -0.02, 0.8, 0.4, -0.6, 0.3]) + rng.normal(
            0, 0.005, len(t)
        )
        result = compare_eclipse_motion(
            points,
            light,
            starts=[(620, 0.25, 0.1)],
            period_bounds=(300, 1200),
            models=["moving"],
            n_folds=3,
            max_nfev=200,
        )
        self.assertEqual(result["status"], "scored")
        moving = result["models"]["moving"]
        self.assertLess(moving["pooled_rms_mas"], 0.012)
        self.assertLess(abs(moving["all"]["cms_over_reference_flux"] - 1), 0.05)
        self.assertFalse(result["promoted"])


if __name__ == "__main__":
    unittest.main()
