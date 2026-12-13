import Link from "next/link";
import {
  loadExcludedSystemsJson,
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
  const rnaasArtifact = readPaperArtifact("rnaas");
  const checksumsArtifact = readPaperArtifact("checksums");

  if (!excludedPayload || !rnaasArtifact || !checksumsArtifact) {
    return <p role="alert">Draft bundle unavailable. Check the files, selection counts and SHA-256 checksums.</p>;
  }

  const nTotalVetted = Number(excludedPayload.n_total_vetted);
  const nPublishable = Number(excludedPayload.n_publishable);
  const nExcluded = Number(excludedPayload.n_excluded);
  const excludedRows = excludedPayload.excluded as Record<string, unknown>[];

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="space-y-4 border-b border-zinc-200 pb-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
              Unsubmitted draft bundle
            </h1>
            <p className="mt-1.5 max-w-3xl text-sm leading-6 text-zinc-600">
              {excludedPayload.status === "DRAFT_UNSUBMITTED"
                ? "This snapshot records the draft selection at export time."
                : "This archived selection predates the current research draft policy."}{" "}
              Counts apply only to this snapshot. Checksums test file consistency.
              They cannot establish author approval or confirm a discovery.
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
          <dt className="text-xs text-zinc-500">Included in this draft</dt>
          <dd className="mt-1 text-2xl font-semibold text-zinc-950">
            {nPublishable}
          </dd>
          <dd className="mt-0.5 text-xs text-zinc-500">
            Candidate rows in{" "}
            <code className="font-code text-zinc-700">
              catalog_publishable.ecsv
            </code>
          </dd>
        </div>

        <div>
          <dt className="text-xs text-zinc-500">Excluded from this draft</dt>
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
          <dt className="text-xs text-zinc-500">Screening passes</dt>
          <dd className="mt-1 text-2xl font-semibold text-zinc-950">
            {nTotalVetted}
          </dd>
          <dd className="mt-0.5 text-xs text-zinc-500">
            {zenodo?.version
              ? `Bundle v${String(zenodo.version)}`
              : "Version unavailable"}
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
            The export records these exclusions and their reasons.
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
                    <td className="min-w-44 break-all px-3.5 py-2.5 text-[11px] text-zinc-600">
                      {reasons.join(", ") || "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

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
