import Link from "next/link";
import { fmtNum } from "@/lib/format";
import { readVerification, type Decision, type Report, type WriterJob } from "@/lib/verification";

export const dynamic = "force-dynamic";

function JobList({ jobs }: { jobs: WriterJob[] }) {
  return (
    <ul>
      {jobs.map((job) => (
        <li key={job.dossier_sha256} className="mt-2 border-t border-slate-800 pt-2">
          <span className="font-mono">{job.source_id}</span> · {job.status} · {job.attempts} {job.attempts === 1 ? "attempt" : "attempts"} · {job.updated_at}
          {job.last_error ? <p>Last error · {job.last_error}</p> : null}
          <p className="text-xs text-slate-400">Dossier SHA-256 <code className="break-all">{job.dossier_sha256}</code></p>
        </li>
      ))}
    </ul>
  );
}

function Source({ row }: { row: Decision }) {
  const { qualification: q, validation: v } = row;
  const p = v.pooled;
  const failed = q.checks.filter((check) => !check.satisfied);
  return (
    <details id={row.source_id} className="border-t border-slate-700">
      <summary className="cursor-pointer text-sky-300 hover:text-sky-200">
        <span className="inline-grid w-[calc(100%-1.5rem)] grid-cols-2 gap-1 py-3 align-middle text-slate-200 sm:grid-cols-[2fr_1fr_1fr_1fr]">
          <span className="col-span-2 font-mono text-sky-300 sm:col-span-1">{row.source_id}</span>
          <span><span className="sm:hidden">Draft · </span>{!row.current ? "Stale" : q.status === "READY" ? "Ready" : "Blocked"}</span>
          <span><span className="sm:hidden">Test · </span>{v.status.toLowerCase()}</span>
          <span>{failed.length} {failed.length === 1 ? "blocker" : "blockers"}</span>
        </span>
      </summary>
      <div className="max-w-3xl space-y-3 pb-5 sm:pl-4">
        {!row.current ? (
          <p className="font-medium text-slate-100">
            {row.invalidation_reason ?? "Evidence changed."} Re-evaluation required.
            The earlier decision was {q.status.toLowerCase()}. The checks below are historical.
          </p>
        ) : null}
        <p>Primary screen {row.primary_passed ? "passed" : "did not pass"}. Input checks · {row.provenance.status.toLowerCase()}.</p>
        {p ? (
          <p>
            Across {v.n_completed} time blocks and {v.n_transits} transits, the held-out
            RMS was {fmtNum(p.orbit_rms_mas, 4)} mas for the orbit and {fmtNum(p.null_rms_mas, 4)} mas
            for acceleration alone. The total log score gain was {fmtNum(p.delta_log_score)}.
            The smallest block gain was {fmtNum(p.worst_block_delta_log_score)}.
          </p>
        ) : <p>Time-block test · {v.reason.replaceAll("_", " ")}</p>}
        {failed.length ? (
          <>
            <h3 className="font-medium text-slate-100">Draft blockers</h3>
            <ul className="space-y-2">
              {failed.map((check) => (
                <li key={check.name}>
                  <span className="font-medium text-slate-100">
                    {check.name.replaceAll(/[._]/g, " ")} · {check.status.toLowerCase()}
                  </span>
                  <p>{check.detail}</p>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>{q.allowed_claims.join(" ")}</p>
        )}
        <p>{q.submission_blockers.join(" ")}</p>
        {row.current && row.primary_passed ? (
          <Link className="inline-block text-sky-300 underline underline-offset-4" href={`/star/${row.source_id}`}>
            View primary fit
          </Link>
        ) : null}
      </div>
    </details>
  );
}

function Snapshot({ report }: { report: Report }) {
  const active = report.rows.filter((row) => row.current);
  const stale = report.rows.filter((row) => !row.current);
  const passed = active.filter((row) => row.primary_passed);
  const rejected = active.filter((row) => !row.primary_passed);
  const ready = passed.filter((row) => row.qualification.status === "READY");
  const predictions = passed.filter((row) => row.validation.status === "PASS");
  const current = report.writer_jobs.filter((job) => job.status !== "superseded" &&
    ready.some((row) => row.source_id === job.source_id && row.dossier_sha256 === job.dossier_sha256));
  const history = report.writer_jobs.filter((job) => !current.includes(job));
  passed.sort((a, b) => a.qualification.reasons.length - b.qualification.reasons.length);

  return (
    <>
      <p className="mt-2 text-slate-400">Snapshot {report.generated_at} · Policy {report.policy_version}</p>
      <p className="mt-4 max-w-3xl">
        Of {active.length} sources with current decisions, {passed.length} passed primary screening.
        {" "}{ready.length} qualified for a research draft and {active.length - ready.length} were blocked.
        Qualification does not confirm a discovery or submit a paper.
      </p>
      {stale.length ? (
        <details className="mt-4 border-t border-slate-700">
          <summary className="cursor-pointer py-3 text-sky-300">
            Evidence changed · Re-evaluation required ({stale.length})
          </summary>
          <p className="mb-3">These historical decisions are excluded from current counts.</p>
          {stale.map((row) => <Source row={row} key={row.source_id} />)}
        </details>
      ) : null}
      <h2 className="mt-6 text-lg font-semibold text-slate-100">Draft queue</h2>
      <p>Author · {report.author.name}, {report.author.affiliation}</p>
      {current.length ? <JobList jobs={current} /> : <p>No current draft jobs in this snapshot.</p>}
      {history.length ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-sky-300">Earlier or unmatched jobs ({history.length})</summary>
          <JobList jobs={history} />
        </details>
      ) : null}
      <h2 className="mt-6 text-lg font-semibold text-slate-100">Primary passes ({passed.length})</h2>
      {passed.length ? (
        <>
          <p className="mt-2 mb-4 max-w-3xl">
            The time-block test predicts held-out astrometry. {predictions.length} of {passed.length} sources
            passed this test. A pass requires lower pooled
            root mean square (RMS) error than acceleration alone and positive log score
            gain in every block. The test reuses the selected targets. Open a source to
            inspect its scores and any draft blockers.
          </p>
          <div className="hidden grid-cols-[2fr_1fr_1fr_1fr] gap-1 pb-2 pl-4 pr-2 font-medium sm:grid">
            <span>Gaia DR4 source</span><span>Draft</span><span>Time-block test</span><span>Checks</span>
          </div>
          {passed.map((row) => <Source row={row} key={row.source_id} />)}
        </>
      ) : null}
      {rejected.length ? (
        <details className="mt-4 border-t border-slate-700">
          <summary className="cursor-pointer py-3 text-sky-300">Outside the primary selection ({rejected.length})</summary>
          {rejected.map((row) => <Source row={row} key={row.source_id} />)}
        </details>
      ) : null}
    </>
  );
}

export default function VerificationPage() {
  const report = readVerification();
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 text-sm leading-relaxed text-slate-300 tabular-nums [overflow-wrap:anywhere] sm:px-6 lg:px-8">
      <Link href="/" className="text-sky-300 underline underline-offset-4">Back to catalog</Link>
      <h1 className="mt-5 text-2xl font-semibold text-slate-100 sm:text-3xl">Verification and research drafts</h1>
      {report === "missing" ? (
        <p className="mt-4">No verification snapshot is available. Draft readiness is unknown.</p>
      ) : report === "invalid" ? (
        <p className="mt-4" role="alert">The verification snapshot is unreadable or inconsistent. Check the report before using its decisions.</p>
      ) : <Snapshot report={report} />}
    </main>
  );
}
