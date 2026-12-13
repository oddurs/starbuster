import type { Metadata } from "next";
import Link from "next/link";
import { fmtNum } from "@/lib/format";
import { listResearchDocuments } from "@/lib/documents";
import { loadPublicationsCatalog } from "@/lib/publications";
import { WORKBENCH_COPY } from "@/lib/copy";
import {
  readVerification,
  type Decision,
  type Report,
  type WriterJob,
} from "@/lib/verification";
import {
  Badge,
  Callout,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableCodeCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
  EmptyState,
  MetricStrip,
  SectionHeader,
  formatStatusLabel,
  verificationTone,
  type MetricStripItem,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: WORKBENCH_COPY.verification.title,
  description: WORKBENCH_COPY.verification.lead,
};

function formatJobStatus(status: string): string {
  switch (status.toLowerCase()) {
    case "written":
      return "Written";
    case "superseded":
      return "Superseded";
    case "error":
      return "Error";
    case "pending":
      return "Pending";
    case "queued":
      return "Queued";
    default: {
      const cleaned = status.replaceAll("_", " ").trim();
      return cleaned
        ? `${cleaned[0].toUpperCase()}${cleaned.slice(1).toLowerCase()}`
        : status;
    }
  }
}

function JobList({
  jobs,
  draftHrefByHash,
  pubHrefByHash,
}: {
  jobs: WriterJob[];
  draftHrefByHash: Map<string, string>;
  pubHrefByHash: Map<string, string>;
}) {
  return (
    <DataTable
      caption="Verification-qualified research draft writer jobs"
      minWidthClassName="min-w-[660px]"
      className="text-xs tnum"
    >
      <DataTableHead>
        <tr>
          <DataTableHeaderCell>Gaia DR4 source ID</DataTableHeaderCell>
          <DataTableHeaderCell>Job status</DataTableHeaderCell>
          <DataTableHeaderCell numeric>Attempts</DataTableHeaderCell>
          <DataTableHeaderCell>Updated</DataTableHeaderCell>
          <DataTableHeaderCell>Dossier SHA-256</DataTableHeaderCell>
          <DataTableHeaderCell align="right">Draft</DataTableHeaderCell>
        </tr>
      </DataTableHead>
      <DataTableBody>
        {jobs.map((job) => {
          const draftHref = draftHrefByHash.get(job.dossier_sha256);
          const pubHref = pubHrefByHash.get(job.dossier_sha256);
          return (
            <DataTableRow key={job.dossier_sha256} interactive>
              <DataTableCell>
                <code className="font-code text-xs text-zinc-900">
                  {job.source_id}
                </code>
                {job.last_error ? (
                  <div className="mt-0.5 text-[11px] text-red-800">
                    {job.last_error}
                  </div>
                ) : null}
              </DataTableCell>
              <DataTableCell nowrap>
                <Badge
                  tone={
                    job.status === "written"
                      ? "pass"
                      : job.status === "error"
                        ? "fail"
                        : "neutral"
                  }
                >
                  {formatJobStatus(job.status)}
                </Badge>
              </DataTableCell>
              <DataTableNumericCell muted>{job.attempts}</DataTableNumericCell>
              <DataTableCell muted nowrap>
                {job.updated_at}
              </DataTableCell>
              <DataTableCodeCell muted>
                {job.dossier_sha256.slice(0, 16)}…
              </DataTableCodeCell>
              <DataTableCell align="right" nowrap>
                <div className="flex items-center justify-end gap-3">
                  {pubHref ? (
                    <Link
                      href={pubHref}
                      className="font-medium text-blue-700 hover:underline"
                    >
                      Publication
                    </Link>
                  ) : null}
                  {draftHref ? (
                    <Link
                      href={draftHref}
                      className="font-medium text-blue-700 hover:underline"
                    >
                      {pubHref ? "Library" : "Read draft"}
                    </Link>
                  ) : !pubHref ? (
                    <span className="text-zinc-400">—</span>
                  ) : null}
                </div>
              </DataTableCell>
            </DataTableRow>
          );
        })}
      </DataTableBody>
    </DataTable>
  );
}

function SourceRow({
  row,
  draftHref,
  pubHref,
}: {
  row: Decision;
  draftHref?: string;
  pubHref?: string;
}) {
  const { qualification: q, validation: v } = row;
  const p = v.pooled;
  const failed = q.checks.filter((check) => !check.satisfied);
  const draftState = !row.current
    ? "Stale"
    : q.status === "READY"
      ? "Ready"
      : "Blocked";

  return (
    <details id={row.source_id} className="group">
      <summary className="cursor-pointer list-none px-4 py-3 transition-colors hover:bg-zinc-50">
        <span className="grid grid-cols-2 items-center gap-2 text-xs text-zinc-800 tnum sm:grid-cols-[2fr_1fr_1fr_1fr]">
          <code className="font-code col-span-2 font-medium text-blue-700 group-hover:underline sm:col-span-1">
            {row.source_id}
          </code>
          <span>
            <Badge
              tone={
                !row.current
                  ? "warn"
                  : q.status === "READY"
                    ? "pass"
                    : "fail"
              }
            >
              {draftState}
            </Badge>
          </span>
          <span>
            <Badge tone={verificationTone(v.status)}>
              {formatStatusLabel(v.status)}
            </Badge>
          </span>
          <span className="text-zinc-600">
            {failed.length} {failed.length === 1 ? "blocker" : "blockers"}
          </span>
        </span>
      </summary>

      <div className="max-w-3xl space-y-3 border-t border-zinc-200 bg-zinc-50/50 px-4 py-4 text-xs leading-5 text-zinc-700">
        {!row.current ? (
          <p className="font-medium text-amber-900">
            {row.invalidation_reason ?? "Evidence changed."} Re-evaluation
            required. The earlier decision was {q.status.toLowerCase()}. The
            checks below are historical.
          </p>
        ) : null}

        <p className="tnum">
          Primary screen {row.primary_passed ? "passed" : "did not pass"}. Input
          provenance checks: {row.provenance.status.toLowerCase()}.
        </p>

        {p ? (
          <p className="tnum">
            Across {v.n_completed} chronological blocks and {v.n_transits}{" "}
            transits, held-out RMS was {fmtNum(p.orbit_rms_mas, 4)} mas for the
            orbit vs {fmtNum(p.null_rms_mas, 4)} mas for acceleration alone.
            Total log-score gain: {fmtNum(p.delta_log_score)} (worst block:{" "}
            {fmtNum(p.worst_block_delta_log_score)}).
          </p>
        ) : (
          <p>Time-block holdout test: {v.reason.replaceAll("_", " ")}.</p>
        )}

        {failed.length > 0 ? (
          <div>
            <h3 className="font-semibold text-zinc-900">Draft blockers</h3>
            <ul className="mt-1.5 space-y-1.5">
              {failed.map((check) => (
                <li key={check.name}>
                  <span className="font-medium text-zinc-900">
                    {check.name.replaceAll(/[._]/g, " ")} (
                    {check.status.toLowerCase()})
                  </span>
                  <span className="text-zinc-600"> — {check.detail}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-emerald-800">{q.allowed_claims.join(" ")}</p>
        )}

        <p className="text-zinc-500">{q.submission_blockers.join(" ")}</p>

        <div className="flex flex-wrap items-center gap-4 pt-1">
          {row.current && row.primary_passed ? (
            <Link
              className="font-medium text-blue-700 hover:underline"
              href={`/star/${row.source_id}`}
            >
              Open star dossier
            </Link>
          ) : null}
          {pubHref ? (
            <Link
              className="font-medium text-blue-700 hover:underline"
              href={pubHref}
            >
              Open draft in publications
            </Link>
          ) : null}
          {draftHref ? (
            <Link
              className="font-medium text-blue-700 hover:underline"
              href={draftHref}
            >
              Read raw draft dossier
            </Link>
          ) : null}
        </div>
      </div>
    </details>
  );
}

function Snapshot({
  report,
  draftHrefByHash,
  pubHrefByHash,
}: {
  report: Report;
  draftHrefByHash: Map<string, string>;
  pubHrefByHash: Map<string, string>;
}) {
  const active = report.rows.filter((row) => row.current);
  const stale = report.rows.filter((row) => !row.current);
  const passed = active.filter((row) => row.primary_passed);
  const rejected = active.filter((row) => !row.primary_passed);
  const ready = passed.filter((row) => row.qualification.status === "READY");
  const predictions = passed.filter((row) => row.validation.status === "PASS");
  const currentJobs = report.writer_jobs.filter(
    (job) =>
      job.status !== "superseded" &&
      ready.some(
        (row) =>
          row.source_id === job.source_id &&
          row.dossier_sha256 === job.dossier_sha256
      )
  );
  const historyJobs = report.writer_jobs.filter(
    (job) => !currentJobs.includes(job)
  );
  passed.sort(
    (a, b) => a.qualification.reasons.length - b.qualification.reasons.length
  );

  const metrics: MetricStripItem[] = [
    {
      label: "Current decisions",
      value: active.length,
      detail: `${passed.length} primary passes · ${stale.length} stale`,
    },
    {
      label: "Draft-qualified (READY)",
      value: ready.length,
      tone: ready.length > 0 ? "pass" : "default",
      detail: `${active.length - ready.length} blocked`,
    },
    {
      label: "Chronological holdout",
      value: `${predictions.length}/${passed.length}`,
      detail: "3-fold time-block passes",
    },
    {
      label: "Policy and author",
      value: report.policy_version,
      detail: `${report.author.name}, ${report.author.affiliation}`,
    },
  ];

  return (
    <div className="space-y-8">
      <MetricStrip items={metrics} bordered="bottom" columns={4} />

      {WORKBENCH_COPY.verification.caveat ? (
        <Callout tone="neutral" title="Scope of a READY verdict">
          {WORKBENCH_COPY.verification.caveat}
        </Callout>
      ) : null}

      {stale.length > 0 ? (
        <details className="overflow-hidden rounded-md border border-amber-200 bg-amber-50/60">
          <summary className="cursor-pointer px-4 py-3 text-xs font-medium text-amber-950">
            Evidence changed — re-evaluation required ({stale.length})
          </summary>
          <div className="divide-y divide-zinc-200 border-t border-amber-200 bg-white">
            {stale.map((row) => (
              <SourceRow
                row={row}
                key={row.source_id}
                draftHref={draftHrefByHash.get(row.dossier_sha256 ?? "")}
                pubHref={pubHrefByHash.get(row.dossier_sha256 ?? "")}
              />
            ))}
          </div>
        </details>
      ) : null}

      {/* Draft Queue */}
      <section className="space-y-3">
        <SectionHeader
          as="h2"
          title="Research draft queue"
          description={`Snapshot ${report.generated_at}. Qualification binds evidence digests and allows writing a local, unsubmitted draft.`}
        />
        {currentJobs.length > 0 ? (
          <JobList
            jobs={currentJobs}
            draftHrefByHash={draftHrefByHash}
            pubHrefByHash={pubHrefByHash}
          />
        ) : (
          <EmptyState
            compact
            title="No active draft jobs in this snapshot"
            description="Targets enter the draft queue only after clearing all ten pillars and chronological holdout validation."
          />
        )}
        {historyJobs.length > 0 ? (
          <details className="pt-1">
            <summary className="cursor-pointer text-xs font-medium text-zinc-600 hover:text-zinc-950">
              Earlier or superseded jobs ({historyJobs.length})
            </summary>
            <div className="mt-2">
              <JobList
                jobs={historyJobs}
                draftHrefByHash={draftHrefByHash}
                pubHrefByHash={pubHrefByHash}
              />
            </div>
          </details>
        ) : null}
      </section>

      {/* Primary Passes */}
      {passed.length > 0 ? (
        <section className="space-y-3">
          <SectionHeader
            as="h2"
            title={`Primary passes (${passed.length})`}
            description="The chronological time-block test predicts held-out astrometry. Passing requires lower pooled RMS error than acceleration alone and positive log-score gain in every block. Open a row to inspect scores and draft blockers."
          />

          <div className="overflow-hidden rounded-md border border-zinc-200 bg-white">
            <div className="hidden grid-cols-[2fr_1fr_1fr_1fr] gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 text-xs font-medium text-zinc-600 sm:grid">
              <span>Gaia DR4 source</span>
              <span>Draft status</span>
              <span>Time-block test</span>
              <span>Blockers</span>
            </div>
            <div className="divide-y divide-zinc-200">
              {passed.map((row) => (
                <SourceRow
                  row={row}
                  key={row.source_id}
                  draftHref={draftHrefByHash.get(row.dossier_sha256 ?? "")}
                  pubHref={pubHrefByHash.get(row.dossier_sha256 ?? "")}
                />
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {rejected.length > 0 ? (
        <details className="overflow-hidden rounded-md border border-zinc-200 bg-white">
          <summary className="cursor-pointer px-4 py-3 text-xs font-medium text-zinc-600 hover:text-zinc-950">
            Outside primary selection ({rejected.length})
          </summary>
          <div className="divide-y divide-zinc-200 border-t border-zinc-200">
            {rejected.map((row) => (
              <SourceRow
                row={row}
                key={row.source_id}
                draftHref={draftHrefByHash.get(row.dossier_sha256 ?? "")}
                pubHref={pubHrefByHash.get(row.dossier_sha256 ?? "")}
              />
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

export default function VerificationPage() {
  const report = readVerification();
  const docs = listResearchDocuments();
  const publications = loadPublicationsCatalog();

  const draftHrefByHash = new Map<string, string>();
  for (const doc of docs) {
    if (doc.currentDraft && doc.dossierHash) {
      draftHrefByHash.set(doc.dossierHash, doc.href);
    }
  }

  const pubHrefByHash = new Map<string, string>();
  for (const draft of publications.candidateDrafts) {
    pubHrefByHash.set(draft.dossierSha256, draft.href);
  }

  return (
    <div className="space-y-8">
      <SectionHeader
        as="h1"
        title={WORKBENCH_COPY.verification.title}
        description={WORKBENCH_COPY.verification.lead}
        meta={
          <>
            <Link href="/catalog" className="editorial-link">
              Candidate catalog
            </Link>
            <Link href="/publications" className="editorial-link">
              Publications and drafts
            </Link>
            <Link href="/research" className="editorial-link">
              Research releases
            </Link>
          </>
        }
      />

      {report === "missing" ? (
        <EmptyState
          tone="unavailable"
          title="Verification snapshot unavailable"
          description={WORKBENCH_COPY.verification.emptyState}
          codeDetail="results/verification-pipeline.json"
        />
      ) : report === "invalid" ? (
        <EmptyState
          tone="error"
          title="Verification snapshot unreadable or inconsistent"
          description="The verification snapshot failed schema validation. Inspect the raw JSON output before acting on qualification decisions."
          codeDetail="results/verification-pipeline.json"
        />
      ) : (
        <Snapshot
          report={report}
          draftHrefByHash={draftHrefByHash}
          pubHrefByHash={pubHrefByHash}
        />
      )}
    </div>
  );
}
