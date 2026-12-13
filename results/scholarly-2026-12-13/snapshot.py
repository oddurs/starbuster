"""Seal the completed review. Run from the repository root with a private run path."""

import json
import shutil
import sys
from pathlib import Path

from validate import ROOT, files, require, validate

from starnoodle.integrity import software_manifest


def save(name, value):
    (ROOT / name).write_text(json.dumps(value, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    require(not (ROOT / "manifest.json").exists(), "Snapshot already sealed")
    run = Path(sys.argv[1])
    catalog = json.loads(Path("results/discoveries.json").read_bytes())
    pipeline = json.loads(Path("results/verification-pipeline.json").read_bytes())
    reviews = {r["source_id"]: r for r in pipeline["rows"]}
    basis = {}
    for row in catalog["discoveries"] + catalog["rejected"]:
        sid = row["source_id"]
        review = reviews[sid]
        basis[sid] = {
            "passed": row["passed"],
            "mode": row["mode"],
            "period": row.get("period"),
            "eccentricity": row.get("eccentricity"),
            "inclination": row.get("inclination"),
            "evidence_basis": {
                "fit_result_sha256": row.get("fit_result_sha256"),
                "data_signature": row.get("data_signature"),
                "verification_evidence_signature": review["provenance"].get("evidence_signature"),
                "qualification_status": review["qualification"]["status"],
                "dossier_sha256": review["dossier_sha256"],
            },
        }
    save("basis.json", basis)
    save("software.json", software_manifest())
    for source, dest in [
        (Path("results/scholarly-review.json"), "review.json"),
        (Path("docs/scholarly-review-2026-12-13/evidence.json"), "evidence.json"),
        (Path("docs/scholarly-review-2026-12-13/catalog-priors.json"), "catalog-priors.json"),
        (run / "replay.json", "replay.json"),
    ]:
        shutil.copyfile(source, ROOT / dest)
    save("manifest.json", {"schema_version": 1, "files": files()})
    validate()
