import type { Metadata } from "next";
import { listResearchDocuments } from "@/lib/documents";
import { loadPublicationsCatalog } from "@/lib/publications";
import { loadLiveCatalog } from "@/lib/results";
import { WORKBENCH_COPY } from "@/lib/copy";
import {
  buildVerificationExplorerData,
  readVerification,
} from "@/lib/verification";
import {
  parseVerificationFilters,
  searchParamsRecordToUrlParams,
  type SearchParamsRecord,
} from "@/lib/url-state";
import { EmptyState, SectionHeader } from "@/components/ui";
import { VerificationExplorer } from "@/components/VerificationExplorer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: WORKBENCH_COPY.verification.title,
  description: WORKBENCH_COPY.verification.lead,
};

export default async function VerificationPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsRecord>;
}) {
  const urlParams = searchParamsRecordToUrlParams(await searchParams);
  const report = readVerification();

  if (report === "missing" || report === "invalid") {
    return (
      <div className="space-y-8">
        <SectionHeader
          as="h1"
          title={WORKBENCH_COPY.verification.title}
          description={WORKBENCH_COPY.verification.lead}
        />

        {report === "missing" ? (
          <EmptyState
            tone="unavailable"
            title="Verification snapshot unavailable"
            description={WORKBENCH_COPY.verification.emptyState}
            codeDetail="results/verification-pipeline.json"
          />
        ) : (
          <EmptyState
            tone="error"
            title="Verification snapshot unreadable or inconsistent"
            description="The verification snapshot failed schema validation. Inspect the raw JSON output before acting on qualification decisions."
            codeDetail="results/verification-pipeline.json"
          />
        )}
      </div>
    );
  }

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

  const designationBySourceId = new Map<string, string | null>();
  try {
    const catalog = loadLiveCatalog();
    for (const d of catalog.discoveries) {
      if (d.designation) {
        designationBySourceId.set(d.source_id, d.designation);
      }
    }
  } catch {
    // Designations are optional enrichment when the live catalog is absent.
  }

  const explorerData = buildVerificationExplorerData(report, {
    draftHrefByHash,
    pubHrefByHash,
    designationBySourceId,
  });

  const initialFilters = parseVerificationFilters(urlParams);

  return (
    <div className="space-y-8">
      <SectionHeader
        as="h1"
        title={WORKBENCH_COPY.verification.title}
        description={WORKBENCH_COPY.verification.lead}
      />

      <VerificationExplorer
        data={explorerData}
        initialFilters={initialFilters}
      />
    </div>
  );
}
