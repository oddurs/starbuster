import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Download } from "lucide-react";
import { loadLiveCatalog } from "@/lib/results";
import {
  getFeaturedResearchPosts,
  listResearchPosts,
  type ResearchPostKind,
} from "@/lib/research";
import { loadPublicationsCatalog } from "@/lib/publications";
import { loadCalibrationJson } from "@/lib/paper";
import { readVerification } from "@/lib/verification";
import {
  ARCHIVE_ACKNOWLEDGMENTS,
  AUDIENCE_PATHWAYS,
  LANDING_COPY,
  SCIENTIFIC_DISCLAIMER,
} from "@/lib/copy";
import { fmtNum, fmtValErr } from "@/lib/format";
import {
  Badge,
  ButtonLink,
  Callout,
  EmptyState,
  MetricStrip,
  SectionHeader,
  type BadgeTone,
  type MetricStripItem,
} from "@/components/ui";
import { PeriodEccentricityPlot } from "@/components/charts";
import type {
  CatalogPayload,
  Discovery,
  RejectedCandidate,
} from "@/lib/types";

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
  return rejected.map((r) => ({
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
  }));
}

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    absolute: "Stjarna — Gaia DR4 orbit discovery and verification",
  },
  description: LANDING_COPY.subtitle,
};

function postKindTone(kind: ResearchPostKind): BadgeTone {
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

interface CalibrationSummary {
  nNull: number | null;
  nFalsePositives: number | null;
  nFarFailed: number | null;
  farUpper95Pct: number | null;
  nInjections: number | null;
  nRecovered: number | null;
  recovery3200Pct: number | null;
  nBenchmarks: number | null;
  nBenchmarksPassed: number | null;
  maxBenchmarkPullSigma: number | null;
  nAdversarial: number | null;
  nAdversarialRejected: number | null;
  nAdversarialFailed: number | null;
  parallaxZeroPointMas: number | null;
  parallaxSysSigmaMas: number | null;
  perspectiveMaxUas: number | null;
}

function numOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function summarizeCalibration(
  raw: Record<string, unknown> | null
): CalibrationSummary | null {
  if (!raw) return null;

  const far = (raw.far ?? null) as Record<string, unknown> | null;
  const comp = (raw.completeness ?? null) as Record<string, unknown> | null;
  const byPeriod = (comp?.by_period_d ?? null) as Record<string, unknown> | null;
  const adv = (raw.adversarial ?? null) as Record<string, unknown> | null;
  const sys = (raw.systematics ?? null) as Record<string, unknown> | null;
  const benchmarks = Array.isArray(raw.benchmarks)
    ? (raw.benchmarks as Array<Record<string, unknown>>)
    : [];

  let maxBenchmarkPullSigma: number | null = null;
  for (const b of benchmarks) {
    const pull = numOrNull(b.max_pull_sigma);
    if (pull !== null) {
      maxBenchmarkPullSigma =
        maxBenchmarkPullSigma === null
          ? Math.abs(pull)
          : Math.max(maxBenchmarkPullSigma, Math.abs(pull));
    }
  }

  const farUpper = numOrNull(far?.far_upper_95cl);
  const rec3200 = numOrNull(byPeriod?.["3200"]);

  return {
    nNull: numOrNull(far?.n_null),
    nFalsePositives: numOrNull(far?.n_false_positives),
    nFarFailed: numOrNull(far?.n_failed),
    farUpper95Pct: farUpper !== null ? farUpper * 100 : null,
    nInjections: numOrNull(comp?.n_injections),
    nRecovered: numOrNull(comp?.n_recovered),
    recovery3200Pct: rec3200 !== null ? rec3200 * 100 : null,
    nBenchmarks: benchmarks.length > 0 ? benchmarks.length : null,
    nBenchmarksPassed: numOrNull(adv?.n_real_benchmarks_passed),
    maxBenchmarkPullSigma,
    nAdversarial: numOrNull(adv?.n_adversarial),
    nAdversarialRejected: numOrNull(adv?.n_rejected),
    nAdversarialFailed: numOrNull(adv?.n_failed),
    parallaxZeroPointMas: numOrNull(sys?.parallax_zero_point_mas),
    parallaxSysSigmaMas: numOrNull(sys?.parallax_sys_sigma_mas),
    perspectiveMaxUas: numOrNull(
      sys?.perspective_accel_max_displacement_uas_discoveries
    ),
  };
}

export default function HomePage() {
  let catalog: CatalogPayload | null = null;
  let catalogError: string | null = null;
  try {
    catalog = loadLiveCatalog();
  } catch (err) {
    catalogError =
      err instanceof Error ? err.message : "Live catalog could not be loaded.";
  }

  const allPosts = listResearchPosts();
  const featuredPosts = getFeaturedResearchPosts(4);
  const publications = loadPublicationsCatalog();
  const calibration = summarizeCalibration(loadCalibrationJson());
  const verification = readVerification();

  const verificationCounts =
    verification !== "missing" && verification !== "invalid"
      ? {
          total: verification.rows.length,
          ready: verification.rows.filter(
            (r) => r.qualification.status === "READY"
          ).length,
          blocked: verification.rows.filter(
            (r) => r.qualification.status === "BLOCKED"
          ).length,
          policyVersion: verification.policy_version,
        }
      : null;

  const activeNiches = catalog
    ? catalog.niches.filter((n) => n.screened > 0).length
    : 0;
  const rvScoredCount = catalog
    ? [...catalog.discoveries, ...catalog.rejected].filter(
        (item) => item.rv_modes?.status === "scored"
      ).length
    : 0;
  const jointCount = catalog
    ? catalog.discoveries.filter((d) => d.mode === "joint").length
    : 0;
  const tripleCount = catalog
    ? catalog.discoveries.filter((d) => d.mode === "triple").length
    : 0;
  const astroCount = catalog
    ? catalog.discoveries.length - jointCount - tripleCount
    : 0;

  const scopeMetrics: MetricStripItem[] = [];
  if (catalog) {
    scopeMetrics.push(
      {
        label: "passed candidates",
        value: catalog.summary.passed,
        detail: `${catalog.summary.tiers.GOLD} Gold · ${catalog.summary.tiers.VERIFIED} Verified · ${catalog.summary.tiers.PROVISIONAL} Provisional`,
      },
      {
        label: "screened targets",
        value: catalog.summary.screened,
        detail: `${activeNiches} Gaia DR4 niches`,
      },
      {
        label: "RV period sets scored",
        value: rvScoredCount,
      }
    );
  }
  scopeMetrics.push({
    label: "research releases",
    value: allPosts.length,
    detail: `${publications.counts.candidateDrafts} qualified drafts`,
  });

  const preprint = publications.catalogPreprint;
  const drafts = publications.candidateDrafts;

  return (
    <div className="space-y-16 sm:space-y-20">
      {/* Hero */}
      <section className="space-y-6">
        <div className="max-w-3xl space-y-4">
          <h1 className="text-3xl font-semibold leading-[1.15] text-zinc-950 sm:text-4xl">
            {LANDING_COPY.title}
          </h1>
          <p className="max-w-2xl text-base leading-7 text-zinc-600">
            {LANDING_COPY.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <ButtonLink href="/catalog" variant="primary" size="md">
            <span>Open observatory workbench</span>
            <ArrowRight
              strokeWidth={1.75}
              aria-hidden="true"
              className="h-4 w-4"
            />
          </ButtonLink>
          <ButtonLink href="/research" variant="secondary" size="md">
            Read research releases
          </ButtonLink>
          <ButtonLink href="/publications" variant="secondary" size="md">
            Browse publications
          </ButtonLink>
        </div>

        <MetricStrip
          items={scopeMetrics}
          layout="inline"
          bordered="top-bottom"
        />
      </section>

      {/* Featured Academic Figure */}
      <section aria-labelledby="live-population-heading" className="space-y-5">
        <SectionHeader
          id="live-population-heading"
          as="h2"
          title={LANDING_COPY.sections.figuresHeading}
          description={
            catalog ? (
              <>
                Live solutions from{" "}
                <code className="font-code text-xs text-zinc-700">
                  results/discoveries.json
                </code>{" "}
                across {jointCount} joint astrometry+RV fits, {astroCount}{" "}
                astrometry-only fits, and {tripleCount} orbit+acceleration
                triple fits. Dashed vertical rules mark Gaia scanning-law and
                baseline periods (63 d, 365.25 d, 5.5 yr). Select any passed
                point to open its orbital dossier.
              </>
            ) : (
              LANDING_COPY.sections.figuresLead
            )
          }
          actions={
            <Link
              href="/catalog"
              className="editorial-link inline-flex items-center gap-1 text-sm font-medium"
            >
              <span>Full catalog &amp; diagrams</span>
              <ArrowRight
                strokeWidth={1.6}
                aria-hidden="true"
                className="h-3.5 w-3.5"
              />
            </Link>
          }
        />

        {catalog ? (
          <PeriodEccentricityPlot
            discoveries={trimDiscoveriesForPlot(catalog.discoveries)}
            rejected={trimRejectedForPlot(catalog.rejected)}
            figureNumber={1}
          />
        ) : (
          <EmptyState
            tone="unavailable"
            title="Live catalog unavailable"
            description={
              catalogError ??
              "The live catalog output could not be read from disk."
            }
            codeDetail="results/discoveries.json"
          />
        )}
      </section>

      {/* Three Researcher Pathways */}
      <section aria-labelledby="pathways-heading" className="space-y-5">
        <SectionHeader
          id="pathways-heading"
          as="h2"
          title={LANDING_COPY.sections.pathwaysHeading}
          description={LANDING_COPY.sections.pathwaysLead}
        />

        <div className="grid grid-cols-1 divide-y divide-zinc-200 border-y border-zinc-200 md:grid-cols-3 md:divide-x md:divide-y-0">
          {AUDIENCE_PATHWAYS.map((pathway) => {
            const extraLinks =
              pathway.id === "audit"
                ? [
                    { label: "Publications & drafts", href: "/publications" },
                    ...pathway.links,
                  ]
                : pathway.links;

            return (
              <div
                key={pathway.id}
                className="flex flex-col justify-between py-6 md:px-6 md:first:pl-0 md:last:pr-0"
              >
                <div>
                  <p className="text-xs text-zinc-500">{pathway.audience}</p>
                  <h3 className="mt-1.5 text-base font-semibold leading-snug text-zinc-950">
                    {pathway.title}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-zinc-600">
                    {pathway.description}
                  </p>
                </div>

                <div className="mt-5 space-y-2.5">
                  <div>
                    <Link
                      href={pathway.primaryHref}
                      className="inline-flex items-center gap-1 text-sm font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 transition-colors hover:text-blue-900 hover:decoration-blue-700"
                    >
                      <span>{pathway.primaryLabel}</span>
                      <ArrowRight
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className="h-3.5 w-3.5"
                      />
                    </Link>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    {extraLinks.map((link) => (
                      <Link
                        key={link.href}
                        href={link.href}
                        className="editorial-link text-zinc-600"
                      >
                        {link.label}
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Latest Research Releases */}
      <section aria-labelledby="releases-heading" className="space-y-5">
        <SectionHeader
          id="releases-heading"
          as="h2"
          title={LANDING_COPY.sections.releasesHeading}
          description={LANDING_COPY.sections.releasesLead}
          actions={
            <Link
              href="/research"
              className="editorial-link inline-flex items-center gap-1 text-sm font-medium tnum"
            >
              <span>All {allPosts.length} releases</span>
              <ArrowRight
                strokeWidth={1.6}
                aria-hidden="true"
                className="h-3.5 w-3.5"
              />
            </Link>
          }
        />

        {featuredPosts.length > 0 ? (
          <ol className="divide-y divide-zinc-200 border-y border-zinc-200">
            {featuredPosts.map((post) => {
              const linkedCatalogCount = post.relatedSources.filter(
                (s) => s.inCatalog
              ).length;

              return (
                <li
                  key={post.slug}
                  className="grid grid-cols-1 gap-2 py-5 sm:grid-cols-12 sm:gap-6"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 tnum sm:col-span-3 sm:flex-col sm:items-start sm:gap-1.5">
                    <time dateTime={post.date} className="font-medium text-zinc-700">
                      {post.date}
                    </time>
                    <Badge tone={postKindTone(post.kind)}>{post.kind}</Badge>
                    <span>{post.readMinutes} min read</span>
                  </div>

                  <div className="min-w-0 space-y-1.5 sm:col-span-9">
                    <h3 className="text-base font-semibold leading-snug text-zinc-950">
                      <Link
                        href={post.href}
                        className="editorial-link"
                      >
                        {post.title}
                      </Link>
                    </h3>
                    <p className="text-sm leading-6 text-zinc-600">
                      {post.summary}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-zinc-500 tnum">
                      <Link
                        href={post.href}
                        className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
                      >
                        Read release
                      </Link>
                      {post.subReportCount > 0 ? (
                        <span>
                          {post.subReportCount}{" "}
                          {post.subReportCount === 1
                            ? "sub-report"
                            : "sub-reports"}
                        </span>
                      ) : null}
                      {linkedCatalogCount > 0 ? (
                        <span>
                          {linkedCatalogCount} linked catalog{" "}
                          {linkedCatalogCount === 1 ? "source" : "sources"}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <EmptyState
            compact
            tone="unavailable"
            title="No research releases loaded"
            description="Tracked release reports were not found on disk."
            codeDetail="results/ · docs/"
          />
        )}
      </section>

      {/* Publications & Open Artifacts Preview */}
      <section aria-labelledby="publications-heading" className="space-y-5">
        <SectionHeader
          id="publications-heading"
          as="h2"
          title={LANDING_COPY.sections.publicationsHeading}
          description={LANDING_COPY.sections.publicationsLead}
          actions={
            <Link
              href="/publications"
              className="editorial-link inline-flex items-center gap-1 text-sm font-medium"
            >
              <span>Open publications hub</span>
              <ArrowRight
                strokeWidth={1.6}
                aria-hidden="true"
                className="h-3.5 w-3.5"
              />
            </Link>
          }
        />

        <div className="grid grid-cols-1 divide-y divide-zinc-200 border-y border-zinc-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Catalog Preprint */}
          <div className="space-y-4 py-6 lg:col-span-6 lg:pr-8">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 tnum">
              <span className="font-medium text-zinc-700">
                Catalog preprint &amp; data release
              </span>
              {preprint ? (
                <>
                  <Badge tone="warn">{preprint.statusLabel}</Badge>
                  <span>v{preprint.version}</span>
                  <span>{preprint.date}</span>
                </>
              ) : null}
            </div>

            {preprint ? (
              <>
                <h3 className="text-base font-semibold leading-snug text-zinc-950">
                  <Link href={preprint.href} className="editorial-link">
                    {preprint.manuscriptTitle}
                  </Link>
                </h3>
                <p className="text-sm leading-6 text-zinc-600 tnum">
                  Strict complete-coverage subset retaining{" "}
                  <strong className="font-semibold text-zinc-950">
                    {preprint.counts.publishable} publishable
                  </strong>{" "}
                  systems and documenting{" "}
                  <strong className="font-semibold text-zinc-950">
                    {preprint.counts.excluded} excluded
                  </strong>{" "}
                  systems out of {preprint.counts.totalVetted} vetted primary
                  candidates.
                </p>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs">
                  <Link
                    href={preprint.href}
                    className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
                  >
                    Read structured preview
                  </Link>
                  <a
                    href="/api/export/publishable-ecsv"
                    download
                    className="editorial-link inline-flex items-center gap-1 text-zinc-700"
                  >
                    <Download
                      strokeWidth={1.6}
                      aria-hidden="true"
                      className="h-3 w-3 text-zinc-500"
                    />
                    <span>ECSV</span>
                  </a>
                  <a
                    href="/api/export/publishable-votable"
                    download
                    className="editorial-link inline-flex items-center gap-1 text-zinc-700"
                  >
                    <Download
                      strokeWidth={1.6}
                      aria-hidden="true"
                      className="h-3 w-3 text-zinc-500"
                    />
                    <span>VOTable</span>
                  </a>
                  <a
                    href="/api/export/submission-bibtex"
                    download
                    className="editorial-link inline-flex items-center gap-1 text-zinc-700"
                  >
                    <Download
                      strokeWidth={1.6}
                      aria-hidden="true"
                      className="h-3 w-3 text-zinc-500"
                    />
                    <span>BibTeX</span>
                  </a>
                  <a
                    href="/api/export/checksums"
                    download
                    className="editorial-link inline-flex items-center gap-1 text-zinc-700"
                  >
                    <Download
                      strokeWidth={1.6}
                      aria-hidden="true"
                      className="h-3 w-3 text-zinc-500"
                    />
                    <span>SHA-256</span>
                  </a>
                </div>
              </>
            ) : (
              <EmptyState
                compact
                tone="unavailable"
                title="Catalog preprint unavailable"
                description="The RNAAS manuscript draft has not been exported yet."
                codeDetail="results/submission/manuscript_rnaas.tex"
              />
            )}
          </div>

          {/* Qualified Candidate Research Drafts */}
          <div className="space-y-4 py-6 lg:col-span-6 lg:pl-8">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 tnum">
              <span className="font-medium text-zinc-700">
                Verification-qualified candidate drafts
              </span>
              <span>
                {drafts.length}{" "}
                {drafts.length === 1 ? "unsubmitted draft" : "unsubmitted drafts"}
                {verificationCounts
                  ? ` of ${verificationCounts.total} evaluated`
                  : ""}
              </span>
            </div>

            {drafts.length > 0 ? (
              <ul className="divide-y divide-zinc-200">
                {drafts.map((draft) => {
                  const cat = draft.catalogEntry;
                  const val = draft.heldOutValidation;
                  return (
                    <li
                      key={draft.slug}
                      className="space-y-1.5 py-3.5 first:pt-0 last:pb-0"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Badge tone="warn">Unsubmitted draft</Badge>
                        {cat?.designation ? (
                          <span className="font-medium text-zinc-900">
                            {cat.designation}
                          </span>
                        ) : null}
                        <code className="font-code text-zinc-600">
                          {draft.sourceId}
                        </code>
                      </div>

                      <h3 className="text-sm font-semibold leading-snug text-zinc-950">
                        <Link href={draft.href} className="editorial-link">
                          {draft.title}
                        </Link>
                      </h3>

                      <p className="text-xs leading-5 text-zinc-600 tnum">
                        {cat ? (
                          <>
                            P = {fmtValErr(cat.period, cat.periodError, 2, "d")} · e ={" "}
                            {fmtNum(cat.eccentricity, 3)}
                          </>
                        ) : null}
                        {val.nullRmsMas !== null && val.orbitRmsMas !== null ? (
                          <>
                            {cat ? " · " : ""}Held-out RMS{" "}
                            {fmtNum(val.nullRmsMas, 3)} →{" "}
                            {fmtNum(val.orbitRmsMas, 4)} mas
                          </>
                        ) : null}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                        <Link
                          href={draft.href}
                          className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
                        >
                          Read draft &amp; claim ledger
                        </Link>
                        {cat ? (
                          <Link
                            href={cat.starHref}
                            className="editorial-link text-zinc-600"
                          >
                            Inspect orbit fit
                          </Link>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState
                compact
                tone="empty"
                title="No qualified candidate drafts"
                description="Per-source drafts appear here once a source passes ten-pillar verification and three-fold chronological holdout prediction."
              />
            )}
          </div>
        </div>
      </section>

      {/* Scientific Scope, Calibration & Reproducibility Band */}
      <section
        aria-labelledby="scope-reproducibility-heading"
        className="space-y-6 border-t border-zinc-200 pt-10"
      >
        <SectionHeader
          id="scope-reproducibility-heading"
          as="h2"
          title="Scientific scope, calibration, and data acknowledgments"
          description={
            <>
              Empirical calibration bounds from{" "}
              <code className="font-code text-xs text-zinc-700">
                results/paper/calibration.json
              </code>{" "}
              and archive attributions.
            </>
          }
          actions={
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <Link href="/methods" className="editorial-link font-medium">
                Calibration details
              </Link>
              <Link href="/architecture" className="editorial-link font-medium">
                Pipeline architecture
              </Link>
            </div>
          }
        />

        <Callout tone="neutral" title={LANDING_COPY.evidenceBannerTitle}>
          {SCIENTIFIC_DISCLAIMER}
        </Callout>

        {calibration ? (
          <dl className="grid grid-cols-1 gap-x-8 gap-y-5 border-y border-zinc-200 py-5 text-sm sm:grid-cols-2 lg:grid-cols-4 tnum">
            <div>
              <dt className="text-xs font-medium text-zinc-500">
                Synthetic null false alerts
              </dt>
              <dd className="mt-1 font-semibold text-zinc-950">
                {calibration.nFalsePositives !== null &&
                calibration.nNull !== null
                  ? `${calibration.nFalsePositives} / ${calibration.nNull}`
                  : "—"}
              </dd>
              <dd className="mt-0.5 text-xs leading-5 text-zinc-600">
                {calibration.farUpper95Pct !== null
                  ? `95% upper bound ${fmtNum(calibration.farUpper95Pct, 2)}%${
                      calibration.nFarFailed !== null && calibration.nFarFailed > 0
                        ? ` (${calibration.nFarFailed} failed trials counted as alerts).`
                        : " across four null classes."
                    }`
                  : "Primary astrometric vetting null suite."}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-zinc-500">
                Injection recovery
              </dt>
              <dd className="mt-1 font-semibold text-zinc-950">
                {calibration.nRecovered !== null &&
                calibration.nInjections !== null
                  ? `${calibration.nRecovered} / ${calibration.nInjections}`
                  : "—"}
              </dd>
              <dd className="mt-0.5 text-xs leading-5 text-zinc-600">
                {calibration.recovery3200Pct !== null
                  ? `Drops to ${fmtNum(calibration.recovery3200Pct, 0)}% at 3,200 d beyond the 5.5 yr baseline.`
                  : "Tested across period, eccentricity, and S/N."}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-zinc-500">
                Gaia DR4 NSS benchmarks
              </dt>
              <dd className="mt-1 font-semibold text-zinc-950">
                {calibration.nBenchmarks !== null
                  ? `${calibration.nBenchmarks} fitted`
                  : "—"}
              </dd>
              <dd className="mt-0.5 text-xs leading-5 text-zinc-600">
                {calibration.maxBenchmarkPullSigma !== null
                  ? `Max parameter pull ${fmtNum(calibration.maxBenchmarkPullSigma, 2)}σ across reference orbits.`
                  : calibration.nBenchmarksPassed !== null &&
                      calibration.nBenchmarks !== null
                    ? `${calibration.nBenchmarksPassed}/${calibration.nBenchmarks} complete verification passes; pull comparison not requested.`
                    : "Reference fits against Gaia DR4 NSS."}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-zinc-500">
                Adversarial artifact suite
              </dt>
              <dd className="mt-1 font-semibold text-zinc-950">
                {calibration.nAdversarialRejected !== null &&
                calibration.nAdversarial !== null
                  ? `${calibration.nAdversarialRejected} / ${calibration.nAdversarial} rejected`
                  : "—"}
              </dd>
              <dd className="mt-0.5 text-xs leading-5 text-zinc-600">
                {calibration.nAdversarialFailed !== null &&
                calibration.nAdversarialFailed > 0
                  ? `${calibration.nAdversarialFailed} fit ${calibration.nAdversarialFailed === 1 ? "error" : "errors"}; PSF harmonics, scan aliases, and drift.`
                  : "PSF harmonics, scan aliases, glitches, and secular drift."}
              </dd>
            </div>
          </dl>
        ) : null}

        <div className="space-y-3">
          <p className="max-w-3xl text-xs leading-5 text-zinc-600">
            {ARCHIVE_ACKNOWLEDGMENTS.summary}
          </p>
          <ul className="grid grid-cols-1 gap-x-6 gap-y-2 text-xs text-zinc-600 sm:grid-cols-2 lg:grid-cols-4">
            {ARCHIVE_ACKNOWLEDGMENTS.services.map((service) => (
              <li key={service.name} className="space-y-0.5">
                <a
                  href={service.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
                >
                  <span>{service.name}</span>
                  <ArrowUpRight
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className="h-3 w-3"
                  />
                </a>
                <p className="leading-5 text-zinc-500">{service.role}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
