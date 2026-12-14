import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, ExternalLink } from "lucide-react";
import {
  getPublicationBySlug,
  loadPublicationsCatalog,
  type CatalogPreprintPublication,
  type CandidateDraftPublication,
  type CompanionReportPublication,
  type TechnicalReportPublication,
} from "@/lib/publications";
import { PUBLICATIONS_COPY } from "@/lib/copy";
import { fmtMassFunction, fmtNum, fmtValErr } from "@/lib/format";
import {
  Badge,
  Breadcrumbs,
  ButtonLink,
  Callout,
  CopyButton,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableCodeCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
  MetricStrip,
  type MetricStripItem,
} from "@/components/ui";
import {
  PublicationCitationBar,
  PublicationSourceTabs,
  type PublicationDownloadLink,
} from "@/components/PublicationCitationBar";
import { CompanionFigureGallery } from "@/components/CompanionFigureGallery";
import {
  LatexRichText,
  PublicationReferences,
} from "@/components/LatexRichText";
import { MarkdownArticle } from "@/components/MarkdownArticle";
import { canonicalUrl, SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

function formatAuthors(
  authors: Array<{ name: string; affiliation: string }>
): string {
  return authors
    .map((author) =>
      author.affiliation
        ? `${author.name} (${author.affiliation})`
        : author.name
    )
    .join(", ");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatFactValue(value: unknown, unit?: string): string {
  if (typeof value === "number") {
    const formatted = Number.isInteger(value)
      ? String(value)
      : Math.abs(value) >= 100
        ? value.toFixed(2)
        : value.toFixed(5);
    return unit ? `${formatted} ${unit}` : formatted;
  }
  const str = String(value ?? "—");
  return unit ? `${str} ${unit}` : str;
}

function looksLikeGaiaSourceId(cell: string): boolean {
  return /^\d{15,19}$/.test(cell.trim());
}

function looksNumericCell(cell: string): boolean {
  return /^[+\-−]?\d[\d.,eE+\-−±/()\s]*$/.test(cell.trim());
}

function cleanPublicationTitle(raw: string): string {
  return raw.replace(/^Unsubmitted research draft\.\s*/i, "").trim();
}

function formatHighwireDate(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed.replace(/-/g, "/");
  }
  return trimmed;
}

function resolvePublicationPdfUrl(
  pub: NonNullable<ReturnType<typeof getPublicationBySlug>>
): string | null {
  if (pub.track === "companion-report") {
    return canonicalUrl(pub.companionReport.pdf.inlineHref);
  }
  return null;
}

function buildScholarlyArticleJsonLd(
  pub: NonNullable<ReturnType<typeof getPublicationBySlug>>
): Record<string, unknown> {
  const pageUrl = canonicalUrl(pub.href);
  const title = cleanPublicationTitle(pub.title);
  const pdfUrl = resolvePublicationPdfUrl(pub);
  const authors =
    pub.authors.length > 0
      ? pub.authors.map((author) => ({
          "@type": "Person",
          name: author.name,
          ...(author.affiliation
            ? {
                affiliation: {
                  "@type": "Organization",
                  name: author.affiliation,
                },
              }
            : {}),
        }))
      : [
          {
            "@type": "Person",
            name: "Oddur Sigurdsson",
            affiliation: {
              "@type": "Organization",
              name: "Serre AI",
            },
          },
        ];

  const jsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "ScholarlyArticle",
    headline: title,
    name: title,
    description: pub.abstractText,
    datePublished: pub.date,
    inLanguage: "en",
    url: pageUrl,
    mainEntityOfPage: pageUrl,
    isAccessibleForFree: true,
    author: authors,
    publisher: {
      "@type": "Organization",
      name: "Serre AI",
      url: SITE_URL,
    },
  };

  if (pub.track === "companion-report") {
    jsonLd.numberOfPages = pub.companionReport.pageCount;
    if (pub.companionReport.references.length > 0) {
      jsonLd.citation = pub.companionReport.references.map(
        (ref) => ref.formattedReference
      );
    }
  } else if (pub.track === "catalog-preprint") {
    if (pub.preprint.keywords.length > 0) {
      jsonLd.keywords = pub.preprint.keywords.join(", ");
    }
    if (pub.preprint.references.length > 0) {
      jsonLd.citation = pub.preprint.references.map(
        (ref) => ref.formattedReference
      );
    }
  }

  if (pdfUrl) {
    jsonLd.encoding = {
      "@type": "MediaObject",
      encodingFormat: "application/pdf",
      contentUrl: pdfUrl,
    };
  }

  return jsonLd;
}

export async function generateMetadata(context: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await context.params;
  const pub = getPublicationBySlug(slug);
  if (!pub) {
    return { title: "Publication not found" };
  }

  const pageUrl = canonicalUrl(pub.href);
  const cleanTitle = cleanPublicationTitle(pub.title);
  const authorNames =
    pub.authors.length > 0
      ? pub.authors.map((a) => a.name)
      : ["Oddur Sigurdsson"];
  const institutions = Array.from(
    new Set(pub.authors.map((a) => a.affiliation).filter(Boolean))
  );
  const primaryInstitution = institutions[0] ?? "Serre AI";
  const pdfUrl = resolvePublicationPdfUrl(pub);

  const other: Record<string, string | string[]> = {
    citation_title: cleanTitle,
    citation_author: authorNames,
    citation_author_institution:
      institutions.length > 0 ? institutions : [primaryInstitution],
    citation_publication_date: formatHighwireDate(pub.date),
    citation_technical_report_institution: primaryInstitution,
    citation_abstract_html_url: pageUrl,
    citation_language: "en",
  };

  if (pdfUrl) {
    other.citation_pdf_url = pdfUrl;
  }

  return {
    title: pub.title,
    description: pub.abstractText,
    alternates: {
      canonical: pageUrl,
    },
    openGraph: {
      type: "article",
      title: cleanTitle,
      description: pub.abstractText,
      url: pageUrl,
      publishedTime: pub.date,
      authors: authorNames,
    },
    twitter: {
      card: "summary",
      title: cleanTitle,
      description: pub.abstractText,
    },
    other,
  };
}

function CatalogPreprintReader({
  preprint,
}: {
  preprint: CatalogPreprintPublication;
}) {
  const downloads: PublicationDownloadLink[] = preprint.artifacts
    .filter((a) => Boolean(a.downloadHref))
    .map((a) => ({
      label: a.filename,
      href: a.downloadHref as string,
      format: `${a.label} (${a.format})`,
    }));

  const structuredContent = (
    <div className="grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_240px]">
      <div className="min-w-0 space-y-10">
        {/* Abstract */}
        <section
          id="abstract"
          aria-labelledby="preprint-abstract-heading"
          className="max-w-[68ch] space-y-3"
        >
          <h2
            id="preprint-abstract-heading"
            className="border-b border-zinc-200 pb-2 text-base font-semibold text-zinc-950"
          >
            Abstract
          </h2>
          <p className="text-sm leading-6 text-zinc-700">
            {preprint.latexPreview.abstract || preprint.abstractText}
          </p>
          {preprint.keywords.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {preprint.keywords.map((kw) => (
                <span
                  key={kw}
                  className="rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600"
                >
                  {kw}
                </span>
              ))}
            </div>
          ) : null}
        </section>

        {/* Parsed Manuscript Sections */}
        {preprint.latexPreview.sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            className="max-w-[68ch] space-y-3 scroll-mt-20"
          >
            <h2 className="border-b border-zinc-200 pb-2 text-base font-semibold text-zinc-950">
              {section.heading}
            </h2>
            {section.blocks.length > 0 ? (
              <LatexRichText
                blocks={section.blocks}
                paragraphClassName="text-sm leading-6 text-zinc-700"
              />
            ) : (
              section.paragraphs.map((paragraph, idx) => (
                <p key={idx} className="text-sm leading-6 text-zinc-700">
                  {paragraph}
                </p>
              ))
            )}
          </section>
        ))}

        {/* Parsed AASTeX Deluxetables */}
        {preprint.latexPreview.tables.map((table, tIdx) => (
          <section
            key={tIdx}
            id={`table-${tIdx + 1}`}
            className="space-y-3 scroll-mt-20"
          >
            <h2 className="text-base font-semibold text-zinc-950 tnum">
              Table {tIdx + 1}. {table.caption}
            </h2>

            <DataTable
              caption={table.caption}
              minWidthClassName="min-w-[820px]"
            >
              <DataTableHead>
                <tr>
                  {table.columns.map((col, cIdx) => (
                    <DataTableHeaderCell key={cIdx} nowrap>
                      {col}
                    </DataTableHeaderCell>
                  ))}
                </tr>
              </DataTableHead>
              <DataTableBody>
                {table.rows.map((cells, rIdx) => (
                  <DataTableRow key={rIdx} interactive>
                    {cells.map((cell, cIdx) => {
                      if (looksLikeGaiaSourceId(cell)) {
                        return (
                          <DataTableCodeCell key={cIdx}>
                            <Link
                              href={`/star/${cell.trim()}`}
                              className="text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
                            >
                              {cell}
                            </Link>
                          </DataTableCodeCell>
                        );
                      }
                      if (cIdx > 0 && looksNumericCell(cell)) {
                        return (
                          <DataTableNumericCell key={cIdx} align="right">
                            {cell}
                          </DataTableNumericCell>
                        );
                      }
                      return (
                        <DataTableCell key={cIdx} nowrap className="text-xs">
                          {cell}
                        </DataTableCell>
                      );
                    })}
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>

            {table.comments ? (
              <p className="max-w-3xl text-xs leading-5 text-zinc-600">
                {table.comments}
              </p>
            ) : null}
          </section>
        ))}

        {/* Exclusion Breakdown */}
        {preprint.exclusionReasonSummary.length > 0 ? (
          <section
            id="exclusions"
            className="max-w-2xl space-y-3 scroll-mt-20"
          >
            <h2 className="text-base font-semibold text-zinc-950">
              Draft exclusions ({preprint.counts.excluded} of{" "}
              {preprint.counts.totalVetted} screening passes)
            </h2>
            <p className="text-xs leading-5 text-zinc-600">
              The draft records machine-readable reasons for each exclusion in{" "}
              <code className="font-code text-zinc-800">
                excluded_systems.json
              </code>
              .
            </p>
            <DataTable caption="Exclusion reason counts">
              <DataTableHead>
                <tr>
                  <DataTableHeaderCell>Exclusion reason</DataTableHeaderCell>
                  <DataTableHeaderCell numeric>Systems</DataTableHeaderCell>
                </tr>
              </DataTableHead>
              <DataTableBody>
                {preprint.exclusionReasonSummary.map((item) => (
                  <DataTableRow key={item.reason}>
                    <DataTableCodeCell nowrap={false}>
                      {item.reason}
                    </DataTableCodeCell>
                    <DataTableNumericCell>{item.count}</DataTableNumericCell>
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>
          </section>
        ) : null}

        {/* Formatted Bibliography */}
        <PublicationReferences
          references={preprint.references}
          headingId="preprint-references-heading"
        />

        {/* BibTeX Citation & References */}
        <section id="bibtex" className="max-w-3xl space-y-3 scroll-mt-20">
          <h2 className="text-base font-semibold text-zinc-950">
            BibTeX citation
          </h2>
          <pre className="font-code overflow-x-auto rounded-md border border-zinc-200 bg-zinc-50 p-4 text-xs leading-5 text-zinc-800">
            <code>{preprint.bibtexCitation}</code>
          </pre>

          {preprint.referencesBibtex ? (
            <details className="border-t border-zinc-200 pt-3">
              <summary className="cursor-pointer text-xs font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900">
                Inspect full bibliography (
                <code className="font-code">references.bib</code>)
              </summary>
              <pre className="font-code mt-3 max-h-96 overflow-auto rounded-md border border-zinc-200 bg-zinc-50 p-4 text-xs leading-5 text-zinc-800">
                <code>{preprint.referencesBibtex}</code>
              </pre>
            </details>
          ) : null}
        </section>

        {/* Artifact Checksums Table */}
        <section id="artifacts" className="space-y-3 scroll-mt-20">
          <h2 className="text-base font-semibold text-zinc-950">
            Artifact checksums and downloads
          </h2>
          <DataTable
            caption="Submission bundle artifacts and SHA-256 checksums"
            minWidthClassName="min-w-[680px]"
          >
            <DataTableHead>
              <tr>
                <DataTableHeaderCell>Artifact</DataTableHeaderCell>
                <DataTableHeaderCell>Format</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Size</DataTableHeaderCell>
                <DataTableHeaderCell>SHA-256</DataTableHeaderCell>
                <DataTableHeaderCell align="right">Download</DataTableHeaderCell>
              </tr>
            </DataTableHead>
            <DataTableBody>
              {preprint.artifacts.map((artifact) => (
                <DataTableRow key={artifact.id}>
                  <DataTableCell>
                    <div className="font-medium text-zinc-900">
                      {artifact.label}
                    </div>
                    <code className="font-code text-[11px] text-zinc-500">
                      {artifact.relPath}
                    </code>
                  </DataTableCell>
                  <DataTableCell muted nowrap className="text-xs">
                    {artifact.format}
                  </DataTableCell>
                  <DataTableNumericCell className="text-xs">
                    {formatBytes(artifact.byteSize)}
                  </DataTableNumericCell>
                  <DataTableCodeCell nowrap={false} className="max-w-[220px] break-all text-[11px]">
                    {artifact.sha256}
                  </DataTableCodeCell>
                  <DataTableCell align="right" nowrap>
                    {artifact.downloadHref ? (
                      <a
                        href={artifact.downloadHref}
                        download
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
                      >
                        <Download
                          strokeWidth={1.6}
                          aria-hidden="true"
                          className="h-3.5 w-3.5"
                        />
                        <span>Download</span>
                      </a>
                    ) : (
                      <span className="text-xs text-zinc-500">—</span>
                    )}
                  </DataTableCell>
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>
        </section>
      </div>

      {/* Sticky Outline */}
      <aside className="no-print space-y-6 xl:sticky xl:top-20 xl:self-start">
        <nav aria-label="On this page">
          <div className="text-xs font-semibold text-zinc-900">On this page</div>
          <ul className="mt-2.5 space-y-1.5 border-l border-zinc-200 pl-3 text-xs">
            <li>
              <a
                href="#abstract"
                className="block text-zinc-600 hover:text-blue-700 hover:underline"
              >
                Abstract
              </a>
            </li>
            {preprint.latexPreview.sections.map((sec) => (
              <li key={sec.id}>
                <a
                  href={`#${sec.id}`}
                  className="block leading-snug text-zinc-600 hover:text-blue-700 hover:underline"
                >
                  {sec.heading}
                </a>
              </li>
            ))}
            {preprint.latexPreview.tables.map((_, idx) => (
              <li key={`tbl-${idx}`}>
                <a
                  href={`#table-${idx + 1}`}
                  className="block text-zinc-600 hover:text-blue-700 hover:underline tnum"
                >
                  Table {idx + 1} preview
                </a>
              </li>
            ))}
            {preprint.exclusionReasonSummary.length > 0 ? (
              <li>
                <a
                  href="#exclusions"
                  className="block text-zinc-600 hover:text-blue-700 hover:underline"
                >
                  Exclusion accounting
                </a>
              </li>
            ) : null}
            {preprint.references.length > 0 ? (
              <li>
                <a
                  href="#references"
                  className="block text-zinc-600 hover:text-blue-700 hover:underline tnum"
                >
                  References ({preprint.references.length})
                </a>
              </li>
            ) : null}
            <li>
              <a
                href="#bibtex"
                className="block text-zinc-600 hover:text-blue-700 hover:underline"
              >
                BibTeX citation
              </a>
            </li>
            <li>
              <a
                href="#artifacts"
                className="block text-zinc-600 hover:text-blue-700 hover:underline"
              >
                Artifact checksums
              </a>
            </li>
          </ul>
        </nav>

        <div className="border-t border-zinc-200 pt-5">
          <div className="text-xs font-semibold text-zinc-900">
            Related workbench views
          </div>
          <ul className="mt-2 space-y-1.5 text-xs">
            <li>
              <Link href="/submission" className="editorial-link text-zinc-700">
                Submission bundle view
              </Link>
            </li>
            <li>
              <Link href="/catalog" className="editorial-link text-zinc-700">
                Full candidate catalog
              </Link>
            </li>
            <li>
              <Link href="/methods" className="editorial-link text-zinc-700">
                Calibration &amp; systematics
              </Link>
            </li>
          </ul>
        </div>
      </aside>
    </div>
  );

  return (
    <div className="space-y-8">
      <MetricStrip
        layout="inline"
        bordered="top-bottom"
        items={[
          {
            label: "included in draft",
            value: preprint.counts.publishable,
            tone: preprint.counts.publishable > 0 ? "pass" : "default",
          },
          {
            label: "excluded systems",
            value: preprint.counts.excluded,
          },
          {
            label: "screening passes",
            value: preprint.counts.totalVetted,
          },
          {
            label: "version",
            value: `v${preprint.version}`,
          },
          {
            label: "license",
            value: preprint.license,
          },
        ]}
      />

      <PublicationCitationBar
        bibtex={preprint.bibtexCitation}
        aastex={preprint.latexContent}
        aastexLabel="Copy AASTeX"
        downloads={downloads}
      />

      <PublicationSourceTabs
        primaryLabel="Structured manuscript preview"
        sourceLabel="Raw AASTeX (.tex)"
        primaryContent={structuredContent}
        sourceContent={preprint.latexContent}
        sourceFilename="manuscript_rnaas.tex"
        sourceFormatLabel={preprint.latexPreview.documentClass ?? "LaTeX"}
      />
    </div>
  );
}

function CandidateDraftReader({
  draft,
  pathToHref,
}: {
  draft: CandidateDraftPublication;
  pathToHref: Record<string, string>;
}) {
  const cat = draft.catalogEntry;
  const val = draft.heldOutValidation;

  const metrics: MetricStripItem[] = [];
  if (cat) {
    metrics.push(
      {
        label: "Period",
        value: fmtValErr(cat.period, cat.periodError, 2, "d"),
      },
      {
        label: "Eccentricity",
        value: fmtValErr(cat.eccentricity, cat.eccentricityError, 4),
      },
      {
        label: "Semi-major axis a₀",
        value: fmtValErr(cat.semiMajorAxis, cat.semiMajorAxisError, 3, "mas"),
      },
      {
        label: "Mass function f(M)",
        value: `${fmtMassFunction(cat.massFunction)} M☉`,
      }
    );
  }
  if (val.nullRmsMas !== null && val.orbitRmsMas !== null) {
    metrics.push({
      label: "Held-out RMS",
      value: `${fmtNum(val.nullRmsMas, 3)} → ${fmtNum(val.orbitRmsMas, 4)} mas`,
      detail:
        val.nBlocks !== null ? `${val.nBlocks} chronological folds` : undefined,
      tone: "pass",
    });
  }
  if (val.deltaLogScore !== null) {
    metrics.push({
      label: "Pooled Δ log-score",
      value: `+${fmtNum(val.deltaLogScore, 2)}`,
      tone: "pass",
    });
  }

  const checksumEntries = Object.entries(draft.fileChecksums);

  const renderedManuscript = (
    <div className="grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_240px]">
      <div className="min-w-0 space-y-10">
        <article className="min-w-0 max-w-[68ch]">
          <MarkdownArticle
            markdown={draft.markdownContent}
            currentRelPath={draft.relPath}
            pathToHref={pathToHref}
            stripFirstH1
          />
        </article>

        {/* Machine-Checked Claim Ledger */}
        {draft.claimLedger ? (
          <section
            id="claim-ledger"
            aria-labelledby="claim-ledger-heading"
            className="space-y-6 border-t border-zinc-200 pt-8 scroll-mt-20"
          >
            <div className="space-y-1">
              <h2
                id="claim-ledger-heading"
                className="text-lg font-semibold text-zinc-950"
              >
                Machine-checked claim ledger
              </h2>
              <p className="max-w-3xl text-sm leading-6 text-zinc-600">
                {draft.claimLedger.claim_scope}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 border-y border-zinc-200 py-5 sm:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-emerald-800">
                  Allowed claims
                </h3>
                <ul className="list-disc space-y-1.5 pl-4 text-sm leading-6 text-zinc-700">
                  {draft.claimLedger.allowed_claims.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-red-800">
                  Prohibited claims
                </h3>
                <ul className="list-disc space-y-1.5 pl-4 text-sm leading-6 text-zinc-700">
                  {draft.claimLedger.prohibited_claims.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>

            {draft.claimLedger.submission_blockers.length > 0 ? (
              <Callout tone="warn" title="Submission blockers">
                <ul className="list-disc space-y-1 pl-4 text-sm leading-6">
                  {draft.claimLedger.submission_blockers.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </Callout>
            ) : null}

            {draft.claimLedger.facts.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-zinc-950">
                  Bound fact pointers
                </h3>
                <DataTable
                  caption="Machine-checked fact pointers recorded in claim-ledger.json"
                  minWidthClassName="min-w-[460px]"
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
                    {draft.claimLedger.facts.map((fact) => (
                      <DataTableRow key={fact.pointer}>
                        <DataTableCodeCell nowrap={false} className="break-all">
                          {fact.pointer}
                        </DataTableCodeCell>
                        <DataTableNumericCell>
                          {formatFactValue(fact.value, fact.unit)}
                        </DataTableNumericCell>
                      </DataTableRow>
                    ))}
                  </DataTableBody>
                </DataTable>
              </div>
            ) : null}

            <dl className="space-y-1.5 text-xs text-zinc-600">
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-medium text-zinc-700">Dossier SHA-256:</dt>
                <dd>
                  <code className="font-code break-all text-zinc-800">
                    {draft.dossierSha256}
                  </code>
                </dd>
              </div>
              {draft.policySha256 ? (
                <div className="flex flex-wrap gap-x-2">
                  <dt className="font-medium text-zinc-700">Policy SHA-256:</dt>
                  <dd>
                    <code className="font-code break-all text-zinc-800">
                      {draft.policySha256}
                    </code>
                  </dd>
                </div>
              ) : null}
            </dl>
          </section>
        ) : null}

        {/* Verified References */}
        {draft.references.length > 0 ? (
          <section
            id="references"
            className="max-w-[68ch] space-y-3 border-t border-zinc-200 pt-6 scroll-mt-20"
          >
            <h2 className="text-base font-semibold text-zinc-950">
              Verified references
            </h2>
            <ul className="space-y-2 text-xs leading-5 text-zinc-600">
              {draft.references.map((ref, idx) => (
                <li key={idx}>
                  {ref.url ? (
                    <a
                      href={ref.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
                    >
                      <span>{ref.title ?? ref.url}</span>
                      <ExternalLink
                        strokeWidth={1.6}
                        aria-hidden="true"
                        className="h-3 w-3 shrink-0"
                      />
                    </a>
                  ) : (
                    <span className="font-medium text-zinc-800">
                      {ref.title ?? ref.id ?? "Reference"}
                    </span>
                  )}
                  {ref.note ? (
                    <span className="text-zinc-500"> — {ref.note}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* File Checksums */}
        {checksumEntries.length > 0 ? (
          <section
            id="checksums"
            className="space-y-3 border-t border-zinc-200 pt-6 scroll-mt-20"
          >
            <h2 className="text-base font-semibold text-zinc-950">
              Dossier file checksums
            </h2>
            <DataTable
              caption="SHA-256 file digests from manifest.json"
              minWidthClassName="min-w-[460px]"
            >
              <DataTableHead>
                <tr>
                  <DataTableHeaderCell>File</DataTableHeaderCell>
                  <DataTableHeaderCell>SHA-256</DataTableHeaderCell>
                </tr>
              </DataTableHead>
              <DataTableBody>
                {checksumEntries.map(([filename, digest]) => (
                  <DataTableRow key={filename}>
                    <DataTableCodeCell>{filename}</DataTableCodeCell>
                    <DataTableCodeCell nowrap={false} className="break-all">
                      {digest}
                    </DataTableCodeCell>
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>
          </section>
        ) : null}
      </div>

      {/* Sticky Outline */}
      <aside className="no-print space-y-6 xl:sticky xl:top-20 xl:self-start">
        <nav aria-label="On this page">
          <div className="text-xs font-semibold text-zinc-900">On this page</div>
          <ul className="mt-2.5 space-y-1.5 border-l border-zinc-200 pl-3 text-xs">
            {draft.headings.map((h) => (
              <li key={h.id} className={h.level === 3 ? "pl-2.5" : ""}>
                <a
                  href={`#${h.id}`}
                  className="block leading-snug text-zinc-600 hover:text-blue-700 hover:underline"
                >
                  {h.text}
                </a>
              </li>
            ))}
            {draft.claimLedger ? (
              <li>
                <a
                  href="#claim-ledger"
                  className="block text-zinc-600 hover:text-blue-700 hover:underline"
                >
                  Claim ledger
                </a>
              </li>
            ) : null}
            {draft.references.length > 0 ? (
              <li>
                <a
                  href="#references"
                  className="block text-zinc-600 hover:text-blue-700 hover:underline"
                >
                  Verified references
                </a>
              </li>
            ) : null}
            {checksumEntries.length > 0 ? (
              <li>
                <a
                  href="#checksums"
                  className="block text-zinc-600 hover:text-blue-700 hover:underline"
                >
                  Dossier checksums
                </a>
              </li>
            ) : null}
          </ul>
        </nav>

        <div className="border-t border-zinc-200 pt-5">
          <div className="text-xs font-semibold text-zinc-900">
            Source evidence links
          </div>
          <ul className="mt-2 space-y-1.5 text-xs">
            <li>
              <Link
                href={`/star/${draft.sourceId}`}
                className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
              >
                Inspect orbit fit ({cat?.designation ?? draft.sourceId})
              </Link>
            </li>
            <li>
              <Link
                href={`/verification#${draft.sourceId}`}
                className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
              >
                Verification qualification decision
              </Link>
            </li>
            <li>
              <Link
                href={draft.libraryHref}
                className="editorial-link text-zinc-600"
              >
                Raw dossier in library
              </Link>
            </li>
          </ul>
        </div>
      </aside>
    </div>
  );

  return (
    <div className="space-y-8">
      {metrics.length > 0 ? (
        <MetricStrip items={metrics} layout="inline" bordered="top-bottom" />
      ) : null}

      <div className="no-print flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
        <span className="text-zinc-600">
          Gaia DR4{" "}
          <code className="font-code text-zinc-900">{draft.sourceId}</code>
          {cat?.designation ? ` (${cat.designation})` : ""}
          {cat?.simbadId ? ` · ${cat.simbadId}` : ""}
        </span>
        <Link
          href={`/star/${draft.sourceId}`}
          className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
        >
          Inspect star dossier
        </Link>
        <Link
          href={`/verification#${draft.sourceId}`}
          className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
        >
          Verification decision
        </Link>
      </div>

      <PublicationCitationBar
        bibtex={draft.bibtexCitation}
        aastex={draft.latexContent}
        aastexLabel="Copy AASTeX"
      />

      {draft.latexContent ? (
        <PublicationSourceTabs
          primaryLabel="Rendered manuscript (Markdown)"
          sourceLabel="Raw AASTeX (.tex)"
          primaryContent={renderedManuscript}
          sourceContent={draft.latexContent}
          sourceFilename="manuscript.tex"
          sourceFormatLabel={draft.latexPreview?.documentClass ?? "AASTeX"}
        />
      ) : (
        renderedManuscript
      )}
    </div>
  );
}

function TechnicalReportReader({
  report,
  pathToHref,
}: {
  report: TechnicalReportPublication;
  pathToHref: Record<string, string>;
}) {
  return (
    <div className="space-y-8">
      <div className="no-print space-y-4">
        <PublicationCitationBar bibtex={report.bibtexCitation} />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
          {report.researchHref ? (
            <Link
              href={report.researchHref}
              className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
            >
              Open research release view (with figures &amp; linked sources)
            </Link>
          ) : null}
          <Link
            href={report.libraryHref}
            className="editorial-link text-zinc-600"
          >
            Raw library view
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-10 border-t border-zinc-200 pt-8 xl:grid-cols-[minmax(0,1fr)_240px]">
        <article className="min-w-0 max-w-[68ch]">
          <MarkdownArticle
            markdown={report.markdownContent}
            currentRelPath={report.relPath}
            pathToHref={pathToHref}
            stripFirstH1
          />
        </article>

        <aside className="no-print space-y-6 xl:sticky xl:top-20 xl:self-start">
          {report.headings.length > 0 ? (
            <nav aria-label="On this page">
              <div className="text-xs font-semibold text-zinc-900">
                On this page
              </div>
              <ul className="mt-2.5 space-y-1.5 border-l border-zinc-200 pl-3 text-xs">
                {report.headings.map((h) => (
                  <li key={h.id} className={h.level === 3 ? "pl-2.5" : ""}>
                    <a
                      href={`#${h.id}`}
                      className="block leading-snug text-zinc-600 hover:text-blue-700 hover:underline"
                    >
                      {h.text}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}

          <div className="border-t border-zinc-200 pt-5">
            <div className="text-xs font-semibold text-zinc-900">
              Publications hub
            </div>
            <ul className="mt-2 space-y-1.5 text-xs">
              <li>
                <Link
                  href="/publications"
                  className="editorial-link text-zinc-700"
                >
                  All publications &amp; drafts
                </Link>
              </li>
              <li>
                <Link href="/research" className="editorial-link text-zinc-700">
                  Research releases
                </Link>
              </li>
              <li>
                <Link href="/catalog" className="editorial-link text-zinc-700">
                  Observatory catalog
                </Link>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}

function CompanionReportReader({
  report,
  siblingReports,
}: {
  report: CompanionReportPublication;
  siblingReports: readonly CompanionReportPublication[];
}) {
  const shaBySourceFile = new Map(
    report.claimLedgerSummary.sourceFiles.map((sf) => [sf.file, sf.sha256])
  );

  const structuredContent = (
    <div className="grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_240px]">
      <div className="min-w-0 space-y-10">
        {/* Abstract */}
        <section
          id="abstract"
          aria-labelledby="companion-abstract-heading"
          className="max-w-[68ch] space-y-3 scroll-mt-20"
        >
          <h2
            id="companion-abstract-heading"
            className="border-b border-[var(--border-default)] pb-2 text-base font-semibold text-[var(--ink-primary)]"
          >
            Abstract
          </h2>
          <p className="text-sm leading-6 text-[var(--ink-secondary)]">
            {report.abstractText}
          </p>
        </section>

        {/* Parsed Sections */}
        {report.sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            className="max-w-[68ch] space-y-3 scroll-mt-20"
          >
            {section.level === 2 ? (
              <h2 className="border-b border-[var(--border-default)] pb-2 text-base font-semibold text-[var(--ink-primary)]">
                {section.heading}
              </h2>
            ) : (
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                {section.heading}
              </h3>
            )}
            {section.blocks.length > 0 ? (
              <LatexRichText blocks={section.blocks} />
            ) : (
              section.paragraphs.map((paragraph, idx) => (
                <p
                  key={idx}
                  className="text-sm leading-6 text-[var(--ink-secondary)]"
                >
                  {paragraph}
                </p>
              ))
            )}
          </section>
        ))}

        {/* Parsed Tables */}
        {report.tables.length > 0 ? (
          <section id="tables" className="space-y-6 scroll-mt-20">
            {report.tables.map((table) => (
              <div
                key={table.id}
                id={table.domId}
                className="space-y-3 scroll-mt-20"
              >
                <h2 className="text-base font-semibold text-[var(--ink-primary)] tnum">
                  Table {table.number}. {table.caption}
                </h2>
                <DataTable
                  caption={table.caption}
                  minWidthClassName="min-w-[640px]"
                  className="text-xs tnum"
                >
                  <DataTableHead>
                    <tr>
                      {table.columns.map((col, cIdx) => (
                        <DataTableHeaderCell key={cIdx} nowrap>
                          {col}
                        </DataTableHeaderCell>
                      ))}
                    </tr>
                  </DataTableHead>
                  <DataTableBody>
                    {table.rows.map((cells, rIdx) => (
                      <DataTableRow key={rIdx} interactive>
                        {cells.map((cell, cIdx) => {
                          if (looksLikeGaiaSourceId(cell)) {
                            return (
                              <DataTableCodeCell key={cIdx}>
                                <Link
                                  href={`/star/${cell.trim()}`}
                                  className="text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)]"
                                >
                                  {cell}
                                </Link>
                              </DataTableCodeCell>
                            );
                          }
                          if (cIdx > 0 && looksNumericCell(cell)) {
                            return (
                              <DataTableNumericCell key={cIdx} align="right">
                                {cell}
                              </DataTableNumericCell>
                            );
                          }
                          return (
                            <DataTableCell key={cIdx} className="text-xs">
                              {cell}
                            </DataTableCell>
                          );
                        })}
                      </DataTableRow>
                    ))}
                  </DataTableBody>
                </DataTable>
              </div>
            ))}
          </section>
        ) : null}

        {/* Embedded Vector Figures */}
        {report.figures.length > 0 ? (
          <section
            id="figures"
            aria-labelledby="companion-figures-heading"
            className="space-y-4 border-t border-[var(--border-default)] pt-8 scroll-mt-20"
          >
            <div className="space-y-1">
              <h2
                id="companion-figures-heading"
                className="text-base font-semibold text-[var(--ink-primary)]"
              >
                Vector figures ({report.figures.length})
              </h2>
              <p className="text-xs leading-5 text-[var(--ink-secondary)]">
                SHA-256 verified vector figures embedded in the compiled PDF.
                Select any figure to inspect full screen or download SVG, PNG,
                PDF, and JSON source arrays.
              </p>
            </div>
            <CompanionFigureGallery figures={report.figures} layout="single" />
          </section>
        ) : null}

        {/* Server-Summarized Claim & Evidence Ledger */}
        <section
          id="claim-ledger"
          aria-labelledby="companion-claims-heading"
          className="space-y-4 border-t border-[var(--border-default)] pt-8 scroll-mt-20"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1">
              <h2
                id="companion-claims-heading"
                className="text-base font-semibold text-[var(--ink-primary)] tnum"
              >
                Claim and evidence ledger (
                {report.claimLedgerSummary.claimCount} claims ·{" "}
                {report.claimLedgerSummary.evidenceValueCount.toLocaleString()}{" "}
                checked values)
              </h2>
              <p className="max-w-3xl text-xs leading-5 text-[var(--ink-secondary)]">
                Every numerical statement in this report binds to exact JSON
                pointers and SHA-256 file digests in the repository snapshot (
                <code className="font-code">
                  {report.claimLedgerSummary.commit.slice(0, 12)}
                </code>
                ). Download the full{" "}
                <code className="font-code">claims.json</code> file to replay
                individual pointer assertions.
              </p>
            </div>
            <ButtonLink
              href={report.claimsHref}
              download={`${report.id}-claims.json`}
              variant="secondary"
              size="sm"
              className="no-print"
            >
              <Download
                strokeWidth={1.6}
                aria-hidden="true"
                className="h-3.5 w-3.5 text-[var(--ink-muted)]"
              />
              <span>Download claims.json</span>
            </ButtonLink>
          </div>

          <DataTable
            caption="Server-summarized claim and evidence ledger"
            minWidthClassName="min-w-[680px]"
            className="text-xs tnum"
          >
            <DataTableHead>
              <tr>
                <DataTableHeaderCell>Claim ID</DataTableHeaderCell>
                <DataTableHeaderCell nowrap={false}>
                  Statement
                </DataTableHeaderCell>
                <DataTableHeaderCell numeric>
                  Evidence values
                </DataTableHeaderCell>
                <DataTableHeaderCell nowrap={false}>
                  Source files and SHA-256
                </DataTableHeaderCell>
              </tr>
            </DataTableHead>
            <DataTableBody>
              {report.claimLedgerSummary.claims.map((claim) => (
                <DataTableRow key={claim.id} interactive>
                  <DataTableCodeCell className="font-medium text-[var(--ink-primary)]">
                    {claim.id}
                  </DataTableCodeCell>
                  <DataTableCell className="min-w-[240px] leading-5">
                    {claim.statement}
                  </DataTableCell>
                  <DataTableNumericCell className="font-medium">
                    {claim.evidenceCount.toLocaleString()}
                  </DataTableNumericCell>
                  <DataTableCell muted className="min-w-[200px]">
                    <ul className="space-y-1">
                      {claim.sourceFiles.map((file) => {
                        const sha = shaBySourceFile.get(file);
                        return (
                          <li
                            key={file}
                            className="flex flex-wrap items-baseline gap-x-1.5 text-[11px]"
                          >
                            <code className="font-code break-all text-[var(--ink-primary)]">
                              {file}
                            </code>
                            {sha ? (
                              <code className="font-code text-[var(--ink-muted)]">
                                {sha.slice(0, 10)}
                              </code>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </DataTableCell>
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>

          {report.claimLedgerSummary.sourceFiles.length > 0 ? (
            <details className="pt-1">
              <summary className="cursor-pointer text-xs font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)]">
                Inspect checked input file digests (
                {report.claimLedgerSummary.sourceFiles.length} files)
              </summary>
              <div className="mt-3">
                <DataTable
                  caption="SHA-256 digests of input files checked by the claim ledger"
                  minWidthClassName="min-w-[540px]"
                  className="text-xs tnum"
                >
                  <DataTableHead>
                    <tr>
                      <DataTableHeaderCell>Input file</DataTableHeaderCell>
                      <DataTableHeaderCell numeric>
                        Pointers
                      </DataTableHeaderCell>
                      <DataTableHeaderCell>SHA-256</DataTableHeaderCell>
                    </tr>
                  </DataTableHead>
                  <DataTableBody>
                    {report.claimLedgerSummary.sourceFiles.map((sf) => (
                      <DataTableRow key={sf.file}>
                        <DataTableCodeCell nowrap={false} className="break-all">
                          {sf.file}
                        </DataTableCodeCell>
                        <DataTableNumericCell muted>
                          {sf.pointerCount.toLocaleString()}
                        </DataTableNumericCell>
                        <DataTableCodeCell
                          nowrap={false}
                          className="break-all text-[11px]"
                        >
                          {sf.sha256}
                        </DataTableCodeCell>
                      </DataTableRow>
                    ))}
                  </DataTableBody>
                </DataTable>
              </div>
            </details>
          ) : null}
        </section>

        {/* Formatted Bibliography */}
        <PublicationReferences
          references={report.references}
          headingId="companion-references-heading"
        />

        {/* BibTeX Citation & References */}
        <section
          id="bibtex"
          className="max-w-3xl space-y-3 border-t border-[var(--border-default)] pt-8 scroll-mt-20"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">
              BibTeX citation
            </h2>
            <CopyButton
              text={report.bibtexCitation}
              label="Copy BibTeX"
              copiedLabel="Copied BibTeX"
              size="sm"
              variant="secondary"
              className="no-print"
            />
          </div>
          <pre className="font-code overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-xs leading-5 text-[var(--ink-primary)]">
            <code>{report.bibtexCitation}</code>
          </pre>

          {report.referencesBibtex ? (
            <details className="pt-2">
              <summary className="cursor-pointer text-xs font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)]">
                Inspect report bibliography (
                <code className="font-code">references.bib</code> ·{" "}
                {report.referenceCount} entries)
              </summary>
              <pre className="font-code mt-3 max-h-96 overflow-auto rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-xs leading-5 text-[var(--ink-primary)]">
                <code>{report.referencesBibtex}</code>
              </pre>
            </details>
          ) : null}
        </section>

        {/* Sealed Bundle Artifacts */}
        <section
          id="artifacts"
          className="space-y-3 border-t border-[var(--border-default)] pt-8 scroll-mt-20"
        >
          <h2 className="text-base font-semibold text-[var(--ink-primary)]">
            Sealed bundle artifacts and checksums
          </h2>
          <DataTable
            caption="Companion report artifacts verified against SHA-256 manifest"
            minWidthClassName="min-w-[680px]"
          >
            <DataTableHead>
              <tr>
                <DataTableHeaderCell>Artifact</DataTableHeaderCell>
                <DataTableHeaderCell>Format</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Size</DataTableHeaderCell>
                <DataTableHeaderCell>SHA-256</DataTableHeaderCell>
                <DataTableHeaderCell align="right">Actions</DataTableHeaderCell>
              </tr>
            </DataTableHead>
            <DataTableBody>
              {report.artifacts.map((artifact) => (
                <DataTableRow key={artifact.id}>
                  <DataTableCell>
                    <div className="font-medium text-[var(--ink-primary)]">
                      {artifact.label}
                    </div>
                    <code className="font-code text-[11px] text-[var(--ink-muted)]">
                      {artifact.filename}
                    </code>
                  </DataTableCell>
                  <DataTableCell muted nowrap className="text-xs">
                    {artifact.format}
                  </DataTableCell>
                  <DataTableNumericCell className="text-xs">
                    {formatBytes(artifact.byteSize)}
                  </DataTableNumericCell>
                  <DataTableCodeCell
                    nowrap={false}
                    className="max-w-[200px] break-all text-[11px]"
                  >
                    {artifact.sha256.slice(0, 16)}…
                  </DataTableCodeCell>
                  <DataTableCell align="right" nowrap>
                    <div className="flex items-center justify-end gap-3 text-xs">
                      {artifact.inlineHref ? (
                        <a
                          href={artifact.inlineHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                        >
                          <span>Open</span>
                          <ExternalLink
                            strokeWidth={1.6}
                            aria-hidden="true"
                            className="h-3 w-3"
                          />
                        </a>
                      ) : null}
                      <a
                        href={artifact.downloadHref}
                        download={artifact.filename}
                        className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                      >
                        <Download
                          strokeWidth={1.6}
                          aria-hidden="true"
                          className="h-3 w-3"
                        />
                        <span>Download</span>
                      </a>
                    </div>
                  </DataTableCell>
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>
        </section>
      </div>

      {/* Sticky Outline */}
      <aside className="no-print space-y-6 xl:sticky xl:top-20 xl:self-start">
        <nav aria-label="On this page">
          <div className="text-xs font-semibold text-[var(--ink-primary)]">
            On this page
          </div>
          <ul className="mt-2.5 space-y-1.5 border-l border-[var(--border-default)] pl-3 text-xs">
            <li>
              <a
                href="#abstract"
                className="block text-[var(--ink-secondary)] hover:text-[var(--accent)] hover:underline"
              >
                Abstract
              </a>
            </li>
            {report.headings.map((h) => (
              <li key={h.id} className={h.level === 3 ? "pl-2.5" : ""}>
                <a
                  href={`#${h.id}`}
                  className="block leading-snug text-[var(--ink-secondary)] hover:text-[var(--accent)] hover:underline"
                >
                  {h.text}
                </a>
              </li>
            ))}
            {report.tables.length > 0 ? (
              <li>
                <a
                  href="#tables"
                  className="block text-[var(--ink-secondary)] hover:text-[var(--accent)] hover:underline tnum"
                >
                  Tables ({report.tables.length})
                </a>
              </li>
            ) : null}
            {report.figures.length > 0 ? (
              <li>
                <a
                  href="#figures"
                  className="block text-[var(--ink-secondary)] hover:text-[var(--accent)] hover:underline tnum"
                >
                  Vector figures ({report.figures.length})
                </a>
              </li>
            ) : null}
            <li>
              <a
                href="#claim-ledger"
                className="block text-[var(--ink-secondary)] hover:text-[var(--accent)] hover:underline tnum"
              >
                Claim ledger ({report.claimLedgerSummary.claimCount})
              </a>
            </li>
            {report.references.length > 0 ? (
              <li>
                <a
                  href="#references"
                  className="block text-[var(--ink-secondary)] hover:text-[var(--accent)] hover:underline tnum"
                >
                  References ({report.references.length})
                </a>
              </li>
            ) : null}
            <li>
              <a
                href="#bibtex"
                className="block text-[var(--ink-secondary)] hover:text-[var(--accent)] hover:underline"
              >
                BibTeX citation
              </a>
            </li>
            <li>
              <a
                href="#artifacts"
                className="block text-[var(--ink-secondary)] hover:text-[var(--accent)] hover:underline"
              >
                Sealed artifacts
              </a>
            </li>
          </ul>
        </nav>

        {siblingReports.length > 0 ? (
          <div className="border-t border-[var(--border-default)] pt-5">
            <div className="text-xs font-semibold text-[var(--ink-primary)]">
              Companion reports
            </div>
            <ul className="mt-2 space-y-2 text-xs">
              {siblingReports.map((sib) => (
                <li key={sib.slug}>
                  <Link
                    href={sib.href}
                    className="editorial-link text-[var(--ink-secondary)]"
                  >
                    {sib.shortTitle}
                  </Link>
                  <div className="text-[11px] text-[var(--ink-muted)] tnum">
                    {sib.pageCount} pp · {sib.claimLedgerSummary.claimCount}{" "}
                    claims
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="border-t border-[var(--border-default)] pt-5">
          <div className="text-xs font-semibold text-[var(--ink-primary)]">
            Related workbench views
          </div>
          <ul className="mt-2 space-y-1.5 text-xs">
            <li>
              <Link
                href="/publications#reproducible-figures"
                className="editorial-link text-[var(--ink-secondary)]"
              >
                All 7 reproducible figures
              </Link>
            </li>
            <li>
              <Link
                href="/catalog"
                className="editorial-link text-[var(--ink-secondary)]"
              >
                Candidate catalog
              </Link>
            </li>
            <li>
              <Link
                href="/methods"
                className="editorial-link text-[var(--ink-secondary)]"
              >
                Methods and calibration
              </Link>
            </li>
            <li>
              <Link
                href="/scholarly"
                className="editorial-link text-[var(--ink-secondary)]"
              >
                Scholarly review
              </Link>
            </li>
          </ul>
        </div>
      </aside>
    </div>
  );

  return (
    <div className="space-y-8">
      <MetricStrip
        layout="inline"
        bordered="top-bottom"
        items={[
          { label: "pages", value: report.pageCount },
          { label: "claims", value: report.claimLedgerSummary.claimCount },
          {
            label: "checked evidence values",
            value:
              report.claimLedgerSummary.evidenceValueCount.toLocaleString(),
          },
          {
            label: "LaTeX checks",
            value: `${report.buildVerification.unresolvedCitationsOrReferences} unresolved · ${report.buildVerification.overfullBoxes} overfull`,
            tone:
              report.buildVerification.unresolvedCitationsOrReferences === 0 &&
              report.buildVerification.overfullBoxes === 0
                ? "pass"
                : "warn",
          },
          {
            label: "PDF SHA-256",
            value: report.pdf.sha256.slice(0, 12),
            code: true,
          },
        ]}
      />

      {/* Primary Download & Citation Toolbar */}
      <div className="no-print flex flex-wrap items-center gap-2">
        <ButtonLink
          href={report.pdf.inlineHref}
          target="_blank"
          rel="noopener noreferrer"
          external
          variant="primary"
          size="sm"
        >
          <span>Open PDF</span>
          <ExternalLink
            strokeWidth={1.75}
            aria-hidden="true"
            className="h-3.5 w-3.5"
          />
        </ButtonLink>
        <ButtonLink
          href={report.pdf.downloadHref}
          download={report.pdf.filename}
          variant="secondary"
          size="sm"
        >
          <Download
            strokeWidth={1.6}
            aria-hidden="true"
            className="h-3.5 w-3.5 text-[var(--ink-muted)]"
          />
          <span>Download PDF</span>
        </ButtonLink>
        <ButtonLink
          href={report.sourceZip.downloadHref}
          download={report.sourceZip.filename}
          variant="secondary"
          size="sm"
        >
          <Download
            strokeWidth={1.6}
            aria-hidden="true"
            className="h-3.5 w-3.5 text-[var(--ink-muted)]"
          />
          <span>LaTeX source ZIP</span>
        </ButtonLink>
        <ButtonLink
          href={report.claimsHref}
          download={`${report.id}-claims.json`}
          variant="secondary"
          size="sm"
        >
          <Download
            strokeWidth={1.6}
            aria-hidden="true"
            className="h-3.5 w-3.5 text-[var(--ink-muted)]"
          />
          <span>Download claims.json</span>
        </ButtonLink>
        <CopyButton
          text={report.bibtexCitation}
          label="Copy BibTeX"
          copiedLabel="Copied BibTeX"
          variant="secondary"
          size="sm"
        />
        <ButtonLink
          href={report.opentexUrl}
          target="_blank"
          rel="noopener noreferrer"
          external
          variant="secondary"
          size="sm"
        >
          <span>OpenTeX project</span>
          <ExternalLink
            strokeWidth={1.6}
            aria-hidden="true"
            className="h-3.5 w-3.5 text-[var(--ink-muted)]"
          />
        </ButtonLink>
      </div>

      <PublicationSourceTabs
        primaryLabel="Structured report"
        sourceLabel="Raw LaTeX (main.tex)"
        primaryContent={structuredContent}
        sourceContent={report.latexContent}
        sourceFilename="main.tex"
        sourceFormatLabel={report.opentexConfig.documentClass ?? "LaTeX"}
      />
    </div>
  );
}

export default async function PublicationDetailPage(context: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await context.params;
  const pub = getPublicationBySlug(slug);
  if (!pub) {
    notFound();
  }

  const siblingCompanionReports =
    pub.track === "companion-report"
      ? loadPublicationsCatalog().companionReports.filter(
          (r) => r.slug !== pub.slug
        )
      : [];

  const jsonLd = buildScholarlyArticleJsonLd(pub);
  const safeJsonLd = JSON.stringify(jsonLd).replace(/</g, "\\u003c");

  return (
    <div className="space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd }}
      />
      {/* Breadcrumb */}
      <Breadcrumbs
        items={[
          { label: "Publications", href: "/publications" },
          { label: pub.slug, code: true },
        ]}
      />

      {/* Publication Header */}
      <header className="space-y-3 border-b border-[var(--border-default)] pb-6">
        <h1 className="type-page max-w-3xl">
          {pub.title.replace(/^Unsubmitted research draft\.\s*/i, "")}
        </h1>

        {pub.track === "companion-report" && pub.companionReport.subtitle ? (
          <p className="max-w-3xl text-sm leading-6 text-[var(--ink-secondary)]">
            {pub.companionReport.subtitle}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--ink-secondary)] tnum">
          <Badge
            tone={
              pub.track === "technical-report"
                ? "neutral"
                : pub.isUnsubmitted
                  ? "warn"
                  : "pass"
            }
          >
            {pub.statusLabel}
          </Badge>
          {pub.authors.length > 0 ? (
            <span className="font-medium text-[var(--ink-primary)]">
              {formatAuthors(pub.authors)}
            </span>
          ) : null}
          <time dateTime={pub.date}>{pub.date}</time>
          {pub.track === "companion-report" ? (
            <span>
              {pub.companionReport.pageCount} pages ·{" "}
              {pub.companionReport.claimLedgerSummary.claimCount} claims ·{" "}
              {pub.companionReport.claimLedgerSummary.evidenceValueCount.toLocaleString()}{" "}
              evidence values
            </span>
          ) : (
            <span>
              {pub.readMinutes} min read · {pub.wordCount.toLocaleString()}{" "}
              words
            </span>
          )}
        </div>
      </header>

      {pub.track === "companion-report" ? (
        <Callout tone="warn" title="Unsubmitted companion technical report">
          This unsubmitted report is part of a three-report technical audit
          sharing evidence from the same 167-source Gaia DR4 screen (48 primary
          passes, zero confirmed new discoveries, zero qualified drafts). Claim
          ledgers audit recorded repository values; they do not establish
          independent observational confirmation or peer review.
        </Callout>
      ) : pub.track !== "technical-report" && pub.isUnsubmitted ? (
        <Callout tone="warn" title="Before journal submission">
          {PUBLICATIONS_COPY.unsubmittedNotice}
        </Callout>
      ) : null}

      {pub.track === "companion-report" ? (
        <CompanionReportReader
          report={pub.companionReport}
          siblingReports={siblingCompanionReports}
        />
      ) : pub.track === "catalog-preprint" ? (
        <CatalogPreprintReader preprint={pub.preprint} />
      ) : pub.track === "candidate-draft" ? (
        <CandidateDraftReader draft={pub.draft} pathToHref={pub.pathToHref} />
      ) : (
        <TechnicalReportReader report={pub.report} pathToHref={pub.pathToHref} />
      )}
    </div>
  );
}
