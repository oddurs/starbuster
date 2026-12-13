import Link from "next/link";
import { loadLiveCatalog } from "@/lib/results";
import { loadExcludedSystemsJson, readPaperArtifact } from "@/lib/paper";
import { listResearchDocuments } from "@/lib/documents";
import { PaperLayoutShell } from "@/components/PaperLayoutShell";
import { StatusPill } from "@/components/StatusPill";

export const dynamic = "force-dynamic";

export default function PaperPreviewPage() {
  const catalog = loadLiveCatalog();
  const excludedPayload = loadExcludedSystemsJson();
  const rnaas = readPaperArtifact("rnaas");
  const allDocs = listResearchDocuments();
  const drafts = allDocs.filter((d) => d.category === "draft");

  const archived =
    !excludedPayload ||
    excludedPayload.n_total_vetted !== catalog.discoveries.length ||
    catalog.discoveries.some(
      (row) => row.verification && "coverage_status" in row.verification
    );

  const archivedAt =
    typeof excludedPayload?.generated_at_utc === "string"
      ? excludedPayload.generated_at_utc.slice(0, 10)
      : null;

  return (
    <div className="space-y-8">
      <header className="border-b border-zinc-200 pb-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
            Manuscript
          </h1>
          <StatusPill tone={archived ? "warn" : "neutral"}>
            {archived ? "Archived draft" : "Current draft"}
          </StatusPill>
        </div>
        <p className="mt-1.5 max-w-3xl text-sm leading-6 text-zinc-600">
          AASTeX 6.31 manuscript export generated from the submission bundle,
          alongside individual verification-qualified research drafts.
        </p>
      </header>

      {archived ? (
        <section className="max-w-2xl space-y-4">
          <div className="rounded-md border border-amber-200 bg-amber-50/70 p-4 text-sm leading-6 text-amber-950">
            The catalog-wide manuscript template corresponds to an earlier
            catalog snapshot{archivedAt ? ` (${archivedAt})` : ""}. Its counts
            and selection prose apply only to that snapshot. Use the generated
            per-source drafts below or read the live run dossiers in the
            library.
          </div>

          <div className="flex flex-wrap items-center gap-4 text-sm">
            <a
              href="/api/export/rnaas"
              download="manuscript_rnaas.tex"
              className="font-medium text-blue-700 hover:underline"
            >
              Download manuscript (.tex)
            </a>
            <Link
              href="/papers"
              className="font-medium text-blue-700 hover:underline"
            >
              Open papers and reports library
            </Link>
            <Link
              href="/submission"
              className="font-medium text-blue-700 hover:underline"
            >
              Inspect submission bundle
            </Link>
          </div>
        </section>
      ) : null}

      {/* Per-source Research Drafts */}
      {drafts.length > 0 ? (
        <section className="space-y-3 border-t border-zinc-200 pt-6">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-950">
              Verification-qualified research drafts ({drafts.length})
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Immutable drafts dispatched by the qualification pipeline with
              machine-checked claim ledgers.
            </p>
          </div>

          <div className="divide-y divide-zinc-200 border-y border-zinc-200">
            {drafts.map((draft) => (
              <div
                key={draft.relPath}
                className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <Link
                    href={draft.href}
                    className="text-sm font-medium text-zinc-950 hover:text-blue-700"
                  >
                    {draft.title}
                  </Link>
                  <div className="mt-0.5 text-xs text-zinc-500 tnum">
                    <code className="font-code text-[11px]">{draft.relPath}</code>{" "}
                    · {draft.readMinutes} min read
                  </div>
                </div>
                <Link
                  href={draft.href}
                  className="shrink-0 text-xs font-medium text-blue-700 hover:underline"
                >
                  Read draft
                </Link>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Printable LaTeX Sheet */}
      {rnaas ? (
        <section className="space-y-3 border-t border-zinc-200 pt-6">
          <h2 className="text-base font-semibold tracking-tight text-zinc-950">
            AASTeX source preview
          </h2>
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
