"""Replay known and ambiguous residuals on the original, optional development cadences."""

from __future__ import annotations

import unittest
from pathlib import Path

from starnoodle.residual_calibration import _score, _search
from starnoodle.solvers.astrometry import fit_orbit_with_acceleration, screen_residual_orbit
from starnoodle.solvers.radial_velocity import fit_joint_orbit
from starnoodle.sources.datalink import load_epoch_astrometry, load_epoch_rv

SB1 = Path("data/raw/hunt_sb1_compact/6071009669625828224.epoch_astrometry.csv")
AMBIGUOUS = Path("data/raw/hunt_unmodeled_rv_astro/2077494755035436416.epoch_astrometry.csv")
RV = AMBIGUOUS.with_name("2077494755035436416.epoch_rv.csv")


class TestResidualControls(unittest.TestCase):
    @unittest.skipUnless(SB1.exists(), "requires local Gaia DR4 data/raw cache")
    def test_known_sb1_after_rejected_primary(self):
        outcome = _search(load_epoch_astrometry(SB1))
        self.assertEqual(outcome["orbit"]["status"], "reject")
        self.assertEqual(outcome["acceleration"]["status"], "reject")
        residual = outcome["residual"]
        self.assertEqual(residual["status"], "pass")
        self.assertAlmostEqual(residual["period_days"], 50.293, places=2)

    @unittest.skipUnless(AMBIGUOUS.exists() and RV.exists(), "requires local Gaia DR4 data/raw cache")
    def test_near_precession_multiple_after_rejected_joint_fit(self):
        df = load_epoch_astrometry(AMBIGUOUS)
        primary = fit_joint_orbit(df, load_epoch_rv(RV))
        self.assertEqual(_score(primary)["status"], "reject")
        self.assertEqual(_score(fit_orbit_with_acceleration(df, orbit12=primary))["status"], "reject")
        secondary, _ = screen_residual_orbit(df, primary)
        residual = _score(secondary)
        self.assertEqual(residual["status"], "pass")
        self.assertAlmostEqual(residual["period_days"], 94.406, places=2)
        self.assertAlmostEqual(residual["distance_to_94_5_days"], 0.094, places=2)
