"""Run the unit tests in parallel, one test at a time per reused worker process."""

from __future__ import annotations

import argparse
import io
import os
import sys
import time
import unittest
from collections.abc import Iterator
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context

# These modules hold the slowest tests. Start them first so that no long test runs alone at the end.
SLOW = ("test_publishability_solvers", "test_dilution", "test_verify_engine", "test_validation", "test_academic")


def test_ids(suite: unittest.TestSuite) -> Iterator[str]:
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            yield from test_ids(item)
        else:
            yield item.id()


def run(test_id: str) -> tuple[str, float, int, str]:
    stream = io.StringIO()
    started = time.monotonic()
    result = unittest.TextTestRunner(stream=stream).run(unittest.defaultTestLoader.loadTestsFromName(test_id))
    # A name that loads no test must fail, or a discovery error could look like success.
    ok = result.wasSuccessful() and result.testsRun == 1
    return test_id, time.monotonic() - started, len(result.skipped), "" if ok else stream.getvalue() or "no test ran"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--jobs", type=int, default=min(4, os.cpu_count() or 1))
    ap.add_argument("--durations", type=int, default=5)
    args = ap.parse_args()
    ids = list(test_ids(unittest.defaultTestLoader.discover("tests/unit", top_level_dir=".")))
    if not ids or len(ids) != len(set(ids)):
        raise SystemExit("Expected unique unit tests")
    ids.sort(key=lambda name: not any(f".{module}" in name for module in SLOW))
    with ProcessPoolExecutor(args.jobs, mp_context=get_context("spawn")) as pool:
        results = list(pool.map(run, ids))
    failures = [r for r in results if r[3]]
    for name, _, _, output in failures:
        print(f"FAIL {name}\n{output}")
    for name, seconds, _, _ in sorted(results, key=lambda r: -r[1])[: args.durations]:
        print(f"{seconds:6.1f}s {name}")
    print(f"Ran {len(results)} tests, {len(failures)} failed, {sum(r[2] for r in results)} skipped")
    return bool(failures)


if __name__ == "__main__":
    sys.exit(main())
