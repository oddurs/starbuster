"""Check module review coverage. This checks the inventory, not source freshness or scientific validity."""

import argparse
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def validate(root: Path) -> None:
    modules = {p.relative_to(root).as_posix() for p in (root / "starnoodle").rglob("*.py") if p.is_file()}
    if not modules:
        raise ValueError("No Python modules found under starnoodle/")
    rows = json.loads((HERE / "inventory.json").read_text(encoding="utf-8"))
    if not isinstance(rows, list):
        raise ValueError("Expected a list of module reviews")
    reviewed = set()
    for item in rows:
        if not isinstance(item, dict) or set(item) != {"module", "evidence", "limit"}:
            raise ValueError(f"Invalid review entry {item!r}")
        if not all(isinstance(v, str) and v.strip() for v in item.values()):
            raise ValueError(f"Missing review detail {item!r}")
        name, report = item["module"], item["evidence"]
        if name in reviewed:
            raise ValueError(f"Duplicate review for {name}")
        if report not in {"README.md", "numerics.md", "ingestion.md"}:
            raise ValueError(f"Unknown report for {name}")
        path = root / "docs" / HERE.name / report
        aliases = {name, name.removeprefix("starnoodle/")}
        for line in path.read_text(encoding="utf-8").splitlines():
            cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
            if len(cells) >= 3 and cells[0].strip("`") in aliases and cells[1] and cells[-1]:
                break
        else:
            raise ValueError(f"Missing finding or limit for {name} in {report}")
        reviewed.add(name)
    if reviewed != modules:
        raise ValueError(f"Unreviewed modules {sorted(modules - reviewed)}, stale reviews {sorted(reviewed - modules)}")
    print(f"PASS {len(modules)} Python modules, one review and a documented limit for each")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=HERE.parents[1], help="Repository root to check")
    try:
        validate(parser.parse_args().root.resolve())
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
