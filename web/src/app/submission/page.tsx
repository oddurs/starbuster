import Link from "next/link";
import {
  loadExcludedSystemsJson,
  loadFollowupAuditJson,
  loadZenodoJson,
  readPaperArtifact,
} from "@/lib/paper";
import { SubmissionActions } from "@/components/SubmissionActions";
import {
  StatusPill,
  formatStatusLabel,
  verificationTone,
} from "@/components/StatusPill";

export const dynamic = "force-dynamic";

function num(v: unknown, digits = 2): string {
  if (typeof v === "number" && Number.isFinite(v)) return v.toFixed(digits);
  return "—";
}

export default function SubmissionPage() {
  const excludedPayload = loadExcludedSystemsJson();
  const zenodo = loadZenodoJson();
  const followup = loadFollowupAuditJson();
  const rnaasArtifact = readPaperArtifact("rnaas");
  const checksumsArtifact = readPaperArtifact("checksums");

  const nTotalVetted = Number(excludedPayload?.n_total_vetted ?? 0);
  const nPublishable = Number(excludedPayload?.n_publishable ?? 0);
  const nExcluded = Number(excludedPayload?.n_excluded ?? 0);
  const excludedRows = Array.isArray(excludedPayload?.excluded)
    ? (excludedPayload.excluded as Record<string, unknown>[])
    : [];

  const followupTargets =
    followup &&
    typeof followup.targets === "object" &&
    followup.targets !== null
      ? Object.values(
          followup.targets as Record<string, Record<string, unknown>>
        )
      : [];

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="space-y-4 border-b border-zinc-200 pb-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
              Submission bundle
            </h1>
            <p className="mt-1.5 max-w-3xl text-sm leading-6 text-zinc-600">
              Strict publication subset filtered from the vetted Gaia DR4
              catalog (zero verification failures, complete check coverage, zero
              published astrometric NSS orbits, and zero unresolved SB1
              eccentricity discrepancies), paired with AASTeX, Zenodo metadata,
              and SHA-256 checksums.
            </p>
          </div>
          {excludedPayload?.generated_at_utc ? (
            <span className="shrink-0 text-xs text-zinc-500 tnum">
              Generated {String(excludedPayload.generated_at_utc)}
            </span>
          ) : null}
        </div>

        <SubmissionActions />
      </header>

      {/* Summary Counts */}
      <dl className="grid grid-cols-1 gap-6 border-b border-zinc-200 pb-6 sm:grid-cols-3 tnum">
        <div>
          <dt className="text-xs text-zinc-500">Publishable sample</dt>
          <dd className="mt-1 text-2xl font-semibold text-zinc-950">
            {nPublishable}
          </dd>
          <dd className="mt-0.5 text-xs text-zinc-500">
            Clean systems in{" "}
            <code className="font-code text-zinc-700">
              catalog_publishable.ecsv
            </code>
          </dd>
        </div>

        <div>
          <dt className="text-xs text-zinc-500">Transparently excluded</dt>
          <dd className="mt-1 text-2xl font-semibold text-zinc-950">
            {nExcluded}
          </dd>
          <dd className="mt-0.5 text-xs text-zinc-500">
            Documented in{" "}
            <code className="font-code text-zinc-700">
              excluded_systems.json
            </code>
          </dd>
        </div>

        <div>
          <dt className="text-xs text-zinc-500">Total vetted screened</dt>
          <dd className="mt-1 text-2xl font-semibold text-zinc-950">
            {nTotalVetted}
          </dd>
          <dd className="mt-0.5 text-xs text-zinc-500">
            {zenodo?.version
              ? `Bundle v${String(zenodo.version)}`
              : "Bundle v0.1.0"}
          </dd>
        </div>
      </dl>

      {/* Excluded Systems Table */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-zinc-950">
            Excluded systems ({excludedRows.length})
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Systems retained in the main catalog but held out of the strict
            submission subset pending follow-up or complete dilution coverage.
          </p>
        </div>

        <div className="overflow-x-auto rounded-md border border-zinc-200">
          <table className="w-full min-w-[740px] border-collapse text-left text-xs tnum">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <th className="px-3.5 py-2.5 font-medium">Candidate</th>
                <th className="px-3.5 py-2.5 text-right font-medium">P (d)</th>
                <th className="px-3.5 py-2.5 text-right font-medium">e</th>
                <th className="px-3.5 py-2.5 font-medium">Verification</th>
                <th className="px-3.5 py-2.5 font-medium">DR4 NSS</th>
                <th className="px-3.5 py-2.5 font-medium">Exclusion reasons</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 bg-white">
              {excludedRows.map((row) => {
                const sid = String(row.source_id ?? "");
                const reasons = Array.isArray(row.exclusion_reasons)
                  ? (row.exclusion_reasons as string[])
                  : [];
                const status = String(row.verification_status ?? "UNKNOWN");
                return (
                  <tr key={sid} className="hover:bg-zinc-50/70">
                    <td className="px-3.5 py-2.5">
                      <Link
                        href={`/star/${sid}`}
                        className="font-medium text-blue-700 hover:underline"
                      >
                        {row.designation ? `${String(row.designation)} · ` : ""}
                        <code className="font-code text-[11px]">{sid}</code>
                      </Link>
                      {row.simbad_id ? (
                        <div className="mt-0.5 text-[11px] text-zinc-500">
                          {String(row.simbad_id)}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3.5 py-2.5 text-right text-zinc-800">
                      {num(row.period, 2)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right text-zinc-700">
                      {num(row.eccentricity, 3)}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <StatusPill tone={verificationTone(status)}>
                        {formatStatusLabel(status)}
                      </StatusPill>
                    </td>
                    <td className="font-code px-3.5 py-2.5 text-[11px] text-zinc-600">
                      {String(row.publication_status ?? "UNKNOWN")}
                    </td>
                    <td className="font-code px-3.5 py-2.5 text-[11px] text-zinc-600">
                      {reasons.join(", ") || "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Follow-up Audit (when cached) */}
      {followupTargets.length > 0 ? (
        <section className="space-y-3 border-t border-zinc-200 pt-6">
          <h2 className="text-base font-semibold tracking-tight text-zinc-950">
            Archival follow-up audit ({followupTargets.length} targets)
          </h2>
          <div className="overflow-x-auto rounded-md border border-zinc-200">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs tnum">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                  <th className="px-3.5 py-2.5 font-medium">Target</th>
                  <th className="px-3.5 py-2.5 font-medium">TIC</th>
                  <th className="px-3.5 py-2.5 font-medium">Catalog checks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 bg-white">
                {followupTargets.map((item, idx) => {
                  const ticNearest = (
                    item.tic as Record<string, unknown> | undefined
                  )?.nearest as Record<string, unknown> | undefined;
                  return (
                    <tr key={idx}>
                      <td className="font-code px-3.5 py-2 text-zinc-900">
                        {String(item.designation ?? item.source_id ?? idx)}
                      </td>
                      <td className="font-code px-3.5 py-2 text-zinc-700">
                        {ticNearest?.TIC ? `TIC ${String(ticNearest.TIC)}` : "—"}
                      </td>
                      <td className="px-3.5 py-2 text-zinc-600">
                        {String(item.summary ?? "Recorded in followup_audit.json")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Checksums & Manuscript Source Previews */}
      <div className="grid grid-cols-1 gap-6 border-t border-zinc-200 pt-6 lg:grid-cols-2">
        {checksumsArtifact ? (
          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-zinc-950">
              SHA-256 integrity manifest
            </h2>
            <pre className="font-code max-h-64 overflow-auto rounded-md border border-zinc-200 bg-zinc-50 p-3.5 text-[11px] leading-5 text-zinc-700">
              {checksumsArtifact.content}
            </pre>
          </section>
        ) : null}

        {rnaasArtifact ? (
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-950">
                AASTeX manuscript source
              </h2>
              <Link
                href="/paper"
                className="text-xs font-medium text-blue-700 hover:underline"
              >
                Open manuscript view
              </Link>
            </div>
            <pre className="font-code max-h-64 overflow-auto rounded-md border border-zinc-200 bg-zinc-50 p-3.5 text-[11px] leading-5 text-zinc-700">
              {rnaasArtifact.content.slice(0, 3500)}
              {rnaasArtifact.content.length > 3500 ? "\n…" : ""}
            </pre>
          </section>
        ) : null}
      </div>
    </div>
  );
}
