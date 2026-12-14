import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(webRoot, "..");

const resultsDir = path.join(repoRoot, "results");
const plotsDir = path.join(resultsDir, "plots");
const paperBundleDir = path.join(repoRoot, "papers", "opentex-2026-12-13");

function parsePythonJsonFast(rawText) {
  let sanitized = rawText;
  if (/"source_id"\s*:\s*\d/.test(sanitized)) {
    sanitized = sanitized.replace(/"source_id"\s*:\s*(\d+)/g, '"source_id": "$1"');
  }
  if (sanitized.includes("Infinity") || sanitized.includes("NaN")) {
    sanitized = sanitized.replace(
      /:\s*(-?Infinity|NaN)\b/g,
      (_, token) => `: "${token}"`
    );
  }
  return JSON.parse(sanitized);
}

function assertRegularFileUnder(realBase, relPath, label) {
  const resolved = path.resolve(realBase, relPath);
  if (!resolved.startsWith(realBase + path.sep)) {
    throw new Error(`Path escapes ${label} root: ${relPath}`);
  }
  const lstat = fs.lstatSync(resolved);
  if (lstat.isSymbolicLink() || !lstat.isFile()) {
    throw new Error(`Expected regular file for ${label}: ${relPath}`);
  }
  if (relPath.includes("/")) {
    const realTarget = fs.realpathSync(resolved);
    if (realTarget !== resolved || !realTarget.startsWith(realBase + path.sep)) {
      throw new Error(`Symlink or path escape detected for ${label}: ${relPath}`);
    }
  }
  return { absPath: resolved, size: lstat.size };
}

function main() {
  const startedAt = Date.now();
  const realResultsDir = fs.realpathSync(resultsDir);
  const realPlotsDir = fs.realpathSync(plotsDir);
  const realBundleDir = fs.realpathSync(paperBundleDir);

  // 1. Validate live catalog JSON and confirm each passing discovery has an SVG plot.
  const discFile = assertRegularFileUnder(
    realResultsDir,
    "discoveries.json",
    "discoveries.json"
  );
  const parsedDisc = parsePythonJsonFast(fs.readFileSync(discFile.absPath, "utf8"));
  if (!Array.isArray(parsedDisc?.discoveries) || !Array.isArray(parsedDisc?.rejected)) {
    throw new Error("Invalid results/discoveries.json: missing discoveries or rejected arrays.");
  }
  for (const item of parsedDisc.discoveries) {
    const sourceId = String(item?.source_id ?? "");
    if (!/^\d+$/.test(sourceId)) {
      throw new Error(`Invalid discovery source_id: ${sourceId}`);
    }
    assertRegularFileUnder(realPlotsDir, `${sourceId}.svg`, `plot ${sourceId}.svg`);
  }

  // 2. Validate verification pipeline snapshot.
  const verFile = assertRegularFileUnder(
    realResultsDir,
    "verification-pipeline.json",
    "verification-pipeline.json"
  );
  const ver = JSON.parse(fs.readFileSync(verFile.absPath, "utf8"));
  if (ver?.schema_version !== 1 || !Array.isArray(ver.rows)) {
    throw new Error("Invalid results/verification-pipeline.json schema.");
  }

  // 3. Validate scholarly review snapshot.
  const schFile = assertRegularFileUnder(
    realResultsDir,
    "scholarly-review.json",
    "scholarly-review.json"
  );
  const sch = parsePythonJsonFast(fs.readFileSync(schFile.absPath, "utf8"));
  if (sch?.schema_version !== 1 || !Array.isArray(sch.rows)) {
    throw new Error("Invalid results/scholarly-review.json schema.");
  }

  // 4. Validate sealed companion paper bundle manifest and listed files.
  const bundleManifestFile = assertRegularFileUnder(
    realBundleDir,
    "bundle-manifest.json",
    "paper bundle manifest"
  );
  const bundleManifest = JSON.parse(
    fs.readFileSync(bundleManifestFile.absPath, "utf8")
  );
  if (
    bundleManifest?.schema_version !== 1 ||
    bundleManifest.status !== "unsubmitted" ||
    !bundleManifest.files ||
    typeof bundleManifest.files !== "object"
  ) {
    throw new Error(
      "Invalid papers/opentex-2026-12-13/bundle-manifest.json schema."
    );
  }
  const bundleFiles = Object.entries(bundleManifest.files);
  for (const [relPath, sha] of bundleFiles) {
    if (!/^[0-9a-f]{64}$/.test(String(sha))) {
      throw new Error(`Invalid SHA-256 digest in bundle manifest for ${relPath}`);
    }
    assertRegularFileUnder(realBundleDir, relPath, `bundle file ${relPath}`);
  }

  const elapsedMs = Date.now() - startedAt;
  console.log(
    `[sync-results] validated ${parsedDisc.discoveries.length} discoveries (${parsedDisc.rejected.length} rejected), ${ver.rows.length} verification rows, ${sch.rows.length} scholarly reviews, and ${bundleFiles.length} sealed paper bundle files in ${elapsedMs}ms.`
  );
}

main();
