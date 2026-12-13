import type { Metadata } from "next";
import Link from "next/link";
import { loadExcludedSystemsJson, readPaperArtifact } from "@/lib/paper";
import { listResearchDocuments } from "@/lib/documents";
import { loadPublicationsCatalog } from "@/lib/publications";
import { PaperLayoutShell } from "@/components/PaperLayoutShell";
import {
  Badge,
  ButtonLink,
  Callout,
  EmptyState,
  SectionHeader,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Manuscript source preview",
  description:
    "Catalog manuscript source and current per-source research drafts requiring author review.",
};

export default function PaperPreviewPage() {
  const excludedPayload = loadExcludedSystemsJson();
  const rnaas = readPaperArtifact("rnaas");
  const allDocs = listResearchDocuments();
  const drafts = allDocs.filter((d) => d.currentDraft);
  const pubCatalog = loadPublicationsCatalog();
  const pubDraftByHash = new Map(
    pubCatalog.candidateDrafts.map((d) => [d.dossierSha256, d.href])
  );

  const archivedAt =
    typeof excludedPayload?.generated_at_utc === "string"
      ? excludedPayload.generated_at_utc.slice(0, 10)
      : null;

  return (
    <div className="space-y-8">
      <SectionHeader
        as="h1"
        title="Manuscript source"
        description="Catalog manuscript and individual research drafts. All require author review."
        meta={
          <>
            <Badge tone="warn">Unsubmitted</Badge>
            <Link href="/publications" className="editorial-link">
              Formatted publications hub
            </Link>
            <Link href="/submission" className="editorial-link">
              Draft bundle
            </Link>
            <Link href="/papers" className="editorial-link">
              Full report library
            </Link>
          </>
        }
        actions={
          <ButtonLink href="/publications" size="sm" variant="secondary">
            Open publications view
          </ButtonLink>
        }
      />

      {rnaas && excludedPayload ? (
        <Callout
          tone="warn"
          title="Unsubmitted snapshot"
          actions={
            <>
              <ButtonLink
                href="/api/export/rnaas"
                download="manuscript_rnaas.tex"
                size="sm"
                variant="secondary"
              >
                Download manuscript (.tex)
              </ButtonLink>
              <ButtonLink href="/papers" size="sm" variant="secondary">
                Open report library
              </ButtonLink>
              <ButtonLink href="/submission" size="sm" variant="secondary">
                Inspect draft bundle
              </ButtonLink>
            </>
          }
        >
          Selection and claims in the catalog manuscript apply only to the
          archived snapshot{archivedAt ? ` (${archivedAt})` : ""}. Check current
          evidence in the verification report before using any result.
        </Callout>
      ) : (
        <div role="alert">
          <EmptyState
            tone="error"
            title="Catalog manuscript missing or integrity check failed"
            description="Check the draft bundle files, selection counts, and SHA-256 checksums before inspecting manuscript source."
            codeDetail="results/submission/manuscript_rnaas.tex"
          />
        </div>
      )}

      {/* Per-source Research Drafts */}
      {drafts.length > 0 ? (
        <section className="space-y-3 border-t border-zinc-200 pt-6">
          <SectionHeader
            as="h2"
            title={`Current research drafts (${drafts.length})`}
            description="Each draft matches a current written dossier in the verification report."
          />

          <div className="divide-y divide-zinc-200 border-y border-zinc-200">
            {drafts.map((draft) => {
              const pubHref = draft.dossierHash
                ? pubDraftByHash.get(draft.dossierHash)
                : undefined;
              return (
                <div
                  key={draft.relPath}
                  className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <Link
                      href={pubHref ?? draft.href}
                      className="text-sm font-medium text-zinc-950 hover:text-blue-700"
                    >
                      {draft.title}
                    </Link>
                    <div className="mt-0.5 text-xs text-zinc-500 tnum">
                      <code className="font-code break-all text-[11px]">
                        {draft.relPath}
                      </code>{" "}
                      · {draft.readMinutes} min read
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-3 text-xs">
                    {pubHref ? (
                      <Link
                        href={pubHref}
                        className="font-medium text-blue-700 hover:underline"
                      >
                        Publication view
                      </Link>
                    ) : null}
                    <Link
                      href={draft.href}
                      className="font-medium text-blue-700 hover:underline"
                    >
                      Raw dossier
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Printable LaTeX Sheet */}
      {rnaas && excludedPayload ? (
        <section className="space-y-3 border-t border-zinc-200 pt-6">
          <SectionHeader
            as="h2"
            title="AASTeX source preview"
            description="Raw LaTeX source with single/two-column print preview and checksum-verified bundle exports."
          />
          <PaperLayoutShell>
            <div className="mb-4 border-b border-zinc-200 pb-3 text-xs text-zinc-500">
              <code className="font-code">
                results/submission/manuscript_rnaas.tex
              </code>
            </div>
            <pre className="font-code whitespace-pre-wrap text-xs leading-5 text-zinc-800">
              {rnaas.content}
            </pre>
          </PaperLayoutShell>
        </section>
      ) : null}
    </div>
  );
}
