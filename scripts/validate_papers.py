"""Check paper claim pointers and figure bytes against the recorded source data."""

import gzip
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAPERS = ROOT / "papers/opentex-2026-12-13"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def lookup(value, pointer):
    if pointer == "":
        return value
    if not pointer.startswith("/"):
        raise ValueError(f"Invalid JSON pointer: {pointer}")
    for part in pointer.split("/")[1:]:
        key = part.replace("~1", "/").replace("~0", "~")
        value = value[int(key)] if isinstance(value, list) else value[key]
    return value


def validate():
    cache, total = {}, 0
    for slug in ("catalog", "validation", "prior-work"):
        ledger = json.loads((PAPERS / slug / "claims.json").read_bytes())
        if ledger["schema_version"] != 1 or not ledger["claims"]:
            raise ValueError(f"Invalid ledger: {slug}")
        count = 0
        for claim in ledger["claims"]:
            if not claim["statement"] or not claim["evidence"]:
                raise ValueError(f"Missing evidence: {slug}/{claim['id']}")
            for evidence in claim["evidence"]:
                name = evidence["file"]
                path = (ROOT / name).resolve()
                if not path.is_relative_to(ROOT):
                    raise ValueError(f"Source outside repository: {name}")
                if name not in cache:
                    raw = path.read_bytes()
                    cache[name] = (
                        hashlib.sha256(raw).hexdigest(),
                        json.loads(gzip.decompress(raw) if path.suffix == ".gz" else raw),
                    )
                sha, data = cache[name]
                if sha != evidence["sha256"] or lookup(data, evidence["pointer"]) != evidence["value"]:
                    raise ValueError(f"Changed evidence: {slug}/{claim['id']}: {name}{evidence['pointer']}")
                count += 1
        print(f"PASS {slug}: {len(ledger['claims'])} claims, {count} exact evidence values")
        total += count
    manifest = json.loads((PAPERS / "figures/manifest.json").read_bytes())
    for name, figure in manifest["figures"].items():
        for file, sha in figure["inputs"].items():
            if digest(ROOT / file) != sha:
                raise ValueError(f"Changed figure source: {name}: {file}")
        for file, sha in figure["files"].items():
            if digest(PAPERS / "figures" / file) != sha:
                raise ValueError(f"Changed figure output: {name}: {file}")
    print(f"PASS {total} evidence values, {len(manifest['figures'])} figures")
    bundle = PAPERS / "bundle-manifest.json"
    if bundle.exists():
        files = json.loads(bundle.read_bytes())["files"]
        actual = {str(path.relative_to(PAPERS)) for path in PAPERS.rglob("*") if path.is_file() and path != bundle}
        if actual != set(files):
            raise ValueError("Paper bundle inventory changed")
        for name, sha in files.items():
            if digest(PAPERS / name) != sha:
                raise ValueError(f"Changed paper bundle file: {name}")
        print(f"PASS {len(files)} sealed paper bundle files")


if __name__ == "__main__":
    validate()
