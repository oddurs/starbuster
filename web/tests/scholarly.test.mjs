import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { checkScholarly } from "../out/checks/lib/scholarly.js";

// Synthetic inputs live only in this test. Keep 64-bit IDs as strings.
const id = "1234567890123456789";
const hash = "a".repeat(64);
const then = "2026-01-01T00:00:00Z";
const now = Date.parse("2026-01-02T00:00:00Z");

function receipts(queries) {
  return createHash("sha256").update(JSON.stringify(queries,
    ["query_sha256", "response_sha256", "retrieved_utc", "status"])).digest("hex");
}

function fixture() {
  const query = {
    provider: "crossref", scope: "identifier", query: id, required: true, query_sha256: hash, response_sha256: hash,
    retrieved_utc: then, returned: 0, total: 0, status: "COMPLETE", truncated: false, error: null,
  };
  const search = {
    schema_version: 1, source_id: id, plan_sha256: hash, status: "COMPLETE",
    coverage_scope: "Test", coverage_status: "COMPLETE", retrieval_status: "COMPLETE",
    novelty_established: false, queries: [query], hits: [],
  };
  const fit = { source_id: id, passed: true, fit_result_sha256: hash, data_signature: hash };
  const decision = {
    current: true, primary_passed: true, source_id: id, qualification: { status: "BLOCKED" },
    provenance: { evidence_signature: hash }, dossier_sha256: null,
  };
  const row = {
    source_id: id, designation: null, identity_status: "UNRESOLVED", prior_status: "NO_MATCH_IN_SCOPE",
    prior_evidence: { catalog_coverage: "COMPLETE", orbits: [], signals: [], observations: [] },
    evidence_basis: {
      catalog_prior_sha256: hash, fit_result_sha256: hash, data_signature: hash, verification_evidence_signature: hash,
      qualification_status: "BLOCKED", dossier_sha256: null,
    },
    search_basis_sha256: receipts(search.queries),
    scientific_status: "BLOCKED", scientific_reasons: ["test"], claim_kind: "reanalysis",
    novelty_status: "UNRESOLVED", novelty_detail: "No assessment", search,
    dimensions: ["identity", "search_audit", "prior_comparison", "novelty", "reproducibility"]
      .map((id) => ({ id, label: id, score: null, maximum: 4, evidence: [], limitations: [] })),
    venue: {
      name: "RNAAS", scope: "Test", status: "UNASSESSED",
      requirements: [{ name: "Test", detail: "Unassessed", status: "UNAVAILABLE", source_url: "https://example.org" }],
    },
    citations: [{ id: "test", title: "Test", url: "https://example.org" }],
    release: { status: "BLOCKED", ready_for_author_review: false, blockers: ["test"] },
  };
  const report = {
    schema_version: 1, generated_at: then, expires_at: "2026-01-03T00:00:00Z",
    author: { name: "Test", affiliation: "Test" }, scope: "Test",
    policy: { version: "scholarly-review-v1", sha256: hash, score_scope: "Test" },
    verification_policy_sha256: hash,
    summary: { screened: 1, candidates: 1, scientifically_qualified: 0, ready_for_author_review: 0, known_orbit: 0 },
    rows: [row],
  };
  const verification = { policy_sha256: hash, rows: [decision], writer_jobs: [] };
  const catalog = { discoveries: [fit], rejected: [] };
  return { report, fit, decision, row, query, search, verification, catalog,
    check: (at = now) => checkScholarly(report, catalog, verification, at) };
}

test("an empty search leaves novelty unresolved and unknown scores distinct from zero", () => {
  const { check, row } = fixture();
  row.dimensions[0].score = 0;
  const result = check();
  assert.equal(result.status, "current");
  assert.equal(result.report.rows[0].dimensions[0].score, 0);
  assert.equal(result.report.rows[0].dimensions[3].score, null);
  assert.equal(result.report.rows[0].novelty_status, "UNRESOLVED");
  assert.equal(result.report.summary.ready_for_author_review, 0);
});

test("a truncated page permits retrieval but contradicts complete coverage", () => {
  const { check, query, search, row } = fixture();
  Object.assign(query, { status: "TRUNCATED", total: 3, returned: 1, truncated: true });
  assert.equal(check().status, "invalid");
  search.status = search.coverage_status = "INCOMPLETE";
  assert.equal(check().status, "invalid");
  row.search_basis_sha256 = receipts(search.queries);
  assert.equal(check().status, "current");
  query.status = "ERROR";
  query.error = "Unavailable";
  assert.equal(check().status, "invalid");
  search.retrieval_status = "INCOMPLETE";
  row.search_basis_sha256 = receipts(search.queries);
  assert.equal(check().status, "current");
});

test("unsafe references, corrupted decisions and inconsistent counts fail closed", () => {
  for (const change of [
    ({ row }) => row.citations[0].url = "javascript:alert(1)",
    ({ row }) => row.venue.requirements[0].source_url = "https://example.org@other.example",
    ({ row }) => row.dimensions.pop(),
    ({ row }) => row.dimensions[1].score = 5,
    ({ row }) => row.scientific_status = "READY",
    ({ row }) => row.novelty_status = "SUPPORTED_WITHIN_SCOPE",
    ({ row }) => row.novelty_status = "PRIOR_ORBIT_FOUND",
    ({ row }) => row.release.ready_for_author_review = true,
    ({ row }) => row.source_id = Number(id),
    ({ search }) => search.novelty_established = true,
    ({ query }) => query.status = "UNKNOWN",
    ({ report }) => report.rows.push(report.rows[0]),
    ({ report }) => report.summary.known_orbit = 1,
  ]) {
    const data = fixture();
    change(data);
    assert.equal(data.check().status, "invalid", String(change));
  }
});

test("expiry and mismatched current evidence suppress every release decision", () => {
  const { check, report, catalog } = fixture();
  assert.equal(check(Date.parse(report.expires_at)).status, "stale");
  assert.equal(checkScholarly(report, catalog, "missing", now).status, "stale");
  for (const change of [
    ({ decision }) => decision.current = false,
    ({ decision }) => decision.qualification.status = "READY",
    ({ decision }) => decision.provenance.evidence_signature = null,
    ({ decision }) => decision.dossier_sha256 = hash,
    ({ fit }) => fit.data_signature = "b".repeat(64),
    ({ fit }) => fit.fit_result_sha256 = null,
    ({ fit }) => fit.source_id = "1234567890123456790",
    ({ verification }) => verification.policy_sha256 = "b".repeat(64),
  ]) {
    const data = fixture();
    change(data);
    const result = data.check();
    assert.equal(result.status, "stale", String(change));
    assert.equal(result.report, undefined);
  }
});

test("venue checks cannot compensate for a blocked scientific decision", () => {
  const { row, report, check, decision, verification } = fixture();
  Object.assign(row.release, { status: "READY_FOR_AUTHOR_REVIEW", ready_for_author_review: true, blockers: [] });
  row.venue.status = "SCOPE_COMPATIBLE";
  row.venue.requirements[0].status = "PASS";
  report.summary.ready_for_author_review = 1;
  assert.equal(check().status, "invalid");
  row.scientific_status = row.evidence_basis.qualification_status = decision.qualification.status = "READY";
  row.scientific_reasons = [];
  row.identity_status = "UNIQUE_PROBABLE";
  report.summary.scientifically_qualified = 1;
  assert.equal(check().status, "invalid");
  decision.dossier_sha256 = row.evidence_basis.dossier_sha256 = hash;
  assert.equal(check().status, "stale");
  verification.writer_jobs.push({ source_id: id, dossier_sha256: hash, status: "written" });
  assert.equal(check().status, "current");
  row.venue.requirements[0].status = "BLOCKED";
  assert.equal(check().status, "invalid");
});

test("a historical record stays separate from a catalog orbit or a signal", () => {
  const { row, report, query, check } = fixture();
  row.search.queries.push({
    ...query, provider: "ads", required: false, status: "UNAVAILABLE", query_sha256: "b".repeat(64),
    retrieved_utc: null, total: null, error: "MissingCredential", truncated: null,
  });
  row.search_basis_sha256 = receipts(row.search.queries);
  row.prior_evidence.observations.push({ reference_id: "test", quantity: "Observation" });
  assert.equal(check().status, "invalid");
  row.prior_status = "PRIOR_OBSERVATION";
  assert.equal(check().status, "current");
  row.prior_status = "KNOWN_ORBIT";
  report.summary.known_orbit = 1;
  assert.equal(check().status, "invalid");
  const orbit = { table: "gaiadr4.nss_two_body_orbit_supp", source_id: id, period_days: 200, period_error_days: null };
  row.prior_evidence.orbits.push(orbit);
  assert.equal(check().status, "current");
  orbit.source_id = "1234567890123456790";
  assert.equal(check().status, "invalid");
});

test("public drafts use the manuscript source and claim no publication status", async () => {
  const { loadPublicationsCatalog } = await import("../out/checks/lib/publications.js");
  const preprint = loadPublicationsCatalog().catalogPreprint;
  assert.ok(preprint);
  const tex = preprint.artifacts.find((a) => a.exportFormat === "rnaas");
  assert.ok(tex.format.includes(preprint.latexPreview.documentClass));
  assert.doesNotMatch(preprint.bibtexCitation, /\bpublishable\b/i);
  assert.ok(preprint.artifacts.every((a) => !/\bpublishable\b/i.test(a.label)));
});

test("a historical RV recovery does not confirm the proposed hierarchy", async () => {
  const { listResearchPosts } = await import("../out/checks/lib/research.js");
  const lead = listResearchPosts().flatMap((p) => p.relatedSources)
    .find((s) => s.sourceId === "5383818303849948544" && s.role.includes("39.795"));
  assert.ok(lead);
  assert.doesNotMatch(lead.role, /\bconfirmed\b/i);
});
