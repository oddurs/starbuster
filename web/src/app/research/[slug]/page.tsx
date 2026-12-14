import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, FileText } from "lucide-react";
import {
  getResearchPostBySlug,
  listResearchPosts,
  type ResearchPostKind,
} from "@/lib/research";
import { loadLiveCatalog, trimCatalogForClient } from "@/lib/results";
import { loadCalibrationJson } from "@/lib/paper";
import { buildArchitectureSnapshot } from "@/lib/architecture";
import { loadCompanionPaperBundle } from "@/lib/companion-papers";
import { canonicalUrl } from "@/lib/seo";
import { fmtNum, formatMode } from "@/lib/format";
import {
  Badge,
  Breadcrumbs,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
  formatStatusLabel,
  formatTierLabel,
  verificationTone,
  type BadgeTone,
} from "@/components/ui";
import type { BenchmarkPullEntry } from "@/components/charts/BenchmarkPullChart";
import type {
  CompletenessCell,
  CompletenessData,
} from "@/components/charts/CompletenessMatrixPlot";
import {
  ResearchContextualFigure,
  type ResearchContextualFigureSpec,
} from "@/components/ResearchContextualFigure";
import { MarkdownArticle } from "@/components/MarkdownArticle";

const FLAGSHIP_COMPANION_FIGURE_IDS = [
  "screening",
  "checks",
  "prior-overlap",
] as const;

export const dynamic = "force-dynamic";

function kindTone(kind: ResearchPostKind): BadgeTone {
  switch (kind) {
    case "Discovery release":
      return "accent";
    case "Methods & validation":
      return "pass";
    case "Negative result & audit":
      return "warn";
    case "Research strategy":
      return "neutral";
  }
}

function parseBenchmarks(
  calibration: Record<string, unknown> | null
): BenchmarkPullEntry[] {
  if (!calibration || !Array.isArray(calibration.benchmarks)) return [];
  const entries: BenchmarkPullEntry[] = [];
  for (const item of calibration.benchmarks as Array<Record<string, unknown>>) {
    if (
      typeof item?.name !== "string" ||
      typeof item?.source_id !== "string" ||
      typeof item?.pulls !== "object" ||
      item.pulls === null
    ) {
      continue;
    }
    const rawPulls = item.pulls as Record<string, unknown>;
    const numOrNull = (val: unknown): number | null =>
      typeof val === "number" && Number.isFinite(val) ? val : null;

    entries.push({
      key: typeof item.key === "string" ? item.key : undefined,
      name: item.name,
      source_id: item.source_id,
      period: numOrNull(item.period) ?? undefined,
      max_pull_sigma: numOrNull(item.max_pull_sigma),
      rms_mas: numOrNull(item.rms_mas),
      verification_status:
        typeof item.verification_status === "string"
          ? item.verification_status
          : null,
      pulls: {
        period: numOrNull(rawPulls.period),
        eccentricity: numOrNull(rawPulls.eccentricity),
        semi_major_axis: numOrNull(rawPulls.semi_major_axis),
        inclination: numOrNull(rawPulls.inclination),
      },
    });
  }
  return entries;
}

function parseCompleteness(
  calibration: Record<string, unknown> | null
): CompletenessData | null {
  if (!calibration || typeof calibration.completeness !== "object" || !calibration.completeness) {
    return null;
  }
  const raw = calibration.completeness as Record<string, unknown>;
  if (!Array.isArray(raw.cells) || raw.cells.length === 0) return null;

  const cells: CompletenessCell[] = [];
  for (const c of raw.cells as Array<Record<string, unknown>>) {
    if (
      typeof c?.period_d !== "number" ||
      typeof c?.snr !== "number" ||
      typeof c?.n_trials !== "number" ||
      typeof c?.n_recovered !== "number"
    ) {
      continue;
    }
    cells.push({
      period_d: c.period_d,
      snr: c.snr,
      eccentricity: typeof c.eccentricity === "number" ? c.eccentricity : undefined,
      n_trials: c.n_trials,
      n_recovered: c.n_recovered,
      completeness: typeof c.completeness === "number" ? c.completeness : undefined,
      rate: typeof c.rate === "number" ? c.rate : undefined,
    });
  }
  if (cells.length === 0) return null;

  return {
    n_injections:
      typeof raw.n_injections === "number" ? raw.n_injections : undefined,
    n_recovered:
      typeof raw.n_recovered === "number"
        ? raw.n_recovered
        : cells.reduce((sum, cell) => sum + cell.n_recovered, 0),
    overall: typeof raw.overall === "number" ? raw.overall : undefined,
    cells,
  };
}

function buildContextualFigureSpec(
  slug: string
): ResearchContextualFigureSpec | null {
  if (slug === "academic-scholarly-papers-2026-12-13") {
    try {
      const bundle = loadCompanionPaperBundle();
      if (!bundle) return null;
      const figureById = new Map(bundle.figures.map((fig) => [fig.id, fig]));
      const selectedFigures = FLAGSHIP_COMPANION_FIGURE_IDS.map((id) =>
        figureById.get(id)
      ).filter((fig): fig is NonNullable<typeof fig> => Boolean(fig));
      if (selectedFigures.length === 0) return null;

      const reportTitlesBySlug: Record<string, string> = {};
      for (const rep of bundle.reports) {
        reportTitlesBySlug[rep.slug] = rep.shortTitle;
      }

      return {
        kind: "companion-figures",
        figures: selectedFigures,
        reportTitlesBySlug,
      };
    } catch {
      return null;
    }
  }

  if (slug === "broadening-2026-12-12") {
    try {
      const catalog = trimCatalogForClient(loadLiveCatalog());
      return {
        kind: "period-ecc",
        discoveries: catalog.discoveries,
        rejected: catalog.rejected,
        title:
          "Live Gaia DR4 period–eccentricity catalog including broadened niche passes",
        note: `Live catalog state showing all ${catalog.discoveries.length} passed candidates (including BH-039 through BH-050 added in this run) against Gaia scanning-law reference periods.`,
      };
    } catch {
      return null;
    }
  }

  if (slug === "release-2026-12-12") {
    try {
      const benchmarks = parseBenchmarks(loadCalibrationJson());
      if (benchmarks.length === 0) return null;
      return {
        kind: "benchmark-pulls",
        benchmarks,
        title: "Gaia DR4 NSS reference benchmark pulls",
        note: `Parameter pulls loaded from the live calibration benchmark snapshot across ${benchmarks.length} published Gaia DR4 NSS reference orbits.`,
      };
    } catch {
      return null;
    }
  }

  if (slug === "engine-2026-12-12") {
    try {
      const completeness = parseCompleteness(loadCalibrationJson());
      if (!completeness) return null;
      return {
        kind: "completeness",
        completeness,
        title: "Primary astrometric injection-recovery completeness",
        note: "Injection-recovery grid from the live calibration suite; recovery drops to 0% at 3,200 d beyond the 5.5 yr Gaia DR4 baseline.",
      };
    } catch {
      return null;
    }
  }

  if (slug === "verification-2026-12-12") {
    try {
      const snapshot = buildArchitectureSnapshot();
      if (snapshot.pillars.length === 0) return null;
      return {
        kind: "pillar-audit",
        pillars: snapshot.pillars,
        totalAudited: snapshot.nVettedWithVerification,
        title: "Live ten-pillar verification audit across vetted candidates",
        note: `Aggregated directly from the ${snapshot.nVettedWithVerification} vetted discoveries with verification records in the live catalog.`,
      };
    } catch {
      return null;
    }
  }

  if (slug === "search-2026-12-11") {
    try {
      const catalog = trimCatalogForClient(loadLiveCatalog());
      return {
        kind: "sky-map",
        discoveries: catalog.discoveries,
        rejected: catalog.rejected,
        title: "Equatorial sky distribution of screened Gaia DR4 targets",
      };
    } catch {
      return null;
    }
  }

  return null;
}

export async function generateMetadata(context: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await context.params;
  const post = getResearchPostBySlug(slug);
  if (!post) {
    return { title: "Research release not found" };
  }
  const pageUrl = canonicalUrl(post.href);
  return {
    title: post.title,
    description: post.summary,
    alternates: {
      canonical: pageUrl,
    },
    openGraph: {
      type: "article",
      title: post.title,
      description: post.summary,
      url: pageUrl,
      publishedTime: post.date,
      tags: post.tags,
    },
    twitter: {
      card: "summary",
      title: post.title,
      description: post.summary,
    },
  };
}

export default async function ResearchPostPage(context: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await context.params;
  const post = getResearchPostBySlug(slug);
  if (!post) {
    notFound();
  }

  const allPosts = listResearchPosts();
  const currentIdx = allPosts.findIndex((p) => p.slug === post.slug);
  const newerPost = currentIdx > 0 ? allPosts[currentIdx - 1] : null;
  const olderPost =
    currentIdx >= 0 && currentIdx < allPosts.length - 1
      ? allPosts[currentIdx + 1]
      : null;

  const contextualFigureSpec = buildContextualFigureSpec(post.slug);

  return (
    <div className="space-y-8">
      {/* Breadcrumb */}
      <Breadcrumbs
        items={[
          { label: "Research", href: "/research" },
          { label: post.slug, code: true },
        ]}
      />

      {/* Post Header */}
      <header className="space-y-3 border-b border-[var(--border-default)] pb-6">
        <h1 className="type-page max-w-3xl">{post.title}</h1>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--ink-secondary)] tnum">
          <Badge tone={kindTone(post.kind)}>{post.kind}</Badge>
          <time
            dateTime={post.date}
            className="font-medium text-[var(--ink-primary)]"
          >
            {post.date}
          </time>
          <span>
            {post.readMinutes} min read · {post.wordCount.toLocaleString()}{" "}
            words
          </span>
          <Link
            href={post.libraryHref}
            className="editorial-link text-[var(--ink-muted)]"
          >
            Raw library view
          </Link>
        </div>
      </header>

      {/* Key Findings Summary Band */}
      <section
        aria-labelledby="key-findings-heading"
        className="rounded-md border border-zinc-200 bg-zinc-50 p-5 sm:p-6"
      >
        <h2
          id="key-findings-heading"
          className="text-base font-semibold text-zinc-950"
        >
          Key findings
        </h2>
        <p className="mt-1.5 max-w-3xl text-sm leading-6 text-zinc-700">
          {post.summary}
        </p>

        {post.keyTakeaways.length > 0 ? (
          <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm leading-6 text-zinc-700">
            {post.keyTakeaways.map((point, idx) => (
              <li key={idx}>{point}</li>
            ))}
          </ul>
        ) : null}

        {post.tags.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-zinc-200 pt-3">
            {post.tags.map((tag) => (
              <span
                key={tag}
                className="rounded border border-zinc-200 bg-white px-2 py-0.5 text-xs text-zinc-600"
              >
                {tag}
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {/* Linked Catalog Sources */}
      {post.relatedSources.length > 0 ? (
        <section aria-labelledby="linked-sources-heading" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2
              id="linked-sources-heading"
              className="text-base font-semibold text-zinc-950"
            >
              Referenced Gaia DR4 sources
            </h2>
            <span className="text-xs text-[var(--ink-muted)] tnum">
              Cross-joined against live catalog
            </span>
          </div>

          <DataTable
            caption="Gaia DR4 sources highlighted in this release"
            minWidthClassName="min-w-[640px]"
          >
            <DataTableHead>
              <tr>
                <DataTableHeaderCell>Target</DataTableHeaderCell>
                <DataTableHeaderCell>Fit</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Period (d)</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Eccentricity</DataTableHeaderCell>
                <DataTableHeaderCell>Verification</DataTableHeaderCell>
                <DataTableHeaderCell nowrap={false}>
                  Role in report
                </DataTableHeaderCell>
              </tr>
            </DataTableHead>
            <DataTableBody>
              {post.relatedSources.map((src) => (
                <DataTableRow key={src.sourceId} interactive={Boolean(src.href)}>
                  <DataTableCell>
                    <div className="space-y-0.5">
                      {src.href ? (
                        <Link
                          href={src.href}
                          className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
                        >
                          {src.designation ?? src.simbadId ?? src.sourceId}
                        </Link>
                      ) : (
                        <span className="font-medium text-zinc-800">
                          {src.catalogStatus === "rejected"
                            ? "Rejected primary"
                            : "External / control"}
                        </span>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
                        <code className="font-code">{src.sourceId}</code>
                        {src.simbadId && src.designation ? (
                          <span>· {src.simbadId}</span>
                        ) : null}
                      </div>
                    </div>
                  </DataTableCell>
                  <DataTableCell muted nowrap>
                    {src.mode ? (
                      <div className="space-y-0.5 text-xs">
                        <div className="text-zinc-800">
                          {formatMode(src.mode)}
                        </div>
                        {src.tier ? (
                          <div className="text-zinc-500">
                            {formatTierLabel(src.tier)}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-xs text-zinc-500">—</span>
                    )}
                  </DataTableCell>
                  <DataTableNumericCell>
                    {src.periodDays !== null ? fmtNum(src.periodDays, 2) : "—"}
                  </DataTableNumericCell>
                  <DataTableNumericCell>
                    {src.eccentricity !== null
                      ? fmtNum(src.eccentricity, 3)
                      : "—"}
                  </DataTableNumericCell>
                  <DataTableCell nowrap>
                    {src.verificationStatus ? (
                      <Badge tone={verificationTone(src.verificationStatus)}>
                        {formatStatusLabel(src.verificationStatus)}
                      </Badge>
                    ) : (
                      <Badge tone="neutral">
                        {src.catalogStatus === "rejected"
                          ? "Rejected"
                          : "External"}
                      </Badge>
                    )}
                  </DataTableCell>
                  <DataTableCell muted className="max-w-xs text-xs leading-5">
                    {src.role}
                  </DataTableCell>
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>
        </section>
      ) : null}

      {/* Contextual Academic Figure */}
      {contextualFigureSpec ? (
        <ResearchContextualFigure spec={contextualFigureSpec} />
      ) : null}

      {/* Full 68ch Reading Column + Sticky Right Outline Rail */}
      <div className="grid grid-cols-1 gap-10 border-t border-zinc-200 pt-8 xl:grid-cols-[minmax(0,1fr)_240px]">
        <article className="min-w-0 max-w-[68ch]">
          <MarkdownArticle
            markdown={post.content}
            currentRelPath={post.relPath}
            pathToHref={post.pathToHref}
            stripFirstH1
          />
        </article>

        <aside className="no-print space-y-6 xl:sticky xl:top-20 xl:self-start">
          {post.headings.length > 0 ? (
            <nav aria-label="On this page">
              <div className="text-xs font-semibold text-zinc-900">
                On this page
              </div>
              <ul className="mt-2.5 space-y-1.5 border-l border-zinc-200 pl-3 text-xs">
                {post.headings.map((h) => (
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

          {post.subReports.length > 0 ? (
            <div className="border-t border-zinc-200 pt-5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                <FileText
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-[var(--ink-muted)]"
                />
                <span>Sibling sub-reports ({post.subReports.length})</span>
              </div>
              <ul className="mt-2.5 space-y-2 text-xs">
                {post.subReports.map((sub) => (
                  <li key={sub.relPath} className="space-y-0.5">
                    <Link
                      href={sub.href}
                      className="block leading-snug font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
                    >
                      {sub.title}
                    </Link>
                    <div className="text-zinc-500 tnum">
                      {sub.readMinutes} min read ·{" "}
                      {sub.wordCount.toLocaleString()} words
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="border-t border-zinc-200 pt-5">
            <div className="text-xs font-semibold text-zinc-900">
              Workbench links
            </div>
            <ul className="mt-2 space-y-1.5 text-xs">
              <li>
                <Link href="/catalog" className="editorial-link text-zinc-700">
                  Live candidate catalog
                </Link>
              </li>
              <li>
                <Link
                  href="/verification"
                  className="editorial-link text-zinc-700"
                >
                  Verification queue
                </Link>
              </li>
              <li>
                <Link
                  href="/publications"
                  className="editorial-link text-zinc-700"
                >
                  Publications hub
                </Link>
              </li>
              <li>
                <Link
                  href={post.libraryHref}
                  className="editorial-link text-zinc-700"
                >
                  Raw document library
                </Link>
              </li>
            </ul>
          </div>
        </aside>
      </div>

      {/* Previous / Next Release Navigation */}
      <nav
        aria-label="Adjacent research releases"
        className="no-print grid grid-cols-1 gap-4 border-t border-zinc-200 pt-6 sm:grid-cols-2"
      >
        <div>
          {newerPost ? (
            <Link
              href={newerPost.href}
              className="group block space-y-1 text-left"
            >
              <span className="inline-flex items-center gap-1 text-xs text-zinc-500">
                <ArrowLeft
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="h-3.5 w-3.5"
                />
                <span>Newer release · {newerPost.date}</span>
              </span>
              <span className="block text-sm font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 group-hover:text-blue-900 group-hover:decoration-blue-700">
                {newerPost.title}
              </span>
            </Link>
          ) : (
            <Link
              href="/research"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
            >
              <ArrowLeft
                strokeWidth={1.6}
                aria-hidden="true"
                className="h-3.5 w-3.5"
              />
              <span>Back to all research releases</span>
            </Link>
          )}
        </div>

        <div className="sm:text-right">
          {olderPost ? (
            <Link
              href={olderPost.href}
              className="group inline-block space-y-1 sm:text-right"
            >
              <span className="inline-flex items-center gap-1 text-xs text-zinc-500 sm:justify-end">
                <span>Earlier release · {olderPost.date}</span>
                <ArrowRight
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="h-3.5 w-3.5"
                />
              </span>
              <span className="block text-sm font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 group-hover:text-blue-900 group-hover:decoration-blue-700">
                {olderPost.title}
              </span>
            </Link>
          ) : null}
        </div>
      </nav>
    </div>
  );
}
