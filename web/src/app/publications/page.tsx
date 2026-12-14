import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Download, ExternalLink } from "lucide-react";
import { loadPublicationsCatalog } from "@/lib/publications";
import { PUBLICATIONS_COPY } from "@/lib/copy";
import { fmtNum, fmtValErr } from "@/lib/format";
import {
  Badge,
  ButtonLink,
  Callout,
  CopyButton,
  EmptyState,
  MetricStrip,
  SectionHeader,
  type MetricStripItem,
} from "@/components/ui";
import {
  PublicationCitationBar,
  type PublicationDownloadLink,
} from "@/components/PublicationCitationBar";
import { CompanionFigureGallery } from "@/components/CompanionFigureGallery";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Publications and data releases",
  description: PUBLICATIONS_COPY.lead,
};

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

function cleanDraftHeading(title: string): string {
  return title.replace(/^Unsubmitted research draft\.\s*/i, "");
}

export default function PublicationsPage() {
  const catalog = loadPublicationsCatalog();
  const {
    companionBundle,
    companionReports,
    companionFigures,
    catalogPreprint,
    candidateDrafts,
    technicalReports,
    counts,
  } = catalog;

  const companionReportTitles: Record<string, string> = {};
  for (const report of companionReports) {
    companionReportTitles[report.slug] = report.shortTitle;
  }

  const preprintDownloads: PublicationDownloadLink[] = [];
  if (catalogPreprint) {
    const labelById: Record<string, string> = {
      "rnaas-manuscript": ".tex",
      "references-bib": ".bib",
      "publishable-ecsv": "ECSV",
      "publishable-votable": "VOTable",
      "zenodo-metadata": ".zenodo.json",
      sha256sums: "SHA256SUMS.txt",
    };
    for (const artifact of catalogPreprint.artifacts) {
      const label = labelById[artifact.id];
      if (label && artifact.downloadHref) {
        preprintDownloads.push({
          label,
          href: artifact.downloadHref,
          format: `${artifact.label} (${artifact.format})`,
        });
      }
    }
  }

  return (
    <div className="space-y-14">
      {/* Header */}
      <div className="space-y-5">
        <SectionHeader
          as="h1"
          title={PUBLICATIONS_COPY.title}
          description={PUBLICATIONS_COPY.lead}
          meta={
            <>
              {counts.companionReports > 0 ? (
                <span>
                  {counts.companionReports} checked companion{" "}
                  {counts.companionReports === 1 ? "report" : "reports"}
                </span>
              ) : null}
              {counts.companionFigures > 0 ? (
                <span>
                  {counts.companionFigures} reproducible vector{" "}
                  {counts.companionFigures === 1 ? "figure" : "figures"}
                </span>
              ) : null}
              <span>
                {counts.preprints}{" "}
                {counts.preprints === 1
                  ? "catalog preprint"
                  : "catalog preprints"}
              </span>
              <span>
                {counts.candidateDrafts}{" "}
                {counts.candidateDrafts === 1
                  ? "qualified draft"
                  : "qualified drafts"}
              </span>
              <span>
                {counts.technicalReports}{" "}
                {counts.technicalReports === 1
                  ? "technical report"
                  : "technical reports"}
              </span>
            </>
          }
        />

        <Callout tone="warn" title="Before journal submission">
          {PUBLICATIONS_COPY.unsubmittedNotice}
        </Callout>
      </div>

      {counts.total === 0 ? (
        <EmptyState
          tone="unavailable"
          title="No publication artifacts found"
          description={PUBLICATIONS_COPY.emptyState}
        />
      ) : (
        <div className="space-y-16">
          {/* Primary Track: Three Checked Companion Reports (Unsubmitted, 13 Dec 2026) */}
          {companionBundle && companionReports.length > 0 ? (
            <section
              id="companion-reports"
              aria-labelledby="track-companion-heading"
              className="space-y-6"
            >
              <SectionHeader
                id="track-companion-heading"
                as="h2"
                title="Three checked companion reports (unsubmitted, 13 Dec 2026)"
                description="Typeset technical audit reports backed by SHA-256 sealed source bundles, reproducible vector figures, and JSON-pointer claim ledgers."
                actions={
                  companionBundle.dogfoodReport ? (
                    <a
                      href={companionBundle.dogfoodReport.inlineHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="editorial-link inline-flex items-center gap-1 text-xs font-medium text-[var(--ink-secondary)]"
                    >
                      <span>OpenTeX field-test report</span>
                      <ExternalLink
                        strokeWidth={1.6}
                        aria-hidden="true"
                        className="h-3 w-3"
                      />
                    </a>
                  ) : undefined
                }
              />

              <Callout
                tone="neutral"
                title="Shared evidence scope and zero confirmed discoveries"
              >
                <p>{companionBundle.framing.sharedEvidenceNote}</p>
                <p className="mt-1.5 text-xs leading-5 text-[var(--ink-secondary)]">
                  {companionBundle.framing.auditScopeNote}
                </p>
              </Callout>

              <MetricStrip
                layout="inline"
                bordered="top-bottom"
                items={[
                  {
                    label: "companion reports",
                    value: companionBundle.totals.reports,
                  },
                  {
                    label: "vector figures",
                    value: companionBundle.totals.figures,
                  },
                  {
                    label: "machine-checked claims",
                    value: companionBundle.totals.claims,
                  },
                  {
                    label: "exact evidence values",
                    value:
                      companionBundle.totals.evidenceValues.toLocaleString(),
                  },
                  {
                    label: "sealed files",
                    value: companionBundle.totals.sealedFiles,
                  },
                ]}
              />

              <ol className="divide-y divide-[var(--border-default)] border-b border-[var(--border-default)]">
                {companionReports.map((report) => (
                  <li key={report.slug} className="space-y-4 py-6 first:pt-2">
                    <div className="space-y-2">
                      <h3 className="text-lg font-semibold leading-snug text-[var(--ink-primary)] sm:text-xl">
                        <Link href={report.href} className="editorial-link">
                          {report.title}
                        </Link>
                      </h3>
                      {report.subtitle ? (
                        <p className="text-sm leading-6 text-[var(--ink-secondary)]">
                          {report.subtitle}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--ink-secondary)] tnum">
                        <Badge tone="warn">Unsubmitted</Badge>
                        <span className="font-medium text-[var(--ink-primary)]">
                          {formatAuthors(report.authors)}
                        </span>
                        <time dateTime={report.date}>{report.date}</time>
                        <span>{report.pageCount} pages</span>
                        <span>
                          {report.claimLedgerSummary.claimCount} claims ·{" "}
                          {report.claimLedgerSummary.evidenceValueCount.toLocaleString()}{" "}
                          evidence values
                        </span>
                        <span>
                          PDF{" "}
                          <code className="font-code text-[11px] text-[var(--ink-primary)]">
                            {report.pdf.sha256.slice(0, 12)}
                          </code>
                        </span>
                      </div>
                    </div>

                    <p className="max-w-3xl text-sm leading-6 text-[var(--ink-secondary)]">
                      {report.abstractText}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <ButtonLink
                        href={report.href}
                        variant="secondary"
                        size="sm"
                      >
                        <span>Read report</span>
                        <ArrowRight
                          strokeWidth={1.75}
                          aria-hidden="true"
                          className="h-3.5 w-3.5"
                        />
                      </ButtonLink>
                      <ButtonLink
                        href={report.pdf.inlineHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        external
                        variant="secondary"
                        size="sm"
                      >
                        <span>Open PDF</span>
                        <ExternalLink
                          strokeWidth={1.6}
                          aria-hidden="true"
                          className="h-3.5 w-3.5 text-[var(--ink-muted)]"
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
                        <span>LaTeX ZIP</span>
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
                        <span>Claims JSON</span>
                      </ButtonLink>
                      <CopyButton
                        text={report.bibtexCitation}
                        label="Copy BibTeX"
                        copiedLabel="Copied BibTeX"
                        variant="secondary"
                        size="sm"
                      />
                    </div>
                  </li>
                ))}
              </ol>

              {/* Reproducible Vector Figures Gallery */}
              {companionFigures.length > 0 ? (
                <div
                  id="reproducible-figures"
                  className="space-y-5 pt-4 scroll-mt-20"
                >
                  <SectionHeader
                    as="h3"
                    size="section"
                    title={`Reproducible figures (${companionFigures.length} vector figures)`}
                    description="Rendered from SHA-256 verified repository outputs for the three companion reports. Select any figure to inspect full screen or download SVG, PNG, PDF, and JSON source values."
                  />
                  <CompanionFigureGallery
                    figures={companionFigures}
                    reportTitlesBySlug={companionReportTitles}
                    layout="grid"
                  />
                </div>
              ) : null}
            </section>
          ) : null}

          {/* Track 2: Catalog Preprint & Data Release */}
          <section
            id="catalog-preprint"
            aria-labelledby="track-preprint-heading"
            className="space-y-5"
          >
            <SectionHeader
              id="track-preprint-heading"
              as="h2"
              title={PUBLICATIONS_COPY.tracks.preprint.title}
              description={PUBLICATIONS_COPY.tracks.preprint.description}
            />

            {catalogPreprint ? (
              <article className="space-y-5 border-y border-[var(--border-default)] py-6">
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold leading-snug text-[var(--ink-primary)]">
                    <Link
                      href={catalogPreprint.href}
                      className="editorial-link"
                    >
                      {cleanDraftHeading(catalogPreprint.manuscriptTitle)}
                    </Link>
                  </h3>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--ink-secondary)] tnum">
                    <Badge tone="warn">{catalogPreprint.statusLabel}</Badge>
                    <span className="font-medium text-[var(--ink-primary)]">
                      {formatAuthors(catalogPreprint.authors)}
                    </span>
                    <span>v{catalogPreprint.version}</span>
                    <span>{catalogPreprint.license}</span>
                    <time dateTime={catalogPreprint.date}>
                      {catalogPreprint.date}
                    </time>
                  </div>
                </div>

                <p className="max-w-3xl text-sm leading-6 text-[var(--ink-secondary)]">
                  {catalogPreprint.abstractText || catalogPreprint.description}
                </p>

                <MetricStrip
                  layout="inline"
                  bordered="top-bottom"
                  items={[
                    {
                      label: "included in draft",
                      value: catalogPreprint.counts.publishable,
                      tone:
                        catalogPreprint.counts.publishable > 0
                          ? "pass"
                          : "default",
                    },
                    {
                      label: "excluded systems",
                      value: catalogPreprint.counts.excluded,
                    },
                    {
                      label: "screening passes",
                      value: catalogPreprint.counts.totalVetted,
                    },
                    {
                      label: "checksummed artifacts",
                      value: catalogPreprint.artifacts.length,
                    },
                  ]}
                />

                <div className="flex flex-wrap items-center gap-4">
                  <ButtonLink
                    href={catalogPreprint.href}
                    variant="primary"
                    size="sm"
                  >
                    <span>Read structured preview</span>
                    <ArrowRight
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="h-3.5 w-3.5"
                    />
                  </ButtonLink>
                  <Link
                    href="/submission"
                    className="editorial-link text-sm text-[var(--ink-secondary)]"
                  >
                    Inspect submission workbench
                  </Link>
                </div>

                <PublicationCitationBar
                  bibtex={catalogPreprint.bibtexCitation}
                  aastex={catalogPreprint.latexContent}
                  aastexLabel="Copy AASTeX"
                  downloads={preprintDownloads}
                />
              </article>
            ) : (
              <EmptyState
                compact
                tone="unavailable"
                title="Catalog preprint unavailable"
                description="The RNAAS manuscript draft was not found on disk."
                codeDetail="results/submission/manuscript_rnaas.tex"
              />
            )}
          </section>

          {/* Track 3: Verification-Qualified Candidate Research Drafts */}
          <section
            id="candidate-drafts"
            aria-labelledby="track-drafts-heading"
            className="space-y-5"
          >
            <SectionHeader
              id="track-drafts-heading"
              as="h2"
              title={PUBLICATIONS_COPY.tracks.drafts.title}
              description={PUBLICATIONS_COPY.tracks.drafts.description}
              actions={
                <Link
                  href="/verification"
                  className="editorial-link inline-flex items-center gap-1 text-sm font-medium"
                >
                  <span>Verification queue</span>
                  <ArrowRight
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className="h-3.5 w-3.5"
                  />
                </Link>
              }
            />

            {candidateDrafts.length > 0 ? (
              <ol className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)]">
                {candidateDrafts.map((draft) => {
                  const cat = draft.catalogEntry;
                  const val = draft.heldOutValidation;

                  const draftMetrics: MetricStripItem[] = [];
                  if (cat) {
                    draftMetrics.push(
                      {
                        label: "P",
                        value: fmtValErr(cat.period, cat.periodError, 2, "d"),
                      },
                      {
                        label: "e",
                        value: fmtValErr(
                          cat.eccentricity,
                          cat.eccentricityError,
                          4
                        ),
                      },
                      {
                        label: "a₀",
                        value: fmtValErr(
                          cat.semiMajorAxis,
                          cat.semiMajorAxisError,
                          3,
                          "mas"
                        ),
                      }
                    );
                  }
                  if (val.nullRmsMas !== null && val.orbitRmsMas !== null) {
                    draftMetrics.push({
                      label: "held-out RMS",
                      value: `${fmtNum(val.nullRmsMas, 3)} → ${fmtNum(val.orbitRmsMas, 4)} mas`,
                      detail:
                        val.nBlocks !== null
                          ? `${val.nBlocks} time blocks`
                          : undefined,
                      tone: "pass",
                    });
                  }
                  draftMetrics.push({
                    label: "dossier SHA-256",
                    value: draft.dossierSha256.slice(0, 12),
                    code: true,
                  });

                  return (
                    <li key={draft.slug} className="space-y-4 py-6">
                      <div className="space-y-2">
                        <h3 className="text-lg font-semibold leading-snug text-[var(--ink-primary)]">
                          <Link href={draft.href} className="editorial-link">
                            {draft.title}
                          </Link>
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--ink-secondary)] tnum">
                          <Badge tone="warn">Unsubmitted draft</Badge>
                          {cat?.designation ? (
                            <span className="font-semibold text-[var(--ink-primary)]">
                              {cat.designation}
                            </span>
                          ) : null}
                          {cat?.simbadId ? (
                            <span className="text-[var(--ink-secondary)]">
                              {cat.simbadId}
                            </span>
                          ) : null}
                          <span>
                            Gaia DR4{" "}
                            <code className="font-code text-[var(--ink-primary)]">
                              {draft.sourceId}
                            </code>
                          </span>
                          <time dateTime={draft.date}>{draft.date}</time>
                          <span>{draft.readMinutes} min read</span>
                          <span>{formatAuthors(draft.authors)}</span>
                        </div>
                      </div>

                      <MetricStrip
                        items={draftMetrics}
                        layout="inline"
                        bordered="none"
                      />

                      <p className="max-w-3xl text-sm leading-6 text-[var(--ink-secondary)]">
                        <span className="font-medium text-[var(--ink-primary)]">
                          Claim scope:{" "}
                        </span>
                        {draft.claimScope}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                        <Link
                          href={draft.href}
                          className="inline-flex items-center gap-1 font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)] hover:decoration-[var(--accent-hover)]"
                        >
                          <span>Read full draft &amp; claim ledger</span>
                          <ArrowRight
                            strokeWidth={1.75}
                            aria-hidden="true"
                            className="h-3 w-3"
                          />
                        </Link>
                        {cat ? (
                          <Link
                            href={cat.starHref}
                            className="editorial-link text-[var(--ink-secondary)]"
                          >
                            Inspect orbit fit
                          </Link>
                        ) : null}
                        <Link
                          href={`/verification#${draft.sourceId}`}
                          className="editorial-link text-[var(--ink-secondary)]"
                        >
                          Verification decision
                        </Link>
                      </div>

                      <PublicationCitationBar
                        compact
                        bibtex={draft.bibtexCitation}
                        aastex={draft.latexContent}
                        aastexLabel="Copy AASTeX"
                      />
                    </li>
                  );
                })}
              </ol>
            ) : (
              <EmptyState
                compact
                tone="empty"
                title="No verification-qualified candidate drafts"
                description="Per-source drafts are created only when a source satisfies all ten verification checks, complete five-table DR4 NSS coverage, and three-fold chronological holdout prediction."
              />
            )}
          </section>

          {/* Track 4: Technical Reports & Verification Standards */}
          <section
            id="technical-reports"
            aria-labelledby="track-reports-heading"
            className="space-y-5"
          >
            <SectionHeader
              id="track-reports-heading"
              as="h2"
              title={PUBLICATIONS_COPY.tracks.reports.title}
              description={PUBLICATIONS_COPY.tracks.reports.description}
            />

            {technicalReports.length > 0 ? (
              <ol className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)]">
                {technicalReports.map((report) => (
                  <li key={report.slug} className="space-y-3 py-6">
                    <div className="space-y-1.5">
                      <h3 className="text-base font-semibold leading-snug text-[var(--ink-primary)] sm:text-lg">
                        <Link href={report.href} className="editorial-link">
                          {report.title}
                        </Link>
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--ink-secondary)] tnum">
                        <Badge tone="neutral">{report.documentType}</Badge>
                        <time
                          dateTime={report.date}
                          className="font-medium text-[var(--ink-primary)]"
                        >
                          {report.date}
                        </time>
                        <span>
                          {report.readMinutes} min read ·{" "}
                          {report.wordCount.toLocaleString()} words
                        </span>
                      </div>
                    </div>

                    <p className="max-w-3xl text-sm leading-6 text-[var(--ink-secondary)]">
                      {report.summary}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                      <Link
                        href={report.href}
                        className="inline-flex items-center gap-1 font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)] hover:decoration-[var(--accent-hover)]"
                      >
                        <span>Read technical report</span>
                        <ArrowRight
                          strokeWidth={1.75}
                          aria-hidden="true"
                          className="h-3 w-3"
                        />
                      </Link>
                      {report.researchHref ? (
                        <Link
                          href={report.researchHref}
                          className="editorial-link text-[var(--ink-secondary)]"
                        >
                          Research release summary
                        </Link>
                      ) : null}
                      <Link
                        href={report.libraryHref}
                        className="editorial-link text-[var(--ink-muted)]"
                      >
                        Raw library file
                      </Link>
                    </div>

                    <PublicationCitationBar
                      compact
                      bibtex={report.bibtexCitation}
                    />
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState
                compact
                tone="unavailable"
                title="No technical reports available"
                description="Tracked methods and strategy reports were not found on disk."
                codeDetail="results/ · docs/"
              />
            )}
          </section>
        </div>
      )}
    </div>
  );
}
