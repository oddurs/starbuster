const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const test = require("node:test");
const { createHash } = require("node:crypto");
const { PATCH } = require("../out/checks/app/api/discoveries/[source_id]/name/route.js");
const { readSubmission, readDraft } = require("../out/checks/lib/integrity.js");
const { currentDraftHashes } = require("../out/checks/lib/verification.js");
const { formatNssBadge, benchmarkStatus, stressOutcome, getSimbadUrl } = require("../out/checks/lib/format.js");
const { isExportFormat } = require("../out/checks/lib/paper.js");

const id = "1864682733293254016";
const sha = (text) => createHash("sha256").update(text).digest("hex");

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "starbuster-check-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("web access cannot rename a source", async () => {
  const response = await PATCH();
  assert.equal(response.status, 405);
  assert.match((await response.json()).error, /read-only/);
});

test("current drafts require the matching written job and source ID", () => {
  const hash = sha("new");
  const row = { source_id: id, current: true, dossier_sha256: hash, qualification: { status: "READY" } };
  const job = { source_id: id, dossier_sha256: hash, status: "written" };
  const lookup = (r, j) => currentDraftHashes({ rows: [r], writer_jobs: [j] }).get(id);
  assert.equal(lookup(row, job), hash);
  for (const changed of [{ current: false }, { qualification: { status: "BLOCKED" } }]) {
    assert.equal(lookup({ ...row, ...changed }, job), undefined);
  }
  for (const changed of [{ status: "error" }, { dossier_sha256: sha("old") }, { source_id: "1864682733293254017" }]) {
    assert.equal(lookup(row, { ...job, ...changed }), undefined);
  }
  assert.equal(currentDraftHashes("invalid").size, 0);
});

test("unmodeled labels require complete coverage", () => {
  const row = { nss_verified: true };
  assert.equal(formatNssBadge(row).isUnmodeled, false);
  const nss_status = { publication_status: "UNMODELED", coverage_status: "INCOMPLETE" };
  row.verification = { nss_status };
  assert.equal(formatNssBadge(row).isUnmodeled, false);
  nss_status.coverage_status = "COMPLETE";
  assert.equal(formatNssBadge(row).isUnmodeled, true);
});

test("the complete submission must match before any export", (t) => {
  const dir = scratch(t);
  const tex = "manuscript_rnaas.tex";
  const files = [tex, ".zenodo.json", "catalog_publishable.ecsv", "catalog_publishable.vot", "excluded_systems.json", "references.bib"];
  fs.writeFileSync(path.join(dir, "SHA256SUMS.txt"), files.map((name) => {
    fs.writeFileSync(path.join(dir, name), name);
    return sha(name) + "  " + name;
  }).join("\n"));
  assert.equal(readSubmission(dir, tex), tex);
  const bib = path.join(dir, "references.bib");
  fs.writeFileSync(bib, "changed");
  assert.equal(readSubmission(dir, tex), null);
  fs.renameSync(bib, bib + ".orig");
  fs.writeFileSync(bib + ".orig", "references.bib");
  assert.equal(readSubmission(dir, tex), null);
  fs.symlinkSync(bib + ".orig", bib);
  assert.equal(readSubmission(dir, tex), null);
  assert.equal(isExportFormat("constructor"), false);
  assert.equal(isExportFormat("submission-bibtex"), true);
});

test("draft text must match a complete manifest and the selected evidence", (t) => {
  const dir = scratch(t);
  const policy_sha256 = sha("policy");
  const evidence = JSON.stringify({ source_id: id, qualification: { status: "READY", policy_sha256 } });
  const hash = sha(evidence);
  const ledger = { source_id: id, dossier_sha256: hash, claim_scope: "Test", facts: [], allowed_claims: [], prohibited_claims: [], submission_blockers: [] };
  const files = {};
  for (const [name, value] of Object.entries({
    "manuscript.md": "Draft", "manuscript.tex": "TeX", "evidence.json": evidence,
    "claim-ledger.json": JSON.stringify(ledger), "references.json": "[]",
  })) {
    fs.writeFileSync(path.join(dir, name), value);
    files[name] = sha(value);
  }
  const manifest = { source_id: id, dossier_sha256: hash, status: "DRAFT_UNSUBMITTED", policy_sha256, schema_version: 1, files };
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
  assert.equal(readDraft(dir, id, hash).content, "Draft");
  assert.equal(readDraft(dir, id, sha("other")), null);
  fs.writeFileSync(path.join(dir, "manuscript.md"), "Edited");
  assert.equal(readDraft(dir, id, hash), null);
});

test("small benchmark residuals cannot substitute for verification", () => {
  const row = { max_pull_sigma: 0.4 };
  assert.equal(benchmarkStatus(row), "UNAVAILABLE");
  row.verification_status = "WARN";
  assert.equal(benchmarkStatus(row), "WARN");
  row.verification_status = "PASS";
  assert.equal(benchmarkStatus(row), "Coverage unknown");
  row.verification_coverage = "COMPLETE";
  assert.equal(benchmarkStatus(row), "PASS");
});

test("stress fit failures are distinct from missed artifacts", () => {
  assert.equal(stressOutcome({overall_status: "ERROR", rejected: null}).label, "Fit error");
  assert.equal(stressOutcome({overall_status: "WARN"}).label, "Incomplete");
  assert.equal(stressOutcome({overall_status: "FAIL"}).label, "Rejected");
  assert.equal(stressOutcome({overall_status: "PASS"}).label, "Incomplete");
  assert.equal(stressOutcome({overall_status: "PASS", coverage_status: "COMPLETE"}).label, "Passed");
});
test("identifier lookup preserves the Gaia release", () => {
  assert.match(decodeURIComponent(getSimbadUrl({source_id: id}).url), /Gaia DR4 /);
});
