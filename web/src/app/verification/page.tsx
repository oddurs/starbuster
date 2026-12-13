import Link from "next/link";
import { fmtNum } from "@/lib/format";
import { listResearchDocuments } from "@/lib/documents";
import {
  readVerification,
  type Decision,
  type Report,
  type WriterJob,
} from "@/lib/verification";
import {
  StatusPill,
  formatStatusLabel,
  verificationTone,
} from "@/components/StatusPill";

export const dynamic = "force-dynamic";

function JobList({
  jobs,
  draftHrefByHash,
}: {
  jobs: WriterJob[];
  draftHrefByHash: Map<string, string>;
}) {
  return (
    <div className="overflow-x-auto rounded-md border border-zinc-200">
      <table className="w-full min-w-[640px] border-collapse text-left text-xs tnum">
        <thead>
          <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
            <th className="px-3.5 py-2.5 font-medium">Source ID</th>
            <th className="px-3.5 py-2.5 font-medium">Status</th>
            <th className="px-3.5 py-2.5 text-right font-medium">Attempts</th>
            <th className="px-3.5 py-2.5 font-medium">Updated</th>
            <th className="px-3.5 py-2.5 font-medium">Dossier SHA-256</th>
            <th className="px-3.5 py-2.5 text-right font-medium">Draft</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 bg-white">
          {jobs.map((job) => {
            const draftHref = draftHrefByHash.get(job.dossier_sha256);
            return (
              <tr key={job.dossier_sha256} className="hover:bg-zinc-50/70">
                <td className="px-3.5 py-2.5">
                  <code className="font-code text-zinc-900">
                    {job.source_id}
                  </code>
                  {job.last_error ? (
                    <div className="mt-0.5 text-[11px] text-red-700">
                      {job.last_error}
                    </div>
                  ) : null}
                </td>
                <td className="px-3.5 py-2.5">
                  <StatusPill
                    tone={
                      job.status === "written"
                        ? "pass"
                        : job.status === "error"
                          ? "fail"
                          : "neutral"
                    }
                  >
                    {job.status}
                  </StatusPill>
                </td>
                <td className="px-3.5 py-2.5 text-right text-zinc-700">
                  {job.attempts}
                </td>
                <td className="px-3.5 py-2.5 whitespace-nowrap text-zinc-600">
                  {job.updated_at}
                </td>
                <td className="font-code px-3.5 py-2.5 text-[11px] text-zinc-500">
                  {job.dossier_sha256.slice(0, 16)}…
                </td>
                <td className="px-3.5 py-2.5 text-right">
                  {draftHref ? (
                    <Link
                      href={draftHref}
                      className="font-medium text-blue-700 hover:underline"
                    >
                      Read draft
                    </Link>
                  ) : (
                    <span className="text-zinc-400">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SourceRow({
  row,
  draftHref,
}: {
  row: Decision;
  draftHref?: string;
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
            <StatusPill
              tone={
                !row.current
                  ? "warn"
                  : q.status === "READY"
                    ? "pass"
                    : "fail"
              }
            >
              {draftState}
            </StatusPill>
          </span>
          <span>
            <StatusPill tone={verificationTone(v.status)}>
              {formatStatusLabel(v.status)}
            </StatusPill>
          </span>
          <span className="text-zinc-600">
            {failed.length} {failed.length === 1 ? "blocker" : "blockers"}
          </span>
        </span>
      </summary>

      <div className="max-w-3xl space-y-3 border-t border-zinc-100 bg-zinc-50/50 px-4 py-4 text-xs leading-5 text-zinc-700">
        {!row.current ? (
          <p className="font-medium text-amber-900">
            {row.invalidation_reason ?? "Evidence changed."} Re-evaluation
            required. The earlier decision was {q.status.toLowerCase()}. The
            checks below are historical.
          </p>
        ) : null}

        <p className="tnum">
          Primary screen {row.primary_passed ? "passed" : "did not pass"}. Input
          checks: {row.provenance.status.toLowerCase()}.
        </p>

        {p ? (
          <p className="tnum">
            Across {v.n_completed} chronological blocks and {v.n_transits}{" "}
            transits, held-out RMS was {fmtNum(p.orbit_rms_mas, 4)} mas for the
            orbit vs {fmtNum(p.null_rms_mas, 4)} mas for acceleration alone.
            Total log-score gain: {fmtNum(p.delta_log_score)} (smallest block:{" "}
            {fmtNum(p.worst_block_delta_log_score)}).
          </p>
        ) : (
          <p>Time-block test: {v.reason.replaceAll("_", " ")}.</p>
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
              View primary fit
            </Link>
          ) : null}
          {draftHref ? (
            <Link
              className="font-medium text-blue-700 hover:underline"
              href={draftHref}
            >
              Read generated research draft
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
}: {
  report: Report;
  draftHrefByHash: Map<string, string>;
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

  return (
    <div className="space-y-8">
      {/* Compact Summary Strip */}
      <dl className="grid grid-cols-2 gap-6 border-b border-zinc-200 pb-6 sm:grid-cols-4 tnum">
        <div>
          <dt className="text-xs text-zinc-500">Current decisions</dt>
          <dd className="mt-1 text-xl font-semibold text-zinc-950">
            {active.length}
          </dd>
          <dd className="mt-0.5 text-xs text-zinc-500">
            {passed.length} primary passes · {stale.length} stale
          </dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Draft-qualified</dt>
          <dd className="mt-1 text-xl font-semibold text-emerald-700">
            {ready.length}
          </dd>
          <dd className="mt-0.5 text-xs text-zinc-500">
            {active.length - ready.length} blocked
          </dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Time-block passes</dt>
          <dd className="mt-1 text-xl font-semibold text-zinc-950">
            {predictions.length}/{passed.length}
          </dd>
          <dd className="mt-0.5 text-xs text-zinc-500">
            Chronological holdout
          </dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Policy and author</dt>
          <dd className="mt-1 text-sm font-medium text-zinc-950">
            {report.policy_version}
          </dd>
          <dd className="mt-0.5 text-xs text-zinc-500">
            {report.author.name}, {report.author.affiliation}
          </dd>
        </div>
      </dl>

      {stale.length > 0 ? (
        <details className="rounded-md border border-amber-200 bg-amber-50/50">
          <summary className="cursor-pointer px-4 py-3 text-xs font-medium text-amber-900">
            Evidence changed — re-evaluation required ({stale.length})
          </summary>
          <div className="divide-y divide-zinc-200 border-t border-amber-200 bg-white">
            {stale.map((row) => (
              <SourceRow
                row={row}
                key={row.source_id}
                draftHref={draftHrefByHash.get(row.dossier_sha256 ?? "")}
              />
            ))}
          </div>
        </details>
      ) : null}

      {/* Draft Queue */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-zinc-950">
            Research draft queue
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 tnum">
            Snapshot {report.generated_at}. Qualification does not confirm a
            discovery or submit a paper.
          </p>
        </div>
        {currentJobs.length > 0 ? (
          <JobList
            jobs={currentJobs}
            draftHrefByHash={draftHrefByHash}
          />
        ) : (
          <p className="text-xs text-zinc-500">
            No current draft jobs in this snapshot.
          </p>
        )}
        {historyJobs.length > 0 ? (
          <details className="pt-1">
            <summary className="cursor-pointer text-xs font-medium text-zinc-600 hover:text-zinc-950">
              Earlier or unmatched jobs ({historyJobs.length})
            </summary>
            <div className="mt-2">
              <JobList
                jobs={historyJobs}
                draftHrefByHash={draftHrefByHash}
              />
            </div>
          </details>
        ) : null}
      </section>

      {/* Primary Passes */}
      {passed.length > 0 ? (
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-950">
              Primary passes ({passed.length})
            </h2>
            <p className="mt-0.5 max-w-3xl text-xs leading-5 text-zinc-500">
              The time-block test predicts held-out astrometry. A pass requires
              lower pooled RMS error than acceleration alone and positive
              log-score gain in every block. Open a row to inspect scores and
              draft blockers.
            </p>
          </div>

          <div className="rounded-md border border-zinc-200 bg-white">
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
                />
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {rejected.length > 0 ? (
        <details className="rounded-md border border-zinc-200 bg-white">
          <summary className="cursor-pointer px-4 py-3 text-xs font-medium text-zinc-600 hover:text-zinc-950">
            Outside primary selection ({rejected.length})
          </summary>
          <div className="divide-y divide-zinc-200 border-t border-zinc-200">
            {rejected.map((row) => (
              <SourceRow
                row={row}
                key={row.source_id}
                draftHref={draftHrefByHash.get(row.dossier_sha256 ?? "")}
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
  const draftHrefByHash = new Map<string, string>();
  for (const doc of docs) {
    if (doc.currentDraft && doc.dossierHash) {
      draftHrefByHash.set(doc.dossierHash, doc.href);
    }
  }

  return (
    <div className="space-y-8">
      <header className="border-b border-zinc-200 pb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
          Verification and research drafts
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm leading-6 text-zinc-600">
          Evidence provenance binding, chronological held-out astrometry tests,
          and qualification gating for immutable research drafts.
        </p>
      </header>

      {report === "missing" ? (
        <p className="rounded-md border border-zinc-200 bg-zinc-50 p-6 text-sm text-zinc-600">
          No verification snapshot is available. Draft readiness is unknown.
        </p>
      ) : report === "invalid" ? (
        <p
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 p-6 text-sm text-red-800"
        >
          The verification snapshot is unreadable or inconsistent. Check the
          report before using its decisions.
        </p>
      ) : (
        <Snapshot report={report} draftHrefByHash={draftHrefByHash} />
      )}
    </div>
  );
}
