import fs from "node:fs";
import { memoizeRegularFile } from "./cache";
import { resolveResultsDir } from "./results-io";

type Check = { name: string; status: string; detail: string; satisfied: boolean };

export type Decision = {
  source_id: string;
  primary_passed: boolean;
  current: boolean;
  invalidation_reason?: string | null;
  dossier_sha256: string | null;
  qualification: {
    status: "READY" | "BLOCKED";
    source_id: string;
    checks: Check[];
    reasons: string[];
    allowed_claims: string[];
    submission_blockers: string[];
    policy_sha256: string;
  };
  provenance: { status: string; evidence_signature?: string | null };
  validation: {
    status: string;
    reason: string;
    n_completed?: number;
    n_transits?: number;
    pooled: {
      orbit_rms_mas: number;
      null_rms_mas: number;
      delta_log_score: number;
      worst_block_delta_log_score: number;
    } | null;
  };
};

export type WriterJob = {
  source_id: string;
  dossier_sha256: string;
  status: "pending" | "writing" | "written" | "error" | "superseded";
  attempts: number;
  updated_at: string;
  last_error: string | null;
};

export type Report = {
  schema_version: number;
  generated_at: string;
  author: { name: string; affiliation: string };
  policy_version: string;
  policy_sha256: string;
  rows: Decision[];
  writer_jobs: WriterJob[];
};

const text = (value: unknown) => typeof value === "string" && value.trim().length > 0;
const strings = (value: unknown) => Array.isArray(value) && value.every(text);
const id = (value: unknown) => typeof value === "string" && /^[1-9]\d{0,18}$/.test(value);
const digest = (value: unknown) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const count = (value: number | undefined) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function validDecision(row: Decision, policy: string): boolean {
  const q = row?.qualification;
  const v = row?.validation;
  if (!id(row?.source_id) || typeof row.primary_passed !== "boolean" || typeof row.current !== "boolean" ||
      (row.invalidation_reason != null && (!text(row.invalidation_reason) || row.current)) ||
      q?.source_id !== row.source_id || q.policy_sha256 !== policy ||
      !["READY", "BLOCKED"].includes(q.status) ||
      !Array.isArray(q.checks) || !q.checks.length ||
      !strings(q.allowed_claims) || !strings(q.submission_blockers) || !strings(q.reasons) ||
      !["PASS", "ERROR", "UNAVAILABLE", "FAIL", "WARN"].includes(row.provenance?.status) ||
      !["PASS", "WARN", "FAIL", "ERROR", "UNAVAILABLE"].includes(v?.status) || !text(v.reason)) return false;

  if (!q.checks.every((c) => text(c?.name) && typeof c.satisfied === "boolean" &&
      typeof c.detail === "string" && ["PASS", "FAIL", "WARN", "NOT_APPLICABLE", "UNAVAILABLE", "ERROR"].includes(c.status))) return false;
  const failures = q.checks.filter((check) => !check.satisfied);
  if (q.reasons.length !== failures.length || failures.some((check) => !q.reasons.includes(check.name))) return false;
  if (q.status === "READY") {
    if (failures.length || !row.primary_passed || row.provenance.status !== "PASS" ||
        v.status !== "PASS" || !q.allowed_claims.length || !digest(row.dossier_sha256)) return false;
  } else if (!failures.length || row.dossier_sha256 !== null) return false;

  const p = v.pooled;
  if (p === null) return v.status === "ERROR" || v.status === "UNAVAILABLE";
  if (!count(v.n_completed) || !v.n_completed || !count(v.n_transits) || !v.n_transits ||
      ![p?.orbit_rms_mas, p?.null_rms_mas, p?.delta_log_score, p?.worst_block_delta_log_score].every(Number.isFinite)) return false;
  return v.status !== "PASS" || (p.orbit_rms_mas < p.null_rms_mas && p.delta_log_score > 0 && p.worst_block_delta_log_score > 0);
}

function validReport(report: Report): boolean {
  return report?.schema_version === 1 && text(report.generated_at) && text(report.policy_version) &&
    digest(report.policy_sha256) && text(report.author?.name) && text(report.author.affiliation) &&
    Array.isArray(report.rows) && report.rows.every((row) => validDecision(row, report.policy_sha256)) &&
    new Set(report.rows.map((row) => row.source_id)).size === report.rows.length &&
    Array.isArray(report.writer_jobs) && report.writer_jobs.every((job) =>
      id(job?.source_id) && digest(job.dossier_sha256) && count(job.attempts) && text(job.updated_at) &&
      (job.last_error === null || text(job.last_error)) &&
      ["pending", "writing", "written", "error", "superseded"].includes(job.status)
    ) && new Set(report.writer_jobs.map((job) => job.dossier_sha256)).size === report.writer_jobs.length;
}

export function readVerification(
  resultsDirOverride?: string
): Report | "missing" | "invalid" {
  const resultsDir = resultsDirOverride ?? resolveResultsDir();
  const loaded = memoizeRegularFile<Report | "invalid">(
    resultsDir,
    "verification-pipeline.json",
    "verification",
    (absPath) => {
      try {
        const raw = fs.readFileSync(absPath, "utf8");
        const report: Report = JSON.parse(raw);
        return validReport(report) ? report : "invalid";
      } catch (error) {
        if (error instanceof SyntaxError) return "invalid";
        if (error instanceof Error && "code" in error) return "invalid";
        throw error;
      }
    }
  );
  if (!loaded.ok) {
    return loaded.error === "missing" ? "missing" : "invalid";
  }
  return loaded.value;
}

export function currentDraftHashes(report: ReturnType<typeof readVerification>): Map<string, string> {
  const hashes = new Map<string, string>();
  if (typeof report === "string") return hashes;
  for (const row of report.rows) {
    if (row.current && row.qualification.status === "READY" && row.dossier_sha256 &&
        report.writer_jobs.some((job) => job.status === "written" &&
          job.source_id === row.source_id && job.dossier_sha256 === row.dossier_sha256)) {
      hashes.set(row.source_id, row.dossier_sha256);
    }
  }
  return hashes;
}

export interface VerificationExplorerCheck {
  name: string;
  status: string;
  detailIndex: number;
}

export interface VerificationExplorerRow {
  sourceId: string;
  designation: string | null;
  primaryPassed: boolean;
  current: boolean;
  invalidationReason: string | null;
  dossierSha256: string | null;
  qualificationStatus: "READY" | "BLOCKED";
  provenanceStatus: string;
  validationStatus: string;
  validationReason: string;
  nCompleted: number | null;
  nTransits: number | null;
  pooled: {
    orbitRmsMas: number;
    nullRmsMas: number;
    deltaLogScore: number;
    worstBlockDeltaLogScore: number;
  } | null;
  failedChecks: VerificationExplorerCheck[];
  satisfiedCheckCount: number;
  totalCheckCount: number;
  allowedClaims: string[];
  extraSubmissionBlockers: string[];
  draftHref: string | null;
  pubHref: string | null;
}

export interface VerificationExplorerData {
  generatedAt: string;
  policyVersion: string;
  policySha256: string;
  author: { name: string; affiliation: string };
  sharedSubmissionBlockers: string[];
  checkDetails: string[];
  counts: {
    total: number;
    active: number;
    stale: number;
    primaryPassed: number;
    primaryRejected: number;
    ready: number;
    blocked: number;
    holdoutPass: number;
    holdoutWarn: number;
    holdoutFail: number;
    holdoutError: number;
    holdoutUnavailable: number;
    currentJobs: number;
    historyJobs: number;
  };
  blockerCounts: Array<{ name: string; count: number }>;
  currentJobs: WriterJob[];
  historyJobs: WriterJob[];
  staleRows: VerificationExplorerRow[];
  passedRows: VerificationExplorerRow[];
  rejectedRows: VerificationExplorerRow[];
}

export function resolveVerificationCheckDetail(
  data: VerificationExplorerData,
  check: VerificationExplorerCheck
): string {
  return data.checkDetails[check.detailIndex] ?? "";
}

export interface VerificationExplorerOptions {
  draftHrefByHash?: Map<string, string> | Record<string, string>;
  pubHrefByHash?: Map<string, string> | Record<string, string>;
  designationBySourceId?: Map<string, string | null> | Record<string, string | null>;
}

function lookupOptional<V>(
  source: Map<string, V> | Record<string, V> | undefined,
  key: string | null | undefined
): V | null {
  if (!source || !key) return null;
  if (source instanceof Map) {
    return source.get(key) ?? null;
  }
  return Object.prototype.hasOwnProperty.call(source, key) ? source[key] ?? null : null;
}

/**
 * Slim verification-pipeline.json for /verification by removing satisfied checks,
 * raw per-fold payloads, provenance blobs, and deduplicating repeated submission
 * blocker text shared across rows.
 */
export function buildVerificationExplorerData(
  report: Report,
  options: VerificationExplorerOptions = {}
): VerificationExplorerData {
  const firstBlockers = report.rows[0]?.qualification.submission_blockers ?? [];
  const sharedSubmissionBlockers =
    report.rows.length > 0
      ? firstBlockers.filter((blocker) =>
          report.rows.every((row) =>
            row.qualification.submission_blockers.includes(blocker)
          )
        )
      : [];
  const sharedSet = new Set(sharedSubmissionBlockers);
  const checkDetails: string[] = [];
  const detailIndexByText = new Map<string, number>();

  const internDetail = (detail: string): number => {
    const existing = detailIndexByText.get(detail);
    if (existing !== undefined) return existing;
    const idx = checkDetails.length;
    checkDetails.push(detail);
    detailIndexByText.set(detail, idx);
    return idx;
  };

  const projectRow = (row: Decision): VerificationExplorerRow => {
    const failedChecks: VerificationExplorerCheck[] = [];
    let satisfiedCheckCount = 0;
    for (const check of row.qualification.checks) {
      if (check.satisfied) {
        satisfiedCheckCount += 1;
      } else {
        failedChecks.push({
          name: check.name,
          status: check.status,
          detailIndex: internDetail(check.detail),
        });
      }
    }

    const extraSubmissionBlockers =
      row.qualification.submission_blockers.filter(
        (blocker) => !sharedSet.has(blocker)
      );

    return {
      sourceId: row.source_id,
      designation: lookupOptional(options.designationBySourceId, row.source_id),
      primaryPassed: row.primary_passed,
      current: row.current,
      invalidationReason: row.invalidation_reason ?? null,
      dossierSha256: row.dossier_sha256,
      qualificationStatus: row.qualification.status,
      provenanceStatus: row.provenance.status,
      validationStatus: row.validation.status,
      validationReason: row.validation.reason,
      nCompleted: row.validation.n_completed ?? null,
      nTransits: row.validation.n_transits ?? null,
      pooled: row.validation.pooled
        ? {
            orbitRmsMas: row.validation.pooled.orbit_rms_mas,
            nullRmsMas: row.validation.pooled.null_rms_mas,
            deltaLogScore: row.validation.pooled.delta_log_score,
            worstBlockDeltaLogScore:
              row.validation.pooled.worst_block_delta_log_score,
          }
        : null,
      failedChecks,
      satisfiedCheckCount,
      totalCheckCount: row.qualification.checks.length,
      allowedClaims:
        row.qualification.status === "READY"
          ? row.qualification.allowed_claims
          : [],
      extraSubmissionBlockers,
      draftHref: lookupOptional(options.draftHrefByHash, row.dossier_sha256),
      pubHref: lookupOptional(options.pubHrefByHash, row.dossier_sha256),
    };
  };

  const activeRaw = report.rows.filter((row) => row.current);
  const staleRaw = report.rows.filter((row) => !row.current);
  const passedRaw = activeRaw.filter((row) => row.primary_passed);
  const rejectedRaw = activeRaw.filter((row) => !row.primary_passed);
  const readyRaw = passedRaw.filter((row) => row.qualification.status === "READY");

  const currentJobs = report.writer_jobs.filter(
    (job) =>
      job.status !== "superseded" &&
      readyRaw.some(
        (row) =>
          row.source_id === job.source_id &&
          row.dossier_sha256 === job.dossier_sha256
      )
  );
  const currentJobSet = new Set(currentJobs);
  const historyJobs = report.writer_jobs.filter(
    (job) => !currentJobSet.has(job)
  );

  const blockerHistogram = new Map<string, number>();
  for (const row of passedRaw) {
    for (const reason of row.qualification.reasons) {
      blockerHistogram.set(reason, (blockerHistogram.get(reason) ?? 0) + 1);
    }
  }
  const blockerCounts = Array.from(blockerHistogram.entries())
    .map(([name, countValue]) => ({ name, count: countValue }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const passedRows = passedRaw
    .map(projectRow)
    .sort(
      (a, b) =>
        a.failedChecks.length - b.failedChecks.length ||
        a.sourceId.localeCompare(b.sourceId)
    );
  const rejectedRows = rejectedRaw.map(projectRow);
  const staleRows = staleRaw.map(projectRow);

  let holdoutPass = 0;
  let holdoutWarn = 0;
  let holdoutFail = 0;
  let holdoutError = 0;
  let holdoutUnavailable = 0;
  for (const row of passedRaw) {
    if (row.validation.status === "PASS") holdoutPass += 1;
    else if (row.validation.status === "WARN") holdoutWarn += 1;
    else if (row.validation.status === "FAIL") holdoutFail += 1;
    else if (row.validation.status === "ERROR") holdoutError += 1;
    else holdoutUnavailable += 1;
  }

  return {
    generatedAt: report.generated_at,
    policyVersion: report.policy_version,
    policySha256: report.policy_sha256,
    author: report.author,
    sharedSubmissionBlockers,
    checkDetails,
    counts: {
      total: report.rows.length,
      active: activeRaw.length,
      stale: staleRaw.length,
      primaryPassed: passedRaw.length,
      primaryRejected: rejectedRaw.length,
      ready: readyRaw.length,
      blocked: activeRaw.length - readyRaw.length,
      holdoutPass,
      holdoutWarn,
      holdoutFail,
      holdoutError,
      holdoutUnavailable,
      currentJobs: currentJobs.length,
      historyJobs: historyJobs.length,
    },
    blockerCounts,
    currentJobs,
    historyJobs,
    staleRows,
    passedRows,
    rejectedRows,
  };
}
