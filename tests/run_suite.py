"""Run the science checks from the project root, reporting every omitted test."""

import argparse
import unittest
from pathlib import Path

# Only local archive fixtures are optional on a clean checkout.
ARCHIVE_REASONS = {
    "requires local Gaia DR4 data/raw cache",
    "requires local Gaia DR4 epoch RV cache",
    "requires local data/discoveries.db cache",
}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--require-archive", action="store_true")
    args = parser.parse_args()
    # Discovery alone silently ignores absent fixture modules.
    for required in (
        "integration/test_benchmarks_and_catalog.py",
        "integration/test_eclipse_recovery.py",
        "integration/test_orbit_recovery.py",
        "integration/test_residual_calibration.py",
        "integration/test_rv_mode_recovery.py",
        "unit/test_academic_numerics.py",
        "unit/test_academic_publication.py",
        "unit/test_adversarial_outcomes.py",
        "unit/test_agent_workflow.py",
        "unit/test_broadened_scope.py",
        "unit/test_calibration_outcomes.py",
        "unit/test_catalog_revisions.py",
        "unit/test_catalog_unit.py",
        "unit/test_designations.py",
        "unit/test_draft_export.py",
        "unit/test_eclipse_catalog.py",
        "unit/test_eclipse_motion.py",
        "unit/test_engine_hardening.py",
        "unit/test_evidence_coverage.py",
        "unit/test_evidence_provenance.py",
        "unit/test_execution_integrity.py",
        "unit/test_ingestion_integrity.py",
        "unit/test_literature.py",
        "unit/test_multiwavelength_and_daemon.py",
        "unit/test_paper_evidence.py",
        "unit/test_posterior_support.py",
        "unit/test_prior_catalogs.py",
        "unit/test_psycho_hardening.py",
        "unit/test_publishability_solvers.py",
        "unit/test_qualification.py",
        "unit/test_residual_calibration.py",
        "unit/test_rv_mode_catalog.py",
        "unit/test_rv_modes.py",
        "unit/test_scholarly.py",
        "unit/test_scholarly_entrypoints.py",
        "unit/test_solver_hardening.py",
        "unit/test_solvers_and_plots.py",
        "unit/test_sources.py",
        "unit/test_submission_bundle.py",
        "unit/test_validation.py",
        "unit/test_verification_pipeline.py",
        "unit/test_verify_engine.py",
        "unit/test_writer.py",
        "unit/test_writer_entrypoints.py",
        "test_fit_orbit.py",
    ):
        if not (Path("tests") / required).is_file():
            parser.error(f"Missing required science module: {required}")
    suite = unittest.defaultTestLoader.discover("tests")
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    skipped = len(result.skipped)
    print(f"Discovered {result.testsRun}, executed {result.testsRun - skipped}, skipped {skipped}.")
    for test, reason in result.skipped:
        if args.require_archive or reason not in ARCHIVE_REASONS:
            print(f"Required test skipped: {test} ({reason})")
            return 1
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    raise SystemExit(main())
