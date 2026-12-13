// Offline check. Supply an absolute CLI entry point and one or more local PNG paths.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [entry, ...sources] = process.argv.slice(2);
if (!entry || !sources.length)
	throw new Error("Usage: node pull-smoke.mjs /path/to/bin/opentex.mjs path/to/*.png");
const { runCli } = await import(pathToFileURL(entry));
const assets = new Map(
	sources.map((name) => ["figures/" + path.basename(name), readFileSync(name)]),
);
assert.equal(assets.size, sources.length, "Expected unique PNG filenames");
const files = Array.from(assets, ([name, data]) => ({
	path: name,
	kind: "asset",
	size: data.length,
	bytes: data.length,
	binary: true,
}));
const cwd = mkdtempSync(path.join(tmpdir(), "opentex-pull-"));
try {
	let output = "";
	const result = await runCli(
		["projects", "pull", "paper", "--url", "https://opentex.example", "--json", "--no-link"],
		{
			cwd,
			env: { OPENTEX_TOKEN: "local-test" },
			config: {},
			stdout: {
				write(text) {
					output += text;
				},
			},
			fetchImpl: async (url) => {
				const route = new URL(url);
				assert.equal(route.origin, "https://opentex.example");
				if (route.pathname === "/api/v1/projects/paper")
					return Response.json({ project: { id: "paper", revision: 1, files } });
				assert.equal(route.pathname, "/api/v1/projects/paper/files");
				const file = route.searchParams.get("path");
				const bytes = assets.get(file);
				return Response.json({
					path: file,
					kind: "asset",
					mimeType: "image/png",
					binary: true,
					content: "",
					totalLines: 0,
					bytes: bytes.length,
					binaryDataUrl: "data:image/png;base64," + bytes.toString("base64"),
				});
			},
		},
	);
	assert.equal(result.exitCode, 0);
	const { ok } = JSON.parse(output);
	assert.equal(ok, true);
	const rows = Array.from(assets, ([file, input]) => {
		const pulled = readFileSync(path.join(cwd, "paper", file));
		const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
		return {
			file,
			expected: input.length,
			actual: pulled.length,
			sourceSha256: sha(input),
			pulledSha256: sha(pulled),
			match: input.equals(pulled),
		};
	});
	console.log(JSON.stringify({ ok, rows }, null, 2));
	assert.ok(
		rows.every((row) => row.match),
		"At least one PNG differs",
	);
} finally {
	rmSync(cwd, { recursive: true, force: true });
}
