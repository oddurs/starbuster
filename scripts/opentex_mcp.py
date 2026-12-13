"""Use the authenticated OpenTeX CLI bridge without handling credentials."""

import argparse
import json
import subprocess
from pathlib import Path


def call(method, params):
    messages = [
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-03-26",
                "capabilities": {},
                "clientInfo": {"name": "stjarna-paper-workflow", "version": "1.0"},
            },
        },
        {"jsonrpc": "2.0", "id": 2, "method": method, "params": params},
    ]
    reply = subprocess.run(
        ["opentex", "mcp", "--url", "https://opentex.org"],
        input="".join(json.dumps(message) + "\n" for message in messages),
        text=True,
        capture_output=True,
        timeout=120,
        check=True,
    )
    records = [json.loads(line) for line in reply.stdout.splitlines() if line.strip()]
    for record in records:
        if record.get("error"):
            raise RuntimeError(json.dumps(record["error"]))
    result = next(record["result"] for record in records if record.get("id") == 2)
    if result.get("isError"):
        raise RuntimeError(json.dumps(result))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("method")
    parser.add_argument("params", type=Path, help="JSON object with method parameters; never include credentials")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    output = call(args.method, json.loads(args.params.read_text()))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(output, indent=2, ensure_ascii=False) + "\n")
    print(f"Completed {args.method}; saved {args.output}")
