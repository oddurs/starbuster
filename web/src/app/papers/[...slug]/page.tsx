import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import {
  buildRelPathToHrefMap,
  getResearchDocumentBySlug,
  listResearchDocuments,
} from "@/lib/documents";
import { MarkdownArticle } from "@/components/MarkdownArticle";
import { StatusPill } from "@/components/StatusPill";

export const dynamic = "force-dynamic";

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
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Library</span>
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
      <header className="border-b border-zinc-200 pb-6">
        <h1 className="max-w-3xl text-2xl font-semibold tracking-tight text-zinc-950">
          {doc.title}
        </h1>

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-zinc-500 tnum">
          <StatusPill tone={doc.category === "draft" ? "accent" : "neutral"}>
            {doc.categoryLabel}
          </StatusPill>
          {doc.date ? <span>{doc.date}</span> : null}
          <span>
            {doc.readMinutes} min read · {doc.wordCount.toLocaleString()} words
          </span>
          {doc.sourceId ? (
            <>
              <span>
                Source{" "}
                <code className="font-code text-zinc-900">{doc.sourceId}</code>
              </span>
              <Link
                href={`/star/${doc.sourceId}`}
                className="font-medium text-blue-700 hover:underline"
              >
                Inspect orbit fit
              </Link>
              <Link
                href={`/verification#${doc.sourceId}`}
                className="font-medium text-blue-700 hover:underline"
              >
                Verification decision
              </Link>
            </>
          ) : null}
        </div>
      </header>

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
              <div>
                <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                  Machine-checked claim ledger
                </h2>
                <p className="mt-1 text-xs text-zinc-600">
                  {doc.claimLedger.claim_scope}
                </p>
              </div>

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
                <div className="rounded-md border border-amber-200 bg-amber-50/70 p-4">
                  <h3 className="text-xs font-semibold text-amber-900">
                    Submission blockers
                  </h3>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-5 text-amber-900">
                    {doc.claimLedger.submission_blockers.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {doc.claimLedger.facts.length > 0 ? (
                <div className="overflow-x-auto rounded-md border border-zinc-200">
                  <table className="w-full border-collapse text-left text-xs tnum">
                    <thead>
                      <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                        <th className="px-3 py-2 font-medium">Fact pointer</th>
                        <th className="px-3 py-2 text-right font-medium">
                          Recorded value
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200 bg-white">
                      {doc.claimLedger.facts.map((fact) => (
                        <tr key={fact.pointer}>
                          <td className="font-code px-3 py-1.5 text-[11px] text-zinc-600">
                            {fact.pointer}
                          </td>
                          <td className="px-3 py-1.5 text-right font-medium text-zinc-900">
                            {formatFactValue(fact.value, fact.unit)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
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
                        <ExternalLink className="h-3 w-3" />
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
