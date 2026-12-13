import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, FileText } from "lucide-react";
import {
  getResearchPostBySlug,
  listResearchPosts,
  type ResearchPostKind,
} from "@/lib/research";
import { loadLiveCatalog } from "@/lib/results";
import { loadCalibrationJson } from "@/lib/paper";
import { buildArchitectureSnapshot } from "@/lib/architecture";
import { fmtNum, formatMode } from "@/lib/format";
import {
  Badge,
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
import {
  BenchmarkPullChart,
  CompletenessMatrixPlot,
  PeriodEccentricityPlot,
  PillarAuditChart,
  SkyMapPlot,
  type BenchmarkPullEntry,
  type CompletenessCell,
  type CompletenessData,
} from "@/components/charts";
import { MarkdownArticle } from "@/components/MarkdownArticle";
import type { Discovery, RejectedCandidate } from "@/lib/types";

type RejectedWithMeta = RejectedCandidate & {
  metadata?: {
    ra?: number;
    dec?: number;
    phot_g_mean_mag?: number;
  } | null;
};

function trimDiscoveriesForPlot(discoveries: Discovery[]): Discovery[] {
  return discoveries.map((d) => ({
    source_id: d.source_id,
    designation: d.designation ?? null,
    custom_name: d.custom_name ?? null,
    niche: d.niche,
    mode: d.mode,
    passed: d.passed,
    tier: d.tier,
    classification: d.classification,
    rv_confirmed: d.rv_confirmed,
    nss_verified: d.nss_verified,
    simbad_id: d.simbad_id,
    simbad_otype: d.simbad_otype,
    simbad_sp_type: d.simbad_sp_type,
    simbad_known_binary: d.simbad_known_binary,
    loto_max_sigma: d.loto_max_sigma,
    loto_max_dp_rel: d.loto_max_dp_rel,
    loto_max_de: d.loto_max_de,
    reasons: d.reasons,
    metadata: d.metadata,
    fitted_at: d.fitted_at,
    period: d.period,
    period_error: d.period_error,
    eccentricity: d.eccentricity,
    eccentricity_error: d.eccentricity_error,
    t_periastron: d.t_periastron,
    t_periastron_error: d.t_periastron_error,
    semi_major_axis: d.semi_major_axis,
    semi_major_axis_error: d.semi_major_axis_error,
    inclination: d.inclination,
    inclination_error: d.inclination_error,
    arg_periastron: d.arg_periastron,
    arg_periastron_error: d.arg_periastron_error,
    pos_ascending_node: d.pos_ascending_node,
    pos_ascending_node_error: d.pos_ascending_node_error,
    parallax: d.parallax,
    parallax_error: d.parallax_error,
    pmra: d.pmra,
    pmra_error: d.pmra_error,
    pmdec: d.pmdec,
    pmdec_error: d.pmdec_error,
    mass_function: d.mass_function,
    mass_function_error: d.mass_function_error,
    jitter: d.jitter,
    rms_mas: d.rms_mas,
    single_star_rms_mas: d.single_star_rms_mas,
    n_transits: d.n_transits,
    n_ccd_kept: d.n_ccd_kept,
    n_ccd_total: d.n_ccd_total,
    tuwe_single: d.tuwe_single,
    tuwe_orbit: d.tuwe_orbit,
    dbic: d.dbic,
    dbic_vs_single: d.dbic_vs_single,
    dbic_vs_accel: d.dbic_vs_accel,
    dbic_vs_jerk: d.dbic_vs_jerk,
    max_phase_gap: d.max_phase_gap,
    n_cycles: d.n_cycles,
    significance: d.significance,
    alias_dbic: d.alias_dbic,
    verification: d.verification
      ? {
          overall_status: d.verification.overall_status,
          n_pass: d.verification.n_pass,
          n_warn: d.verification.n_warn,
          n_fail: d.verification.n_fail,
          checks: [],
        }
      : null,
    elapsed_s: d.elapsed_s,
    plot_path: d.plot_path,
    plot_url: d.plot_url,
  }));
}

function trimRejectedForPlot(rejected: RejectedCandidate[]): RejectedCandidate[] {
  return rejected.map((r) => {
    const withMeta = r as RejectedWithMeta;
    const base: RejectedWithMeta = {
      source_id: r.source_id,
      niche: r.niche,
      mode: r.mode,
      passed: r.passed,
      tier: r.tier,
      reasons: r.reasons,
      period: r.period,
      significance: r.significance,
      dbic_vs_single: r.dbic_vs_single,
      dbic_vs_jerk: r.dbic_vs_jerk,
      tuwe_single: r.tuwe_single,
      tuwe_orbit: r.tuwe_orbit,
      eccentricity: r.eccentricity,
    };
    if (withMeta.metadata) {
      base.metadata = {
        ra: withMeta.metadata.ra,
        dec: withMeta.metadata.dec,
        phot_g_mean_mag: withMeta.metadata.phot_g_mean_mag,
      };
    }
    return base;
  });
}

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

function renderContextualFigure(slug: string) {
  if (slug === "broadening-2026-12-12") {
    try {
      const catalog = loadLiveCatalog();
      return (
        <section aria-label="Contextual catalog figure" className="space-y-2">
          <PeriodEccentricityPlot
            discoveries={trimDiscoveriesForPlot(catalog.discoveries)}
            rejected={trimRejectedForPlot(catalog.rejected)}
            figureNumber={1}
            title="Live Gaia DR4 period–eccentricity catalog including broadened niche passes"
          />
          <p className="text-xs leading-5 text-zinc-500">
            Live state from{" "}
            <code className="font-code text-zinc-600">
              results/discoveries.json
            </code>{" "}
            showing all {catalog.discoveries.length} passed candidates (including
            BH-039 through BH-050 added in this run) against Gaia scanning-law
            reference periods.
          </p>
        </section>
      );
    } catch {
      return null;
    }
  }

  if (slug === "release-2026-12-12") {
    try {
      const benchmarks = parseBenchmarks(loadCalibrationJson());
      if (benchmarks.length === 0) return null;
      return (
        <section aria-label="Contextual benchmark figure" className="space-y-2">
          <BenchmarkPullChart
            benchmarks={benchmarks}
            figureNumber={1}
            title="Gaia DR4 NSS reference benchmark pulls"
          />
          <p className="text-xs leading-5 text-zinc-500">
            Parameter pulls loaded directly from{" "}
            <code className="font-code text-zinc-600">
              results/paper/calibration.json
            </code>{" "}
            across {benchmarks.length} published Gaia DR4 NSS benchmark orbits.
          </p>
        </section>
      );
    } catch {
      return null;
    }
  }

  if (slug === "engine-2026-12-12") {
    try {
      const completeness = parseCompleteness(loadCalibrationJson());
      if (!completeness) return null;
      return (
        <section
          aria-label="Contextual completeness figure"
          className="space-y-2"
        >
          <CompletenessMatrixPlot
            completeness={completeness}
            figureNumber={1}
            title="Primary astrometric injection-recovery completeness"
          />
          <p className="text-xs leading-5 text-zinc-500">
            Injection-recovery grid loaded from{" "}
            <code className="font-code text-zinc-600">
              results/paper/calibration.json
            </code>
            ; recovery drops to 0% at 3,200 d beyond the 5.5 yr Gaia DR4
            baseline.
          </p>
        </section>
      );
    } catch {
      return null;
    }
  }

  if (slug === "verification-2026-12-12") {
    try {
      const snapshot = buildArchitectureSnapshot();
      if (snapshot.pillars.length === 0) return null;
      return (
        <section
          aria-label="Contextual verification matrix figure"
          className="space-y-2"
        >
          <PillarAuditChart
            pillars={snapshot.pillars}
            totalAudited={snapshot.nVettedWithVerification}
            figureNumber={1}
            title="Live ten-pillar verification audit across vetted candidates"
          />
          <p className="text-xs leading-5 text-zinc-500">
            Aggregated directly from the{" "}
            {snapshot.nVettedWithVerification} vetted discoveries with
            verification records in{" "}
            <code className="font-code text-zinc-600">
              results/discoveries.json
            </code>
            .
          </p>
        </section>
      );
    } catch {
      return null;
    }
  }

  if (slug === "search-2026-12-11") {
    try {
      const catalog = loadLiveCatalog();
      return (
        <section aria-label="Contextual sky map figure" className="space-y-2">
          <SkyMapPlot
            discoveries={trimDiscoveriesForPlot(catalog.discoveries)}
            rejected={trimRejectedForPlot(catalog.rejected)}
            figureNumber={1}
            title="Equatorial sky distribution of screened Gaia DR4 targets"
          />
        </section>
      );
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
  return {
    title: post.title,
    description: post.summary,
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

  const contextualFigure = renderContextualFigure(post.slug);

  return (
    <div className="space-y-8">
      {/* Breadcrumb */}
      <nav
        aria-label="Research release breadcrumb"
        className="no-print flex flex-wrap items-center gap-2 text-xs text-zinc-500"
      >
        <Link
          href="/research"
          className="inline-flex items-center gap-1 font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
        >
          <ArrowLeft strokeWidth={1.75} aria-hidden="true" className="h-3.5 w-3.5" />
          <span>Research</span>
        </Link>
        <span className="text-zinc-300">/</span>
        <code className="font-code break-all text-zinc-600">{post.slug}</code>
      </nav>

      {/* Post Header */}
      <header className="space-y-3 border-b border-zinc-200 pb-6">
        <h1 className="max-w-3xl text-2xl font-semibold leading-tight text-zinc-950 sm:text-3xl">
          {post.title}
        </h1>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-zinc-600 tnum">
          <Badge tone={kindTone(post.kind)}>{post.kind}</Badge>
          <time dateTime={post.date} className="font-medium text-zinc-800">
            {post.date}
          </time>
          <span>
            {post.readMinutes} min read · {post.wordCount.toLocaleString()}{" "}
            words
          </span>
          <code className="font-code break-all text-zinc-500">
            {post.relPath}
          </code>
          <Link
            href={post.libraryHref}
            className="editorial-link text-zinc-600"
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
            <span className="text-xs text-zinc-500 tnum">
              Cross-joined live against{" "}
              <code className="font-code text-zinc-600">
                results/discoveries.json
              </code>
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
      {contextualFigure}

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
                  className="h-3.5 w-3.5 text-zinc-400"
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
