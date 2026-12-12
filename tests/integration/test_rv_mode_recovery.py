"""Known and ambiguous orbital alternatives without seeding the search from the answer."""

import json
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

from starnoodle import rv_calibration as cal
from starnoodle.solvers.rv_modes import search_rv_modes

PLAN = json.loads(Path("results/rv-modes-2026-12-12/calibration-plan.json").read_text())
TARGET = next(c for c in PLAN["cadences"] if c["source_id"] == cal.CONTROL)
RV_FILE = Path("data/raw") / TARGET["file"]


class TestRVModeRecovery(unittest.TestCase):
    def test_matched_injection_search(self):
        rng = np.random.default_rng(7352)
        df = pd.DataFrame(
            {"t": np.sort(rng.uniform(-2, 2, size=45)), "rv": 0.0, "rv_err": 0.8, "transit_id": range(45)}
        )
        settings = {"seed": 42, "period_days": 93.64, "eccentricity": 0.0}
        truth, frames = cal._simulate(df, settings, PLAN)
        # An independent circular velocity formula checks the scale and angle convention.
        phase = (df.t.values * 365.25 - truth["t_peri_days"]) * 2 * np.pi / settings["period_days"]
        expected = 4.8 * np.cos(phase + np.radians(truth["omega_deg"]))
        np.testing.assert_allclose(frames["signal"].rv.values - frames["constant"].rv.values, expected, atol=1e-12)
        self.assertEqual(len(frames["sparse"]), 9)
        self.assertEqual(np.count_nonzero(frames["outlier"].rv.values != frames["signal"].rv.values), 1)
        result = cal._trial(("fixture", "signal", frames["signal"], truth, PLAN))
        self.assertEqual(result["joint_rank"], 1)
        self.assertEqual(result["rv_mask"]["n_input"], 45)
        self.assertFalse(result["promoted"])

    def test_accounting_preserves_partial_and_failed_searches(self):
        plan = {"cases": ["constant"], "cadences": [{"source_id": str(i)} for i in range(3)]}
        rows = [
            {
                "source_id": "0",
                "case": "constant",
                "status": "scored",
                "modes": [{"dbic_vs_const": -2.0}],
                "trials": [{"status": "error"}, {"status": "converged"}],
            },
            {"source_id": "1", "case": "constant", "status": "error", "trials": [{"status": "error"}]},
            {"source_id": "2", "case": "constant", "status": "excluded", "trials": []},
        ]
        s = cal.summarize(rows, plan)["constant"]
        self.assertEqual((s["n_attempted"], s["n_scored"], s["n_error"], s["n_excluded"]), (3, 1, 1, 1))
        self.assertEqual((s["n_local_starts"], s["n_failed_starts"], s["n_scored_with_failed_starts"]), (3, 2, 1))
        with self.assertRaises(ValueError):
            cal.summarize(rows[:-1], plan)
        with self.assertRaises(ValueError):
            cal.summarize([rows[0], rows[0], rows[2]], plan)

    @unittest.skipUnless(RV_FILE.is_file(), "requires local Gaia DR4 epoch RV cache")
    def test_blend_filtered_tyc3143_has_two_close_competitors(self):
        df, raw = cal._load(RV_FILE, cal.CONTROL)
        subsets = cal._control_subsets(df, raw)
        self.assertEqual(
            {key: len(f) for key, f in subsets.items()},
            {"valid": 27, "exclude_56": 21, "exclude_55_56": 20, "strict": 19},
        )
        clean = subsets["exclude_55_56"]
        fit = search_rv_modes(clean, **PLAN["search"])
        self.assertEqual(set(fit["rv_mask"]["transit_ids"]), set(clean.transit_id.astype(str)))
        first, second = fit["modes"][:2]
        self.assertAlmostEqual(first["period_days"], 93.63987, places=3)
        self.assertAlmostEqual(second["period_days"], 8.044325, places=4)
        self.assertAlmostEqual(second["delta_bic"], 0.17455, places=3)
        self.assertFalse(fit["promoted"])
