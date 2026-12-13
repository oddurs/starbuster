import fs from "node:fs";
import path from "node:path";
import { resolveResultsDir } from "./results";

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

export function readVerification(): Report | "missing" | "invalid" {
  try {
    const raw = fs.readFileSync(path.join(resolveResultsDir(), "verification-pipeline.json"), "utf8");
    const report: Report = JSON.parse(raw);
    return validReport(report) ? report : "invalid";
  } catch (error) {
    if (error instanceof SyntaxError) return "invalid";
    if (error instanceof Error && "code" in error) return error.code === "ENOENT" ? "missing" : "invalid";
    throw error;
  }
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
