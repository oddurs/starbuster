import fs from "node:fs";
import { memoizeBySignature, memoizeRegularFile, validateRegularFileInDir } from "./cache";
import { matchesHash } from "./integrity";
import { parsePythonJson, resolveResultsDir } from "./results-io";
import { currentDraftHashes, readVerification, type Report } from "./verification";

type Query = {
  provider: string;
  query: string;
  query_sha256: string;
  response_sha256: string | null;
  scope: string;
  required: boolean;
  status: string;
  total: number | null;
  returned: number;
  truncated: boolean | null;
  error: string | null;
  retrieved_utc: string | null;
};

type Search = {
  schema_version: 1;
  source_id: string;
  plan_sha256: string;
  status: string;
  coverage_status: "COMPLETE" | "INCOMPLETE";
  coverage_scope: string;
  retrieval_status: "COMPLETE" | "INCOMPLETE";
  novelty_established: false;
  queries: Query[];
  hits: {
    title: string;
    url: string;
    identity_evidence: { status: string; matched: string[] };
    provenance: { provider: string; query_sha256: string; response_sha256: string }[];
  }[];
};

type PriorRecord = {
  table?: string;
  source_id?: string;
  reference_id?: string;
  solution_type?: string;
  quantity?: string;
  identifier?: string;
  epoch?: string;
  interpretation?: string;
  period_days?: number;
  period_error_days?: number | null;
  approx_period_days?: number;
  delta_rv_kms?: number;
};

export type Review = {
  source_id: string;
  designation: string | null;
  evidence_basis: {
    catalog_prior_sha256: string | null;
    fit_result_sha256: string;
    data_signature: string;
    verification_evidence_signature: string | null;
    qualification_status: string;
    dossier_sha256: string | null;
  };
  scientific_status: "READY" | "BLOCKED";
  scientific_reasons: string[];
  identity_status: string;
  prior_status: string;
  claim_kind: string;
  novelty_status: string;
  novelty_detail: string;
  search: Search;
  search_basis_sha256: string;
  dimensions: { id: string; label: string; score: number | null; maximum: 4; evidence: string[]; limitations: string[] }[];
  venue: {
    name: "RNAAS";
    scope: string;
    status: "INCOMPLETE" | "SCOPE_COMPATIBLE" | "UNASSESSED";
    requirements: { name: string; status: string; detail: string; source_url: string }[];
  };
  release: { status: string; ready_for_author_review: boolean; blockers: string[] };
  citations: { id: string; title: string; url: string }[];
  prior_evidence: { catalog_coverage: string; orbits: PriorRecord[]; signals: PriorRecord[]; observations: PriorRecord[] };
};

type ScholarlyReport = {
  schema_version: 1;
  generated_at: string;
  expires_at: string;
  author: { name: string; affiliation: string };
  scope: string;
  policy: { version: string; sha256: string; score_scope: string };
  verification_policy_sha256: string;
  summary: {
    screened: number;
    candidates: number;
    scientifically_qualified: number;
    ready_for_author_review: number;
    known_orbit: number;
  };
  rows: Review[];
};

type Result =
  | { status: "missing" | "invalid" | "stale"; reason: string }
  | { status: "current"; report: ScholarlyReport };

const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const list = (value: unknown) => Array.isArray(value) && value.every(text);
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const digest = (value: unknown) => text(value) && /^[a-f0-9]{64}$/.test(value);
const id = (value: unknown) => text(value) && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) < 2n ** 63n;
const timestamp = (value: unknown) => text(value) && /(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));

function safeLink(value: unknown): boolean {
  if (!text(value) || !value.startsWith("https://")) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch (error) {
    if (error instanceof TypeError) return false;
    throw error;
  }
}

function validQuery(q: Query): boolean {
  if (!digest(q?.query_sha256) || !(q.response_sha256 === null || digest(q.response_sha256)) || !text(q.query) ||
      !["crossref", "arxiv", "ads"].includes(q.provider) || q.required !== (q.provider !== "ads") ||
      !["identifier", "alias", "topic"].includes(q.scope) ||
      !(q.error === null || text(q.error)) || !(q.retrieved_utc === null || timestamp(q.retrieved_utc)) ||
      !count(q.returned) || !(q.total === null || (count(q.total) && q.total >= q.returned)) ||
      !(q.truncated === null || typeof q.truncated === "boolean")) return false;
  if (q.status === "COMPLETE" || q.status === "TRUNCATED") {
    return digest(q.response_sha256) && q.error === null && q.retrieved_utc !== null && q.total !== null &&
      q.truncated === (q.status === "TRUNCATED") && q.truncated === (q.returned < q.total);
  }
  return ["PARTIAL", "UNAVAILABLE", "MISSING", "STALE", "MALFORMED", "ERROR"].includes(q.status);
}

function validSearch(search: Search, sid: string, basis: string): boolean {
  if (search?.schema_version !== 1 || search.source_id !== sid || !digest(search.plan_sha256) ||
      !text(search.coverage_scope) || search.novelty_established !== false ||
      !Array.isArray(search.queries) || !search.queries.every(validQuery)) return false;
  // Match the sorted ASCII receipt fields used by the scholarly review.
  const receipts = search.queries.map(({ query_sha256, response_sha256, retrieved_utc, status }) =>
    ({ query_sha256, response_sha256, retrieved_utc, status }));
  if (!matchesHash(JSON.stringify(receipts), basis)) return false;
  const required = search.queries.filter((q) => q.required);
  const complete = required.every((q) => q.status === "COMPLETE");
  const retrieved = required.every((q) => q.status === "COMPLETE" || q.status === "TRUNCATED");
  return required.length > 0 && search.status === search.coverage_status &&
    search.coverage_status === (complete ? "COMPLETE" : "INCOMPLETE") &&
    search.retrieval_status === (retrieved ? "COMPLETE" : "INCOMPLETE") &&
    Array.isArray(search.hits) && search.hits.every((h) =>
      text(h?.title) && safeLink(h.url) && list(h.identity_evidence?.matched) &&
      ["IDENTIFIER", "ALIAS", "AMBIGUOUS", "NONE"].includes(h.identity_evidence.status) &&
      Array.isArray(h.provenance) && h.provenance.length > 0 && h.provenance.every((p) =>
        search.queries.some((q) => q.provider === p?.provider && q.query_sha256 === p.query_sha256 &&
          digest(p.response_sha256) && q.response_sha256 === p.response_sha256)));
}

function validPriors(row: Review): boolean {
  const evidence = row.prior_evidence;
  if (!["COMPLETE", "INCOMPLETE", "UNAVAILABLE"].includes(evidence?.catalog_coverage) ||
      !Array.isArray(evidence.orbits) || !Array.isArray(evidence.signals) ||
      !Array.isArray(evidence.observations)) return false;
  if (row.prior_status === "KNOWN_ORBIT" && !evidence.orbits.length) return false;
  if (row.prior_status === "PRIOR_SIGNAL" && !evidence.signals.length) return false;
  if (row.prior_status === "PRIOR_OBSERVATION" && !evidence.observations.length) return false;
  const records = [...evidence.orbits, ...evidence.signals, ...evidence.observations];
  if (row.prior_status === "NO_MATCH_IN_SCOPE" && (records.length || evidence.catalog_coverage !== "COMPLETE")) return false;
  return records.every((r) =>
    (text(r?.reference_id) || (text(r?.table) && id(r.source_id))) &&
    [r.reference_id, r.table, r.solution_type, r.quantity, r.identifier, r.epoch, r.interpretation]
      .every((v) => v === undefined || text(v)) &&
    [r.period_days, r.period_error_days ?? undefined, r.approx_period_days, r.delta_rv_kms]
      .every((v) => v === undefined || Number.isFinite(v)) &&
    (r.source_id === undefined || id(r.source_id)) &&
    (!r.table?.startsWith("gaiadr4.") || r.source_id === row.source_id));
}

function validReview(row: Review): boolean {
  const basis = row?.evidence_basis;
  const venue = row?.venue;
  const gate = row?.release;
  if (!id(row?.source_id) || !(row.designation === null || text(row.designation)) ||
      !(basis?.catalog_prior_sha256 === null || digest(basis?.catalog_prior_sha256)) ||
      !digest(basis?.fit_result_sha256) || !digest(basis.data_signature) ||
      !(basis.verification_evidence_signature === null || digest(basis.verification_evidence_signature)) ||
      !["BLOCKED", "READY"].includes(row.scientific_status) || basis.qualification_status !== row.scientific_status ||
      !(row.scientific_status === "READY" ? digest(basis.dossier_sha256) : basis.dossier_sha256 === null) ||
      !list(row.scientific_reasons) ||
      ![row.identity_status, row.prior_status, row.claim_kind, row.novelty_status, row.novelty_detail].every(text) ||
      !["KNOWN_ORBIT", "PRIOR_SIGNAL", "PRIOR_OBSERVATION", "NO_MATCH_IN_SCOPE", "UNASSESSED"].includes(row.prior_status) ||
      !["recovery", "measurement_extension", "new_orbit", "new_companion", "reanalysis"].includes(row.claim_kind) ||
      !["PRIOR_ORBIT_FOUND", "PRIOR_SIGNAL_FOUND", "UNRESOLVED", "SUPPORTED_WITHIN_SCOPE"].includes(row.novelty_status) ||
      !validPriors(row) ||
      !validSearch(row.search, row.source_id, row.search_basis_sha256)) return false;
  if (!Array.isArray(row.dimensions) || !row.dimensions.length ||
      !["identity", "search_audit", "prior_comparison", "novelty", "reproducibility"].every((id) =>
        row.dimensions.some((d) => d?.id === id)) ||
      new Set(row.dimensions.map((d) => d?.id)).size !== row.dimensions.length ||
      !row.dimensions.every((d) => text(d?.id) && text(d.label) && d.maximum === 4 &&
        (d.score === null || (count(d.score) && d.score <= d.maximum)) && list(d.evidence) && list(d.limitations)) ||
      !Array.isArray(row.citations) || !row.citations.every((c) => text(c?.id) && text(c.title) && safeLink(c.url)) ||
      venue?.name !== "RNAAS" || !text(venue.scope) || !["INCOMPLETE", "SCOPE_COMPATIBLE", "UNASSESSED"].includes(venue.status) ||
      !Array.isArray(venue.requirements) || !venue.requirements.every((r) => text(r?.name) && text(r.detail) &&
        ["PASS", "BLOCKED", "UNAVAILABLE"].includes(r.status) && safeLink(r.source_url))) return false;

  if (row.novelty_status === "PRIOR_ORBIT_FOUND" && !row.prior_evidence.orbits.length) return false;
  if (row.novelty_status === "PRIOR_SIGNAL_FOUND" && !row.prior_evidence.signals.length) return false;
  if (row.novelty_status === "SUPPORTED_WITHIN_SCOPE" && (!row.citations.length ||
      row.search.coverage_status !== "COMPLETE" ||
      !row.dimensions.some((d) => d.id === "prior_comparison" && d.score === 4))) return false;
  if (!list(gate?.blockers)) return false;
  if (gate.status === "BLOCKED") return gate.ready_for_author_review === false && gate.blockers.length > 0;
  return gate.status === "READY_FOR_AUTHOR_REVIEW" && gate.ready_for_author_review === true &&
    gate.blockers.length === 0 && row.scientific_status === "READY" && row.scientific_reasons.length === 0 &&
    digest(basis.catalog_prior_sha256) && row.prior_evidence.catalog_coverage === "COMPLETE" &&
    row.identity_status === "UNIQUE_PROBABLE" && row.citations.length > 0 &&
    !["new_orbit", "new_companion"].includes(row.claim_kind) &&
    (row.claim_kind !== "recovery" || row.novelty_status === "PRIOR_ORBIT_FOUND") &&
    digest(basis.verification_evidence_signature) && row.search.coverage_status === "COMPLETE" &&
    venue.status === "SCOPE_COMPATIBLE" && venue.requirements.length > 0 &&
    venue.requirements.every((r) => r.status === "PASS");
}

function validReport(report: ScholarlyReport): boolean {
  const summary = report?.summary;
  return report?.schema_version === 1 && timestamp(report.generated_at) && timestamp(report.expires_at) &&
    Date.parse(report.generated_at) <= Date.parse(report.expires_at) &&
    report.policy?.version === "scholarly-review-v1" && digest(report.policy.sha256) &&
    digest(report.verification_policy_sha256) && text(report.scope) && text(report.policy.score_scope) &&
    text(report.author?.name) && text(report.author.affiliation) &&
    Array.isArray(report.rows) && report.rows.every(validReview) &&
    new Set(report.rows.map((r) => r.source_id)).size === report.rows.length &&
    count(summary?.screened) && summary.candidates === report.rows.length && summary.candidates <= summary.screened &&
    summary.known_orbit === report.rows.filter((r) => r.prior_status === "KNOWN_ORBIT").length &&
    summary.scientifically_qualified === report.rows.filter((r) => r.scientific_status === "READY").length &&
    summary.ready_for_author_review === report.rows.filter((r) => r.release.ready_for_author_review).length;
}

type Candidate = {
  source_id: string;
  passed: boolean;
  fit_result_sha256: string;
  data_signature: string;
};

function matchesEvidence(report: ScholarlyReport, catalog: unknown, verification: Report): boolean {
  const { discoveries, rejected } = (catalog ?? {}) as { discoveries?: Candidate[]; rejected?: Candidate[] };
  if (!Array.isArray(discoveries) || !Array.isArray(rejected) ||
      discoveries.length !== report.summary.candidates ||
      discoveries.length + rejected.length !== report.summary.screened ||
      verification.policy_sha256 !== report.verification_policy_sha256 ||
      verification.rows.length !== report.summary.screened) return false;
  const decisions = new Map(verification.rows.map((r) => [r.source_id, r]));
  const written = currentDraftHashes(verification);
  const fits = new Map(discoveries.map((r) => [r?.source_id, r]));
  const ids = [...discoveries, ...rejected].map((r) => r?.source_id);
  if (new Set(ids).size !== ids.length || !ids.every((sid) => id(sid) && decisions.get(sid)?.current) ||
      rejected.some((r) => r.passed !== false || decisions.get(r.source_id)?.primary_passed)) return false;
  return report.rows.every((r) => {
    const fit = fits.get(r.source_id);
    const decision = decisions.get(r.source_id);
    const basis = r.evidence_basis;
    return fit?.passed === true && decision?.primary_passed === true &&
      (!r.release.ready_for_author_review || written.get(r.source_id) === basis.dossier_sha256) &&
      basis.fit_result_sha256 === fit.fit_result_sha256 && basis.data_signature === fit.data_signature &&
      basis.verification_evidence_signature === decision.provenance.evidence_signature &&
      basis.qualification_status === decision.qualification.status && basis.dossier_sha256 === decision.dossier_sha256;
  });
}

export function checkScholarly(
  value: unknown,
  catalog: unknown,
  verification: ReturnType<typeof readVerification>,
  now: number,
): Result {
  const report = value as ScholarlyReport;
  if (!validReport(report)) return { status: "invalid", reason: "The review contains inconsistent or unsupported data." };
  if (!Number.isFinite(now) || now < Date.parse(report.generated_at) || now >= Date.parse(report.expires_at)) {
    return { status: "stale", reason: "The review falls outside its validity period." };
  }
  if (typeof verification === "string" || !matchesEvidence(report, catalog, verification)) {
    return { status: "stale", reason: "The review cannot be matched to the current fits and verification decisions." };
  }
  return { status: "current", report };
}

type CachedScholarlyCheck =
  | { status: "invalid"; reason: string }
  | { status: "stale"; reason: string }
  | { status: "ready"; report: ScholarlyReport; validFromMs: number; validUntilMs: number };

export function readScholarly(resultsDirOverride?: string): Result {
  const root = resultsDirOverride ?? resolveResultsDir();
  try {
    const reviewLoaded = memoizeRegularFile<unknown>(
      root,
      "scholarly-review.json",
      "scholarly-review-json",
      (absPath) => parsePythonJson(fs.readFileSync(absPath, "utf8"))
    );
    if (!reviewLoaded.ok) {
      if (reviewLoaded.error === "missing") {
        return { status: "missing", reason: "No scholarly review snapshot is available." };
      }
      return { status: "invalid", reason: "The review or its supporting catalog cannot be read." };
    }

    const catalogLoaded = memoizeRegularFile<unknown>(
      root,
      "discoveries.json",
      "scholarly-catalog-json",
      (absPath) => parsePythonJson(fs.readFileSync(absPath, "utf8"))
    );
    if (!catalogLoaded.ok) {
      return { status: "invalid", reason: "The review or its supporting catalog cannot be read." };
    }

    const verificationStat = validateRegularFileInDir(root, "verification-pipeline.json");
    const verificationSig = verificationStat.ok
      ? verificationStat.signature
      : verificationStat.error;
    const combinedSig = `${reviewLoaded.signature}|${catalogLoaded.signature}|${verificationSig}`;

    const verified = memoizeBySignature<CachedScholarlyCheck>(
      `scholarly-validated:${reviewLoaded.absPath}`,
      combinedSig,
      () => {
        const report = reviewLoaded.value as ScholarlyReport;
        if (!validReport(report)) {
          return {
            status: "invalid",
            reason: "The review contains inconsistent or unsupported data.",
          };
        }
        const verification = readVerification(root);
        if (
          typeof verification === "string" ||
          !matchesEvidence(report, catalogLoaded.value, verification)
        ) {
          return {
            status: "stale",
            reason: "The review cannot be matched to the current fits and verification decisions.",
          };
        }
        return {
          status: "ready",
          report,
          validFromMs: Date.parse(report.generated_at),
          validUntilMs: Date.parse(report.expires_at),
        };
      }
    );

    if (verified.status !== "ready") {
      return verified;
    }

    const now = Date.now();
    if (!Number.isFinite(now) || now < verified.validFromMs || now >= verified.validUntilMs) {
      return { status: "stale", reason: "The review falls outside its validity period." };
    }
    return { status: "current", report: verified.report };
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof Error && "code" in error)) {
      return { status: "invalid", reason: "The review or its supporting catalog cannot be read." };
    }
    throw error;
  }
}
