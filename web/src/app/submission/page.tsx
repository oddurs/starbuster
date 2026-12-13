import type { Metadata } from "next";
import Link from "next/link";
import {
  loadExcludedSystemsJson,
  loadZenodoJson,
  readPaperArtifact,
} from "@/lib/paper";
import { SubmissionActions } from "@/components/SubmissionActions";
import {
  Badge,
  ButtonLink,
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
  title: "Unsubmitted draft bundle",
  description:
    "Checksum-verified snapshot of the unsubmitted Gaia DR4 draft bundle, exclusion manifest, and AASTeX source.",
};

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
    return (
      <div role="alert" className="space-y-6">
        <SectionHeader
          as="h1"
          title="Unsubmitted draft bundle"
          description="Checksum-verified local draft export."
        />
        <EmptyState
          tone="error"
          title="Draft bundle unavailable"
          description="Check the files, selection counts, and SHA-256 checksums in results/submission/."
          codeDetail="results/submission/SHA256SUMS.txt"
        />
      </div>
    );
  }

  const nTotalVetted = Number(excludedPayload.n_total_vetted);
  const nPublishable = Number(excludedPayload.n_publishable);
  const nExcluded = Number(excludedPayload.n_excluded);
  const excludedRows = excludedPayload.excluded as Record<string, unknown>[];

  const bundleDescription = `${
    excludedPayload.status === "DRAFT_UNSUBMITTED"
      ? "This snapshot records the draft selection at export time."
      : "This archived selection predates the current research draft policy."
  } Counts apply only to this snapshot. Checksums test file consistency. They cannot establish author approval or confirm a discovery.`;

  const metrics: MetricStripItem[] = [
    {
      label: "Included in this draft",
      value: nPublishable,
      tone: nPublishable > 0 ? "pass" : "default",
      detail: (
        <>
          Candidate rows in{" "}
          <code className="font-code text-zinc-700">
            catalog_publishable.ecsv
          </code>
        </>
      ),
    },
    {
      label: "Excluded from this draft",
      value: nExcluded,
      detail: (
        <>
          Documented in{" "}
          <code className="font-code text-zinc-700">excluded_systems.json</code>
        </>
      ),
    },
    {
      label: "Screening passes",
      value: nTotalVetted,
      detail: zenodo?.version
        ? `Bundle v${String(zenodo.version)}`
        : "Version unavailable",
    },
  ];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="space-y-4 border-b border-zinc-200 pb-6">
        <SectionHeader
          as="h1"
          bordered={false}
          title="Unsubmitted draft bundle"
          description={bundleDescription}
          meta={
            <>
              {excludedPayload.generated_at_utc ? (
                <span>Generated {String(excludedPayload.generated_at_utc)}</span>
              ) : null}
              <Link href="/publications" className="editorial-link">
                Publications hub
              </Link>
              <Link href="/paper" className="editorial-link">
                Manuscript view
              </Link>
              <Link href="/catalog" className="editorial-link">
                Candidate catalog
              </Link>
            </>
          }
          actions={
            <ButtonLink href="/publications" size="sm" variant="secondary">
              Formatted publications view
            </ButtonLink>
          }
        />

        <SubmissionActions />
      </div>

      <MetricStrip items={metrics} bordered="bottom" columns={3} />

      {/* Excluded Systems Table */}
      <section className="space-y-3">
        <SectionHeader
          as="h2"
          title={`Excluded systems (${excludedRows.length})`}
          description="The export records these exclusions and their reasons."
        />

        {excludedRows.length === 0 ? (
          <EmptyState
            compact
            title="No excluded systems recorded"
            description="No screening passes were excluded in this snapshot."
          />
        ) : (
          <DataTable
            caption="Screening passes excluded from this draft bundle snapshot"
            minWidthClassName="min-w-[740px]"
            className="text-xs tnum"
          >
            <DataTableHead>
              <tr>
                <DataTableHeaderCell>Candidate</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Period (d)</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Eccentricity</DataTableHeaderCell>
                <DataTableHeaderCell>Verification</DataTableHeaderCell>
                <DataTableHeaderCell>DR4 NSS</DataTableHeaderCell>
                <DataTableHeaderCell>Exclusion reasons</DataTableHeaderCell>
              </tr>
            </DataTableHead>
            <DataTableBody>
              {excludedRows.map((row) => {
                const sid = String(row.source_id ?? "");
                const reasons = Array.isArray(row.exclusion_reasons)
                  ? (row.exclusion_reasons as string[])
                  : [];
                const status = String(row.verification_status ?? "UNKNOWN");
                return (
                  <DataTableRow key={sid} interactive>
                    <DataTableCell>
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
                    </DataTableCell>
                    <DataTableNumericCell>
                      {num(row.period, 2)}
                    </DataTableNumericCell>
                    <DataTableNumericCell muted>
                      {num(row.eccentricity, 3)}
                    </DataTableNumericCell>
                    <DataTableCell nowrap>
                      <Badge tone={verificationTone(status)}>
                        {formatStatusLabel(status)}
                      </Badge>
                    </DataTableCell>
                    <DataTableCodeCell muted>
                      {String(row.publication_status ?? "UNKNOWN")}
                    </DataTableCodeCell>
                    <DataTableCell
                      muted
                      className="min-w-44 break-all text-[11px]"
                    >
                      {reasons.join(", ") || "—"}
                    </DataTableCell>
                  </DataTableRow>
                );
              })}
            </DataTableBody>
          </DataTable>
        )}
      </section>

      {/* Checksums & Manuscript Source Previews */}
      <div className="grid grid-cols-1 gap-6 border-t border-zinc-200 pt-6 lg:grid-cols-2">
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-zinc-950">
            SHA-256 integrity manifest
          </h2>
          <pre className="font-code max-h-64 overflow-auto rounded-md border border-zinc-200 bg-zinc-50 p-3.5 text-[11px] leading-5 text-zinc-700">
            {checksumsArtifact.content}
          </pre>
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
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
      </div>
    </div>
  );
}
