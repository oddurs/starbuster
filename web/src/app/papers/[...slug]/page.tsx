import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import {
  buildRelPathToHrefMap,
  getResearchDocumentBySlug,
  listResearchDocuments,
} from "@/lib/documents";
import { getPublicationBySlug } from "@/lib/publications";
import { MarkdownArticle } from "@/components/MarkdownArticle";
import {
  Badge,
  ButtonLink,
  Callout,
  DataTable,
  DataTableBody,
  DataTableCodeCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
  SectionHeader,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export async function generateMetadata(context: {
  params: Promise<{ slug: string[] }>;
}): Promise<Metadata> {
  const { slug } = await context.params;
  const doc = getResearchDocumentBySlug(slug);
  if (!doc) {
    return { title: "Document not found" };
  }
  return {
    title: doc.title,
    description: doc.excerpt || doc.relPath,
  };
}

function formatFactValue(value: unknown, unit?: string): string {
  if (typeof value === "number") {
    const formatted = Number.isInteger(value)
      ? String(value)
      : Math.abs(value) >= 100
        ? value.toFixed(2)
        : value.toFixed(4);
    return unit ? `${formatted} ${unit}` : formatted;
  }
  const str = String(value ?? "—");
  return unit ? `${str} ${unit}` : str;
}

export default async function PaperDocumentPage(context: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = await context.params;
  const doc = getResearchDocumentBySlug(slug);
  if (!doc) {
    notFound();
  }

  const allDocs = listResearchDocuments();
  const pathToHref = buildRelPathToHrefMap(allDocs);
  const pubDraft =
    doc.category === "draft" && doc.sourceId
      ? getPublicationBySlug(`draft-${doc.sourceId}`)
      : null;

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <nav
        aria-label="Document path"
        className="no-print flex flex-wrap items-center gap-2 text-xs text-zinc-500"
      >
        <Link
          href="/papers"
          className="inline-flex items-center gap-1 font-medium text-zinc-600 hover:text-zinc-950"
        >
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
          <span>Report library</span>
        </Link>
        {doc.parent ? (
          <>
            <span className="text-zinc-300">/</span>
            <Link
              href={doc.parent.href}
              className="text-zinc-600 hover:text-zinc-950"
            >
              {doc.parent.title}
            </Link>
          </>
        ) : null}
        <span className="text-zinc-300">/</span>
        <span className="font-code text-zinc-500" title={doc.relPath}>
          {doc.sourceId ? `drafts/${doc.sourceId}` : doc.relPath}
        </span>
      </nav>

      {/* Document Header */}
      <SectionHeader
        as="h1"
        title={doc.title}
        meta={
          <>
            <Badge tone={doc.category === "draft" ? "accent" : "neutral"}>
              {doc.categoryLabel}
            </Badge>
            {doc.category === "draft" ? (
              <Badge tone="neutral">Unsubmitted</Badge>
            ) : null}
            {doc.date ? <span>{doc.date}</span> : null}
            <span>
              {doc.readMinutes} min read · {doc.wordCount.toLocaleString()}{" "}
              words
            </span>
            {doc.sourceId ? (
              <>
                <span>
                  Source{" "}
                  <code className="font-code text-zinc-900">
                    {doc.sourceId}
                  </code>
                </span>
                <Link
                  href={`/star/${doc.sourceId}`}
                  className="font-medium text-blue-700 hover:underline"
                >
                  Inspect star dossier
                </Link>
                <Link
                  href={`/verification#${doc.sourceId}`}
                  className="font-medium text-blue-700 hover:underline"
                >
                  Verification decision
                </Link>
              </>
            ) : null}
            <Link href="/research" className="editorial-link">
              Research releases
            </Link>
            <Link href="/publications" className="editorial-link">
              Publications hub
            </Link>
          </>
        }
        actions={
          pubDraft && doc.sourceId ? (
            <ButtonLink
              href={`/publications/draft-${doc.sourceId}`}
              size="sm"
              variant="secondary"
            >
              Formatted publication view
            </ButtonLink>
          ) : undefined
        }
      />

      {/* Reading Layout: Main 68ch Column + Clean Outline Rail */}
      <div className="grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_240px]">
        <article className="min-w-0 max-w-[68ch]">
          <MarkdownArticle
            markdown={doc.content}
            currentRelPath={doc.relPath}
            pathToHref={pathToHref}
            stripFirstH1
          />

          {/* Draft Claim Ledger */}
          {doc.claimLedger ? (
            <section className="mt-10 space-y-5 border-t border-zinc-200 pt-7">
              <SectionHeader
                as="h2"
                title="Machine-checked claim ledger"
                description={doc.claimLedger.claim_scope}
              />

              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                <div>
                  <h3 className="text-xs font-semibold text-emerald-800">
                    Allowed claims
                  </h3>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-zinc-700">
                    {doc.claimLedger.allowed_claims.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-red-800">
                    Prohibited claims
                  </h3>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-zinc-700">
                    {doc.claimLedger.prohibited_claims.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {doc.claimLedger.submission_blockers.length > 0 ? (
                <Callout tone="warn" title="Submission blockers">
                  <ul className="list-disc space-y-1 pl-4 text-xs leading-5">
                    {doc.claimLedger.submission_blockers.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </Callout>
              ) : null}

              {doc.claimLedger.facts.length > 0 ? (
                <DataTable
                  caption="Recorded claim-ledger fact pointers and values"
                  className="text-xs tnum"
                >
                  <DataTableHead>
                    <tr>
                      <DataTableHeaderCell>Fact pointer</DataTableHeaderCell>
                      <DataTableHeaderCell numeric>
                        Recorded value
                      </DataTableHeaderCell>
                    </tr>
                  </DataTableHead>
                  <DataTableBody>
                    {doc.claimLedger.facts.map((fact) => (
                      <DataTableRow key={fact.pointer} interactive>
                        <DataTableCodeCell muted nowrap={false}>
                          {fact.pointer}
                        </DataTableCodeCell>
                        <DataTableNumericCell className="font-medium text-zinc-900">
                          {formatFactValue(fact.value, fact.unit)}
                        </DataTableNumericCell>
                      </DataTableRow>
                    ))}
                  </DataTableBody>
                </DataTable>
              ) : null}

              <div className="text-xs text-zinc-500">
                Dossier SHA-256:{" "}
                <code className="font-code break-all text-zinc-700">
                  {doc.claimLedger.dossier_sha256}
                </code>
              </div>
            </section>
          ) : null}

          {doc.references.length > 0 ? (
            <section className="mt-8 border-t border-zinc-200 pt-6">
              <h2 className="text-sm font-semibold text-zinc-950">
                Verified references
              </h2>
              <ul className="mt-2 space-y-1.5 text-xs text-zinc-600">
                {doc.references.map((ref, idx) => (
                  <li key={idx}>
                    {ref.url ? (
                      <a
                        href={ref.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                      >
                        <span>{ref.title ?? ref.url}</span>
                        <ExternalLink aria-hidden="true" className="h-3 w-3" />
                      </a>
                    ) : (
                      <span>{ref.title ?? ref.id ?? "Reference"}</span>
                    )}
                    {ref.note ? (
                      <span className="text-zinc-500"> — {ref.note}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </article>

        {/* Right Outline & Sub-report Navigation */}
        <aside className="no-print space-y-6 xl:sticky xl:top-8 xl:self-start">
          {doc.headings.length > 0 ? (
            <div>
              <div className="text-xs font-medium text-zinc-500">
                On this page
              </div>
              <ul className="mt-2 space-y-1.5 border-l border-zinc-200 pl-3 text-xs">
                {doc.headings.map((h) => (
                  <li key={h.id} className={h.level === 3 ? "pl-2.5" : ""}>
                    <a
                      href={`#${h.id}`}
                      className="block leading-snug text-zinc-600 hover:text-zinc-950"
                    >
                      {h.text}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {doc.children.length > 0 ? (
            <div className="border-t border-zinc-200 pt-4">
              <div className="text-xs font-medium text-zinc-500">
                Sub-reports in this run
              </div>
              <ul className="mt-2 space-y-1.5 text-xs">
                {doc.children.map((child) => (
                  <li key={child.relPath}>
                    <Link
                      href={child.href}
                      className="text-blue-700 hover:underline"
                    >
                      {child.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {doc.siblings.length > 0 ? (
            <div className="border-t border-zinc-200 pt-4">
              <div className="text-xs font-medium text-zinc-500">
                Related reports
              </div>
              <ul className="mt-2 space-y-1.5 text-xs">
                {doc.siblings.map((sib) => (
                  <li key={sib.relPath}>
                    <Link
                      href={sib.href}
                      className="text-blue-700 hover:underline"
                    >
                      {sib.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
