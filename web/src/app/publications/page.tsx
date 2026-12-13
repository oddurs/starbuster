import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { loadPublicationsCatalog } from "@/lib/publications";
import { PUBLICATIONS_COPY } from "@/lib/copy";
import { fmtNum, fmtValErr } from "@/lib/format";
import {
  Badge,
  ButtonLink,
  Callout,
  EmptyState,
  MetricStrip,
  SectionHeader,
  type MetricStripItem,
} from "@/components/ui";
import {
  PublicationCitationBar,
  type PublicationDownloadLink,
} from "@/components/PublicationCitationBar";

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
  const { catalogPreprint, candidateDrafts, technicalReports, counts } = catalog;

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
              <span>
                {counts.preprints}{" "}
                {counts.preprints === 1 ? "catalog preprint" : "catalog preprints"}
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
              {counts.totalVettedSystems > 0 ? (
                <span>
                  {counts.publishableCatalogSystems} included in draft /{" "}
                  {counts.excludedCatalogSystems} excluded of{" "}
                  {counts.totalVettedSystems} screening passes
                </span>
              ) : null}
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
          {/* Track 1: Catalog Preprint & Data Release */}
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
              <article className="space-y-5 border-y border-zinc-200 py-6">
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold leading-snug text-[var(--ink-primary)]">
                    <Link
                      href={catalogPreprint.href}
                      className="underline decoration-zinc-200 decoration-1 underline-offset-4 transition-colors hover:text-[var(--accent)] hover:decoration-[var(--accent)]"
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
                    className="editorial-link text-sm text-zinc-700"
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

          {/* Track 2: Verification-Qualified Candidate Research Drafts */}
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
              <ol className="divide-y divide-zinc-200 border-y border-zinc-200">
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
                        <h3 className="text-lg font-semibold leading-snug text-zinc-950">
                          <Link href={draft.href} className="editorial-link">
                            {draft.title}
                          </Link>
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-zinc-600 tnum">
                          <Badge tone="warn">Unsubmitted draft</Badge>
                          {cat?.designation ? (
                            <span className="font-semibold text-zinc-900">
                              {cat.designation}
                            </span>
                          ) : null}
                          {cat?.simbadId ? (
                            <span className="text-zinc-700">
                              {cat.simbadId}
                            </span>
                          ) : null}
                          <span>
                            Gaia DR4{" "}
                            <code className="font-code text-zinc-800">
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

                      <p className="max-w-3xl text-sm leading-6 text-zinc-600">
                        <span className="font-medium text-zinc-800">
                          Claim scope:{" "}
                        </span>
                        {draft.claimScope}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                        <Link
                          href={draft.href}
                          className="inline-flex items-center gap-1 font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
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
                            className="editorial-link text-zinc-700"
                          >
                            Inspect orbit fit
                          </Link>
                        ) : null}
                        <Link
                          href={`/verification#${draft.sourceId}`}
                          className="editorial-link text-zinc-700"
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

          {/* Track 3: Technical Reports & Verification Standards */}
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
              <ol className="divide-y divide-zinc-200 border-y border-zinc-200">
                {technicalReports.map((report) => (
                  <li key={report.slug} className="space-y-3 py-6">
                    <div className="space-y-1.5">
                      <h3 className="text-base font-semibold leading-snug text-zinc-950 sm:text-lg">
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

                    <p className="max-w-3xl text-sm leading-6 text-zinc-600">
                      {report.summary}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                      <Link
                        href={report.href}
                        className="inline-flex items-center gap-1 font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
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
                          className="editorial-link text-zinc-700"
                        >
                          Research release summary
                        </Link>
                      ) : null}
                      <Link
                        href={report.libraryHref}
                        className="editorial-link text-zinc-600"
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
