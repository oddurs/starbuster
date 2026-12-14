import type { Metadata } from "next";
import { listResearchDocuments } from "@/lib/documents";
import {
  parsePapersFilters,
  searchParamsRecordToUrlParams,
  type SearchParamsRecord,
} from "@/lib/url-state";
import { PapersBrowser } from "@/components/PapersBrowser";
import {
  ButtonLink,
  Callout,
  EmptyState,
  MetricStrip,
  SectionHeader,
  type MetricStripItem,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Papers and report library",
  description:
    "Tracked repository archive of verification-qualified candidate drafts, dated discovery run dossiers, calibration reports, and engineering standards.",
};

export default async function PapersIndexPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsRecord>;
}) {
  const urlParams = searchParamsRecordToUrlParams(await searchParams);
  const initialFilters = parsePapersFilters(urlParams);
  const documents = listResearchDocuments();
  const draftCount = documents.filter((d) => d.category === "draft").length;
  const runCount = documents.filter((d) => d.category === "run").length;
  const strategyCount = documents.filter(
    (d) => d.category === "strategy"
  ).length;

  const metrics: MetricStripItem[] = [
    {
      label: "Tracked documents",
      value: documents.length,
      detail: "Drafts, run dossiers, and engineering standards",
    },
    {
      label: "Candidate drafts",
      value: draftCount,
      detail: "Immutable drafts with claim ledgers",
    },
    {
      label: "Discovery and engine reports",
      value: runCount,
      detail: "Dated run dossiers and sub-reports",
    },
    {
      label: "Standards and strategy",
      value: strategyCount,
      detail: "Qualification policies and comparisons",
    },
  ];

  return (
    <div className="space-y-8">
      <SectionHeader
        as="h1"
        title="Papers and report library"
        description="Complete tracked archive of verification-qualified candidate drafts, dated discovery run dossiers, calibration studies, and engineering standards."
        actions={
          <ButtonLink href="/publications" size="sm" variant="secondary">
            Publications hub
          </ButtonLink>
        }
      />

      <MetricStrip items={metrics} bordered="bottom" columns={4} />

      <Callout
        tone="info"
        title="Checked companion PDF bundle available"
        actions={
          <>
            <ButtonLink
              href="/publications#companion-reports"
              size="sm"
              variant="secondary"
            >
              Open checked PDF bundle
            </ButtonLink>
            <ButtonLink
              href="/publications#reproducible-figures"
              size="sm"
              variant="secondary"
            >
              Browse 7 vector figures
            </ButtonLink>
          </>
        }
      >
        The three typeset unsubmitted companion reports (13 Dec 2026), their
        SHA-256 sealed LaTeX source bundles, 7 reproducible vector figures, and
        3,878-value claim ledgers live on the Publications hub.
      </Callout>

      {documents.length === 0 ? (
        <EmptyState
          tone="unavailable"
          title="No tracked documents found"
          description="No tracked Markdown reports or verification-qualified drafts are available in the local archive."
        />
      ) : (
        <PapersBrowser documents={documents} initialFilters={initialFilters} />
      )}
    </div>
  );
}
