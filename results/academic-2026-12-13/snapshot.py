"""Seal public evidence from a completed local run. Refuse to replace existing results."""

import json
import re
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from validate import PAYLOAD, ROOT, check, read, summarize

from starnoodle.catalog import DiscoveryCatalog
from starnoodle.integrity import software_manifest
from starnoodle.pipeline import current_draft_dossier, pipeline_report
from starnoodle.qualification import _POLICY, qualify_candidate


def save(path: Path, data: object) -> None:
    path.write_text(json.dumps(data, allow_nan=False, indent=2) + "\n", encoding="utf-8")


def snapshot(run: Path, dest: Path) -> None:
    check((run / "engine.db").is_file(), "missing engine.db")
    catalog = DiscoveryCatalog(run / "engine.db")
    report = pipeline_report(catalog)
    save(dest / "pipeline.json", report)
    save(dest / "policy.json", _POLICY)
    save(dest / "software.json", software_manifest())
    shutil.copyfile(run / "calibration.json", dest / "calibration.json")
    shutil.copyfile(run / "replay.json", dest / "replay.json")
    catalog.export_report(json_path=dest / "discoveries.json")
    public = read(dest / "discoveries.json")
    candidates = {r["source_id"]: r for r in public["discoveries"] + public["rejected"]}
    originals = {str(r["source_id"]): r for r in catalog.query_results()}
    for row in report["rows"]:
        sid = row["source_id"]
        replay = qualify_candidate(candidates[sid], provenance=row["provenance"], validation=row["validation"])
        check(row["qualification"] == replay, f"qualification changed for {sid}")
        if replay["status"] == "READY":
            key = row["dossier_sha256"]
            check(re.fullmatch("[0-9a-f]{64}", key) and sid.isdecimal(), sid)
            check(current_draft_dossier(catalog, originals[sid]) is not None, f"no current written draft for {sid}")
            source = run / "drafts" / sid / key
            target = dest / "drafts" / sid / key
            target.mkdir(parents=True)
            for name in PAYLOAD | {"manifest.json"}:
                check((source / name).resolve() == source / name, name)
                shutil.copyfile(source / name, target / name)


if __name__ == "__main__":
    run_dir = Path(sys.argv[1]).resolve()
    initial = {"README.md", "validate.py", "snapshot.py", "baseline.json"}
    check({p.name for p in ROOT.iterdir() if p.name != "__pycache__"} == initial, "use a clean snapshot directory")
    with TemporaryDirectory(dir=ROOT.parent) as temp:
        stage = Path(temp)
        for filename in initial:
            shutil.copyfile(ROOT / filename, stage / filename)
        snapshot(run_dir, stage)
        save(stage / "manifest.json", summarize(stage))
        for item in sorted(stage.iterdir(), key=lambda p: p.name == "manifest.json"):
            if item.name not in initial:
                item.rename(ROOT / item.name)
