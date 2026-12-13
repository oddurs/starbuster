import type { Metadata } from "next";
import Link from "next/link";
import { listResearchDocuments } from "@/lib/documents";
import { PapersBrowser } from "@/components/PapersBrowser";
import {
  ButtonLink,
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

export default function PapersIndexPage() {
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
      detail: "Loaded directly from docs/ and results/",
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
        description="Complete tracked repository archive of verification-qualified candidate drafts, dated discovery run dossiers, calibration studies, and engineering standards."
        meta={
          <>
            <Link href="/research" className="editorial-link">
              Curated research releases
            </Link>
            <Link href="/publications" className="editorial-link">
              Publications hub
            </Link>
            <Link href="/paper" className="editorial-link">
              AASTeX manuscript source
            </Link>
          </>
        }
        actions={
          <ButtonLink href="/publications" size="sm" variant="secondary">
            Publications hub
          </ButtonLink>
        }
      />

      <MetricStrip items={metrics} bordered="bottom" columns={4} />

      {documents.length === 0 ? (
        <EmptyState
          tone="unavailable"
          title="No tracked documents found"
          description="No Markdown reports or verification-qualified drafts were discovered in docs/ or results/."
        />
      ) : (
        <PapersBrowser documents={documents} />
      )}
    </div>
  );
}
