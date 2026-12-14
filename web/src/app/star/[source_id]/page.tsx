import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, ExternalLink, FileText } from "lucide-react";
import { getLiveDiscoveryById, loadLiveCatalog } from "@/lib/results";
import { findDraftForSourceId } from "@/lib/documents";
import { getPublicationBySlug } from "@/lib/publications";
import { readPaperArtifact } from "@/lib/paper";
import { dateToBjd } from "@/lib/ephemeris";
import { canonicalUrl } from "@/lib/seo";
import { WORKBENCH_COPY } from "@/lib/copy";
import type { Discovery, DiscoveryTier, PosteriorInterval } from "@/lib/types";
import {
  extractSb1Diagnostics,
  fmtAliasDbic,
  fmtMass,
  fmtMassFunction,
  fmtNum,
  fmtValErr,
  formatCheckDetail,
  formatClassification,
  formatMode,
  formatNicheLabel,
  formatNssBadge,
  formatSimbadBadge,
  getSimbadUrl,
} from "@/lib/format";
import {
  Badge,
  Breadcrumbs,
  ButtonLink,
  Callout,
  CopyButton,
  GlossaryTerm,
  MetricStrip,
  SectionHeader,
  formatStatusLabel,
  formatTierLabel,
  verificationTone,
  type MetricStripItem,
} from "@/components/ui";
import { OrbitFigureFrame } from "@/components/charts/OrbitFigureFrame";
import { CorrelationHeatmap } from "@/components/CorrelationHeatmap";
import { ObservingEphemeris } from "@/components/ObservingEphemeris";
import { StarCitationTools } from "@/components/StarCitationTools";
import { VerificationScorecard } from "@/components/VerificationScorecard";
import { EclipseMotionComparison } from "@/components/EclipseMotionComparison";
import { RVModeComparison } from "@/components/RVModeComparison";

export const dynamic = "force-dynamic";

const BH047_SOURCE_ID = "2061024551888440064";

const TIER_RANK: Record<DiscoveryTier, number> = {
  GOLD: 0,
  VERIFIED: 1,
  PROVISIONAL: 2,
};

function compareCatalogDefaultOrder(a: Discovery, b: Discovery): number {
  const rankDiff = TIER_RANK[a.tier] - TIER_RANK[b.tier];
  if (rankDiff !== 0) return rankDiff;
  const dbicDiff = b.dbic_vs_jerk - a.dbic_vs_jerk;
  if (dbicDiff !== 0) return dbicDiff;
  return a.source_id.localeCompare(b.source_id);
}

function buildStarOrientation(d: Discovery): string {
  const parts: string[] = [];
  if (d.designation) parts.push(d.designation);
  const cleanSimbad = d.simbad_id ? d.simbad_id.replace(/\s+/g, " ").trim() : "";
  if (cleanSimbad) {
    const typeTag = [d.simbad_otype?.trim(), d.simbad_sp_type?.trim()]
      .filter(Boolean)
      .join(", ");
    parts.push(typeTag ? `${cleanSimbad} (${typeTag})` : cleanSimbad);
  }
  const orbitPart = `${formatMode(d.mode)} orbit at P = ${fmtNum(d.period, 2)} d (e = ${fmtNum(d.eccentricity, 3)})`;
  parts.push(orbitPart);
  const ver = d.verification;
  if (ver) {
    const tested = ver.n_tested ?? ver.n_pass + ver.n_warn + ver.n_fail;
    parts.push(
      `Verification: ${formatStatusLabel(ver.overall_status)} (${ver.n_pass}/${tested} checks passed)`
    );
  } else {
    parts.push("Verification pending");
  }
  return `${parts.join(" · ")}.`;
}

export async function generateMetadata(context: {
  params: Promise<{ source_id: string }>;
}): Promise<Metadata> {
  const { source_id } = await context.params;
  const d = getLiveDiscoveryById(source_id);
  if (!d) {
    return {
      title: `Source ${source_id}`,
      description: WORKBENCH_COPY.star.emptyState,
    };
  }
  const label = d.designation
    ? `${d.designation} (Gaia DR4 ${d.source_id})`
    : `Gaia DR4 ${d.source_id}`;
  const description = buildStarOrientation(d);
  const pageUrl = canonicalUrl(`/star/${d.source_id}`);
  return {
    title: label,
    description,
    alternates: {
      canonical: pageUrl,
    },
    openGraph: {
      type: "article",
      title: label,
      description,
      url: pageUrl,
    },
    twitter: {
      card: "summary",
      title: label,
      description,
    },
  };
}

interface ResolvedInterval {
  median: number;
  plus: number;
  minus: number;
}

function getPosteriorInterval(
  d: Discovery,
  keys: string[]
): ResolvedInterval | null {
  const post = d.posterior;
  if (!post || typeof post !== "object") return null;
  const map = (post.quantiles ??
    post.intervals ??
    post.percentiles ??
    null) as Record<string, PosteriorInterval> | null;
  if (!map) return null;

  for (const key of keys) {
    const entry = map[key];
    if (!entry || typeof entry !== "object") continue;
    const med =
      typeof entry.p50 === "number"
        ? entry.p50
        : typeof entry.median === "number"
          ? entry.median
          : typeof entry.q50 === "number"
            ? entry.q50
            : null;
    if (med === null || !Number.isFinite(med)) continue;

    const plus =
      typeof entry.plus === "number"
        ? entry.plus
        : typeof entry.hi === "number"
          ? entry.hi
          : typeof entry.p84 === "number"
            ? entry.p84 - med
            : typeof entry.q84 === "number"
              ? entry.q84 - med
              : null;
    const minus =
      typeof entry.minus === "number"
        ? entry.minus
        : typeof entry.lo === "number"
          ? entry.lo
          : typeof entry.p16 === "number"
            ? med - entry.p16
            : typeof entry.q16 === "number"
              ? med - entry.q16
              : null;

    if (
      plus !== null &&
      minus !== null &&
      Number.isFinite(plus) &&
      Number.isFinite(minus)
    ) {
      return {
        median: med,
        plus: Math.abs(plus),
        minus: Math.abs(minus),
      };
    }
  }
  return null;
}

function AsymmetricValue({
  interval,
  fallback,
  digits = 2,
  unit = "",
}: {
  interval: ResolvedInterval | null;
  fallback: string;
  digits?: number;
  unit?: string;
}) {
  if (!interval) return <>{fallback}</>;
  return (
    <span className="inline-flex items-baseline gap-1 tnum">
      <span>{interval.median.toFixed(digits)}</span>
      <span className="inline-flex flex-col text-[10px] leading-[1.05] text-zinc-500">
        <span>+{interval.plus.toFixed(digits)}</span>
        <span>−{interval.minus.toFixed(digits)}</span>
      </span>
      {unit ? <span className="text-zinc-500">{unit}</span> : null}
    </span>
  );
}

function ParamRow({
  label,
  value,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-[var(--border-default)] py-2 text-xs last:border-b-0">
      <dt className="text-[var(--ink-muted)]">{label}</dt>
      <dd className="text-right font-medium text-[var(--ink-primary)] tnum">
        {value}
      </dd>
    </div>
  );
}

function formatLatexTerm(
  interval: ResolvedInterval | null,
  val: number | undefined,
  err: number | undefined,
  digits: number
): string {
  if (interval) {
    return `$${interval.median.toFixed(digits)}^{+${interval.plus.toFixed(digits)}}_{-${interval.minus.toFixed(digits)}}$`;
  }
  if (typeof val === "number" && typeof err === "number") {
    return `$${val.toFixed(digits)} \\pm ${err.toFixed(digits)}$`;
  }
  if (typeof val === "number") return `$${val.toFixed(digits)}$`;
  return `\\nodata`;
}

function buildStarLatexRow(d: Discovery): string {
  const pInt = getPosteriorInterval(d, ["period", "P"]);
  const eInt = getPosteriorInterval(d, ["eccentricity", "e"]);
  const a0Int = getPosteriorInterval(d, ["semi_major_axis", "a0"]);
  const iInt = getPosteriorInterval(d, ["inclination", "i"]);
  const m2Int = getPosteriorInterval(d, ["m2", "companion_mass"]);

  const cols = [
    `Gaia DR4 ${d.source_id}`,
    d.tier,
    formatLatexTerm(pInt, d.period, d.period_error, 2),
    formatLatexTerm(eInt, d.eccentricity, d.eccentricity_error, 3),
    formatLatexTerm(a0Int, d.semi_major_axis, d.semi_major_axis_error, 3),
    formatLatexTerm(iInt, d.inclination, d.inclination_error, 1),
    formatLatexTerm(m2Int, d.m2, d.m2_error, 3),
    `$${d.dbic_vs_jerk.toFixed(1)}$`,
  ];
  return `${cols.join(" & ")} \\\\`;
}

export default async function StarDetailPage(context: {
  params: Promise<{ source_id: string }>;
}) {
  const { source_id } = await context.params;
  const catalog = loadLiveCatalog();
  const orderedDiscoveries = [...catalog.discoveries].sort(
    compareCatalogDefaultOrder
  );
  const currentIdx = orderedDiscoveries.findIndex(
    (item) => item.source_id === source_id
  );
  const d =
    currentIdx >= 0 ? orderedDiscoveries[currentIdx] : getLiveDiscoveryById(source_id);

  if (!d) {
    notFound();
  }

  const prevCandidate =
    currentIdx > 0 ? orderedDiscoveries[currentIdx - 1] : null;
  const nextCandidate =
    currentIdx >= 0 && currentIdx < orderedDiscoveries.length - 1
      ? orderedDiscoveries[currentIdx + 1]
      : null;

  const draft = findDraftForSourceId(d.source_id);
  const pubDraft = getPublicationBySlug(`draft-${d.source_id}`);
  const simbad = formatSimbadBadge(d);
  const simbadLink = getSimbadUrl(d);
  const nss = formatNssBadge(d);
  const sb1 = extractSb1Diagnostics(d);
  const plotApiUrl = `/api/plots/${d.source_id}`;

  const pInt = getPosteriorInterval(d, ["period", "P"]);
  const eInt = getPosteriorInterval(d, ["eccentricity", "e"]);
  const a0Int = getPosteriorInterval(d, ["semi_major_axis", "a0"]);
  const iInt = getPosteriorInterval(d, ["inclination", "i"]);
  const wInt = getPosteriorInterval(d, ["arg_periastron", "omega"]);
  const WInt = getPosteriorInterval(d, ["pos_ascending_node", "Omega"]);
  const t0Int = getPosteriorInterval(d, ["t_periastron", "T0"]);
  const m2Int = getPosteriorInterval(d, ["m2", "companion_mass"]);

  const aliasLabel =
    d.mode === "rv_only" ? "Primary RV alias ΔBIC" : "Astrometric alias ΔBIC";

  const post = d.posterior ?? null;
  const corrNames =
    post?.param_names ?? post?.parameters ?? post?.names ?? [];
  const corrMatrix = post?.corr_matrix ?? post?.correlation_matrix ?? [];
  const postEss =
    typeof post?.ess === "number"
      ? post.ess
      : typeof post?.ess_min === "number"
        ? post.ess_min
        : null;
  const postMethod = post?.method ?? post?.sampler ?? null;

  const sp = d.stellar_params ?? null;
  const hostG = sp?.phot_g_mean_mag ?? d.metadata.phot_g_mean_mag;
  const hostBpRp = sp?.bp_rp ?? d.metadata.bp_rp;
  const hostTeff = sp?.teff_gspphot ?? d.metadata.teff_gspphot;
  const hostLogg = sp?.logg_gspphot ?? null;
  const hostMh = sp?.mh_gspphot ?? null;
  const hostM1 = sp?.mass_flame ?? sp?.mass_gspphot ?? d.m1 ?? d.metadata.m1;
  const hostAg = sp?.ag_gspphot ?? null;
  const hostDist = sp?.distance_gspphot ?? null;
  const hostRuwe = sp?.ruwe ?? d.metadata.ruwe;
  const hostRv = sp?.radial_velocity ?? null;
  const hostRvErr = sp?.radial_velocity_error ?? null;

  const latexRow = buildStarLatexRow(d);
  const bibtexText = readPaperArtifact("bibtex")?.content;
  const starOrientation = buildStarOrientation(d);
  const referenceBjd = dateToBjd(new Date());

  const verStatus = d.verification?.overall_status ?? null;
  const failedChecks = (d.verification?.checks ?? []).filter(
    (c) => c.status === "FAIL" || c.status === "ERROR"
  );
  const isVerFail = verStatus === "FAIL" || verStatus === "ERROR";
  const isLowEss = postEss !== null && postEss < 100;
  const isBh047 =
    d.source_id === BH047_SOURCE_ID || d.designation === "BH-047";

  const keyMetrics: MetricStripItem[] = [
    {
      label: "Orbital period",
      value: (
        <AsymmetricValue
          interval={pInt}
          fallback={fmtValErr(d.period, d.period_error, 2, "d")}
          digits={2}
          unit="d"
        />
      ),
      detail: `${fmtNum(d.n_cycles, 2)} cycles covered`,
    },
    {
      label: "Eccentricity",
      value: (
        <AsymmetricValue
          interval={eInt}
          fallback={fmtValErr(d.eccentricity, d.eccentricity_error, 3)}
          digits={3}
        />
      ),
      detail: `Inclination ${fmtValErr(d.inclination, d.inclination_error, 1, "°")}`,
    },
    {
      label: "Photocenter a₀",
      value: (
        <AsymmetricValue
          interval={a0Int}
          fallback={fmtValErr(
            d.semi_major_axis,
            d.semi_major_axis_error,
            3,
            "mas"
          )}
          digits={3}
          unit="mas"
        />
      ),
      detail: (
        <>
          <GlossaryTerm term="a0">a₀</GlossaryTerm> · RMS {fmtNum(d.rms_mas, 3)}{" "}
          mas
        </>
      ),
    },
    {
      label: "Companion mass M₂",
      value: (
        <AsymmetricValue
          interval={m2Int}
          fallback={
            d.m2 !== null && d.m2 !== undefined
              ? `${fmtMass(d.m2)}${d.m2_error ? ` ± ${fmtMass(d.m2_error)}` : ""} M☉`
              : "—"
          }
          digits={3}
          unit="M☉"
        />
      ),
      detail: (
        <>
          <GlossaryTerm term="f_m" /> = {fmtMassFunction(d.mass_function)} M☉
        </>
      ),
    },
    {
      label: "ΔBIC vs jerk null",
      value: fmtNum(d.dbic_vs_jerk, 1),
      detail: (
        <>
          <GlossaryTerm term="tuwe" /> {fmtNum(d.tuwe_single, 1)} →{" "}
          {fmtNum(d.tuwe_orbit, 2)}
        </>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Breadcrumbs
          items={[
            { label: "Catalog", href: "/catalog" },
            d.designation
              ? { label: d.designation }
              : { label: d.source_id, code: true },
          ]}
        />

        <div className="no-print flex flex-wrap items-center gap-2">
          {pubDraft ? (
            <ButtonLink
              href={`/publications/draft-${d.source_id}`}
              variant="primary"
              size="sm"
            >
              <FileText aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Read candidate draft</span>
            </ButtonLink>
          ) : draft ? (
            <ButtonLink href={draft.href} variant="primary" size="sm">
              <FileText aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Read research draft</span>
            </ButtonLink>
          ) : null}
          {pubDraft && draft ? (
            <ButtonLink href={draft.href} variant="secondary" size="sm">
              <span>Raw dossier</span>
            </ButtonLink>
          ) : null}
          <ButtonLink
            href={`/catalog/compare?ids=${encodeURIComponent(d.designation ?? d.source_id)}`}
            variant="secondary"
            size="sm"
          >
            Compare
          </ButtonLink>
          <ButtonLink
            href={`/verification#${d.source_id}`}
            variant="secondary"
            size="sm"
          >
            Verification
          </ButtonLink>
          <ButtonLink
            href={`/scholarly?source_id=${d.source_id}`}
            variant="secondary"
            size="sm"
          >
            Scholarly review
          </ButtonLink>
          <StarCitationTools
            sourceId={d.source_id}
            latexRow={latexRow}
            bibtexText={bibtexText}
          />
          <ButtonLink
            href={simbadLink.url}
            target="_blank"
            rel="noopener noreferrer"
            external
            variant="secondary"
            size="sm"
          >
            <span>{simbadLink.label}</span>
            <ExternalLink
              aria-hidden="true"
              className="h-3.5 w-3.5 text-[var(--ink-muted)]"
            />
          </ButtonLink>
        </div>
      </div>

      {/* Star Header */}
      <div className="space-y-2 border-b border-[var(--border-default)] pb-5">
        <SectionHeader
          as="h1"
          bordered={false}
          title={
            <>
              Gaia DR4{" "}
              <code className="font-code font-semibold">{d.source_id}</code>
            </>
          }
          description={starOrientation}
          actions={
            <CopyButton
              text={d.source_id}
              label="Copy source ID"
              copiedLabel="Copied source ID"
              ariaLabel={`Copy Gaia DR4 source ID ${d.source_id}`}
              size="sm"
              variant="secondary"
            />
          }
          meta={
            <>
              {d.designation ? (
                <Badge tone="accent">{d.designation}</Badge>
              ) : null}
              <Badge tone="neutral">
                Screening tier · {formatTierLabel(d.tier)}
              </Badge>
              {d.verification ? (
                <Badge tone={verificationTone(d.verification.overall_status)}>
                  Verification:{" "}
                  {formatStatusLabel(d.verification.overall_status)}
                </Badge>
              ) : (
                <Badge tone="neutral">Verification: Pending</Badge>
              )}
              <span>{formatClassification(d.classification)}</span>
              <span>{formatNicheLabel(d.niche)}</span>
              <span>Selected NSS tables · {nss.label}</span>
              {!d.simbad_id ? <span>SIMBAD: {simbad.detail ?? simbad.label}</span> : null}
              {postEss !== null ? (
                <span>
                  Posterior <GlossaryTerm term="ess" /> {Math.round(postEss)}
                </span>
              ) : null}
            </>
          }
        />

        {d.custom_name ? (
          <p className="text-sm text-[var(--ink-secondary)]">{d.custom_name}</p>
        ) : null}
      </div>

      {/* Key Orbital Summary Strip */}
      <MetricStrip items={keyMetrics} bordered="bottom" columns={5} />

      {/* Explicit Scientific Caveat Callouts (merged to keep Figure 1 above the fold) */}
      <div className="space-y-2.5">
        {isVerFail ? (
          <Callout
            tone="fail"
            title={
              isLowEss
                ? `Verification failed (ESS = ${fmtNum(postEss, 1)}) — excluded from strict submission catalog`
                : "Ten-pillar verification failed — excluded from strict submission catalog"
            }
            actions={
              <>
                <a
                  href="#evidence-checks"
                  className="text-xs font-medium text-[var(--tone-fail-ink)] underline underline-offset-3 hover:opacity-80"
                >
                  Jump to evidence checks
                </a>
                <ButtonLink
                  href={`/verification#${d.source_id}`}
                  size="sm"
                  variant="secondary"
                >
                  Inspect verification queue
                </ButtonLink>
              </>
            }
          >
            <p>
              Failed{" "}
              {failedChecks.length === 1
                ? "1 check"
                : `${failedChecks.length} checks`}
              {failedChecks.length > 0
                ? `: ${failedChecks
                    .map(
                      (check) =>
                        `${check.label} (${formatCheckDetail(check.detail)})`
                    )
                    .join("; ")}`
                : ""}
              .{" "}
              {isLowEss
                ? "Credible intervals are conditional on the local mode with fixed jitter and may understate parameter covariance."
                : "Treat orbital elements and companion mass estimates as unreliable until the flagged discrepancy is resolved."}
            </p>
          </Callout>
        ) : isLowEss ? (
          <Callout
            tone="warn"
            title={`Low posterior effective sample size (ESS = ${fmtNum(postEss, 1)})`}
          >
            Posterior <GlossaryTerm term="ess" /> is below 100 (draft
            qualification requires ESS ≥ 50). Credible intervals are conditional
            on the local orbital mode with fixed jitter; inspect the correlation
            heatmap and <GlossaryTerm term="loto" /> stability below before
            scheduling follow-up.
          </Callout>
        ) : null}

        {isBh047 ? (
          <Callout
            tone="warn"
            title="Host-star spectral classification mismatch (B1Iab supergiant)"
          >
            SIMBAD classifies{" "}
            <span className="font-medium">
              {d.simbad_id?.trim() || "HD 194153"}
            </span>{" "}
            as spectral type{" "}
            <span className="font-medium">
              {d.simbad_sp_type ?? "B1Iab"}
            </span>{" "}
            (luminous OB supergiant), whereas Gaia GSP-Phot reports{" "}
            <span className="tnum">
              [M/H] = {fmtNum(hostMh, 2)}, Teff = {fmtNum(hostTeff, 0)} K
            </span>{" "}
            due to severe extinction-metallicity degeneracy. This target is not
            a confirmed metal-poor halo star despite its{" "}
            {formatNicheLabel(d.niche).toLowerCase()} selection niche; primary
            mass M₁ and companion mass M₂ require spectroscopic re-evaluation.
          </Callout>
        ) : null}

        {!isVerFail && !isBh047 && !isLowEss && WORKBENCH_COPY.star.caveat ? (
          <Callout tone="neutral" title="Conditional uncertainty scope">
            {WORKBENCH_COPY.star.caveat}
          </Callout>
        ) : null}

        {pubDraft || draft ? (
          <Callout
            tone="info"
            title="Verification-qualified research draft available (unsubmitted)"
            actions={
              <>
                {pubDraft ? (
                  <ButtonLink
                    href={`/publications/draft-${d.source_id}`}
                    size="sm"
                    variant="secondary"
                  >
                    Open in publications
                  </ButtonLink>
                ) : null}
                {draft ? (
                  <ButtonLink href={draft.href} size="sm" variant="secondary">
                    Open in report library
                  </ButtonLink>
                ) : null}
              </>
            }
          >
            This candidate passed chronological held-out validation and has a
            local, unsubmitted research draft with a machine-checked claim
            ledger and SHA-256 manifest. Independent follow-up remains required
            before submission.
          </Callout>
        ) : null}
      </div>

      {/* Publication-Grade Orbit Figure Frame */}
      <section aria-label="Diagnostic orbit plot">
        <OrbitFigureFrame
          sourceId={d.source_id}
          plotUrl={plotApiUrl}
          designation={d.designation ?? null}
          mode={d.mode}
          period={d.period}
          eccentricity={d.eccentricity}
          semiMajorAxis={d.semi_major_axis}
          nTransits={d.n_transits}
          nRv={d.n_rv}
          rmsMas={d.rms_mas}
          tuweSingle={d.tuwe_single}
          tuweOrbit={d.tuwe_orbit}
          figureNumber={1}
          headingLevel="h2"
        />
      </section>

      {/* Detailed Parameters (Two Clean Columns) */}
      <section className="grid grid-cols-1 gap-8 border-t border-zinc-200 pt-6 lg:grid-cols-2">
        <div>
          <h2 className="mb-2 text-sm font-semibold text-zinc-950">
            Orbital solution and vetting
          </h2>
          <dl>
            <ParamRow
              label="Inclination (i)"
              value={
                <AsymmetricValue
                  interval={iInt}
                  fallback={fmtValErr(
                    d.inclination,
                    d.inclination_error,
                    1,
                    "°"
                  )}
                  digits={1}
                  unit="°"
                />
              }
            />
            <ParamRow
              label="Argument of periastron (ω)"
              value={
                <AsymmetricValue
                  interval={wInt}
                  fallback={fmtValErr(
                    d.arg_periastron,
                    d.arg_periastron_error,
                    1,
                    "°"
                  )}
                  digits={1}
                  unit="°"
                />
              }
            />
            <ParamRow
              label="Ascending node (Ω)"
              value={
                <AsymmetricValue
                  interval={WInt}
                  fallback={fmtValErr(
                    d.pos_ascending_node,
                    d.pos_ascending_node_error,
                    1,
                    "°"
                  )}
                  digits={1}
                  unit="°"
                />
              }
            />
            <ParamRow
              label="Periastron epoch (T_p, BJD − J2017.5)"
              value={
                <AsymmetricValue
                  interval={t0Int}
                  fallback={fmtValErr(
                    d.t_periastron,
                    d.t_periastron_error,
                    2,
                    "d"
                  )}
                  digits={2}
                  unit="d"
                />
              }
            />
            <ParamRow
              label={
                <>
                  Astrometric mass function <GlossaryTerm term="f_m" />
                </>
              }
              value={`${fmtMassFunction(d.mass_function)} M☉`}
            />
            <ParamRow
              label="RV semi-amplitude K₁ / systemic γ"
              value={
                typeof d.semi_amplitude_kms === "number"
                  ? `${fmtNum(d.semi_amplitude_kms, 2)} / ${fmtNum(d.gamma_kms, 2)} km/s`
                  : "—"
              }
            />
            <ParamRow
              label="Transits / CCDs / RVs"
              value={`${d.n_transits} transits · ${d.n_ccd_kept}/${d.n_ccd_total} CCDs · ${d.n_rv ?? 0} RVs`}
            />
            <ParamRow
              label="Residual RMS / transit jitter"
              value={`${fmtNum(d.rms_mas, 3)} mas / ${fmtNum(d.jitter, 3)} mas`}
            />
            <ParamRow
              label={
                <>
                  <GlossaryTerm term="dbic_j">ΔBIC</GlossaryTerm> (single /
                  accel / jerk)
                </>
              }
              value={`${fmtNum(d.dbic_vs_single, 1)} / ${fmtNum(d.dbic_vs_accel, 1)} / ${fmtNum(d.dbic_vs_jerk, 1)}`}
            />
            <ParamRow label={aliasLabel} value={fmtAliasDbic(d.alias_dbic)} />
            <ParamRow
              label={
                <>
                  <GlossaryTerm term="loto" /> max shift / phase coverage
                </>
              }
              value={`${fmtNum(d.loto_max_sigma, 2)}σ · ${fmtNum(d.n_cycles, 2)} cycles · max gap ${fmtNum(d.max_phase_gap, 2)}`}
            />
          </dl>
        </div>

        <div>
          <h2 className="mb-2 text-sm font-semibold text-zinc-950">
            Host star and astrometric baseline
          </h2>
          <dl>
            <ParamRow
              label="Coordinates (RA, Dec)"
              value={`${fmtNum(d.metadata.ra, 5)}°, ${fmtNum(d.metadata.dec, 5)}°`}
            />
            <ParamRow
              label="Fitted parallax / distance"
              value={`${fmtValErr(d.parallax, d.parallax_error, 3, "mas")}${hostDist ? ` (${fmtNum(hostDist, 0)} pc)` : ""}`}
            />
            <ParamRow
              label="Proper motion (μα*, μδ)"
              value={`${fmtNum(d.pmra, 3)}, ${fmtNum(d.pmdec, 3)} mas/yr`}
            />
            <ParamRow
              label="Gaia G / BP − RP / A_G"
              value={`${fmtNum(hostG, 2)} mag · ${fmtNum(hostBpRp, 2)}${hostAg !== null ? ` · A_G ${fmtNum(hostAg, 2)}` : ""}`}
            />
            <ParamRow
              label={
                <>
                  Gaia <GlossaryTerm term="ruwe" />
                </>
              }
              value={fmtNum(hostRuwe, 2)}
            />
            <ParamRow
              label="Primary mass M₁"
              value={hostM1 !== null ? `${fmtNum(hostM1, 2)} M☉` : "—"}
            />
            <ParamRow
              label="Teff / log g / [M/H] (GSP-Phot)"
              value={`${hostTeff !== null ? `${fmtNum(hostTeff, 0)} K` : "—"} · ${fmtNum(hostLogg, 2)} · ${fmtNum(hostMh, 2)}`}
            />
            {d.simbad_sp_type ? (
              <ParamRow
                label="SIMBAD spectral type"
                value={d.simbad_sp_type}
              />
            ) : null}
            <ParamRow
              label="Gaia catalog RV"
              value={
                hostRv !== null
                  ? fmtValErr(hostRv, hostRvErr, 2, "km/s")
                  : "—"
              }
            />
            {sb1.hasSb1 ? (
              <ParamRow
                label={
                  <>
                    SB1 period / dilution ratio (
                    <GlossaryTerm term="sb1_dilution">a₀/a₁</GlossaryTerm>)
                  </>
                }
                value={`${fmtNum(sb1.sb1Period, 2)} d · ${fmtNum(sb1.dilutionRatio, 3)}`}
              />
            ) : null}
            <ParamRow
              label="Fitted timestamp"
              value={
                d.fitted_at
                  ? d.fitted_at.slice(0, 19).replace("T", " ") + " UTC"
                  : "—"
              }
            />
          </dl>
        </div>
      </section>

      {/* Observing Ephemeris */}
      <ObservingEphemeris discovery={d} referenceBjd={referenceBjd} />

      {/* Ten-Pillar Verification Scorecard */}
      {d.verification ? (
        <VerificationScorecard verification={d.verification} />
      ) : null}

      {/* Eclipse Motion */}
      {d.eclipse_motion ? (
        <EclipseMotionComparison result={d.eclipse_motion} />
      ) : null}

      {/* Competing RV Modes */}
      {d.rv_modes ? (
        <section
          id="rv-alternatives"
          className="space-y-3 border-t border-zinc-200 pt-6"
        >
          <SectionHeader
            as="h2"
            title="Competing radial-velocity orbits"
            description="Multi-mode RV fits on identical Gaia DR4 epoch velocities, ranked by full-likelihood BIC."
            actions={
              <Link
                href={`/velocities#${d.source_id}`}
                className="text-xs font-medium text-blue-700 hover:underline"
              >
                View in RV comparison table
              </Link>
            }
          />
          <RVModeComparison result={d.rv_modes} />
        </section>
      ) : null}

      {/* Parameter Correlation Matrix */}
      {corrNames.length > 0 && corrMatrix.length > 0 ? (
        <section
          aria-label="Parameter correlation matrix"
          className="border-t border-[var(--border-default)] pt-6"
        >
          <CorrelationHeatmap
            paramNames={corrNames}
            matrix={corrMatrix}
            ess={postEss}
            method={postMethod}
            sourceId={d.source_id}
            figureNumber={2}
          />
        </section>
      ) : null}

      {/* Previous / Next Candidate Navigation (Default Tier + ΔBIC_j Catalog Order) */}
      <nav
        aria-label="Adjacent candidates"
        className="no-print grid grid-cols-1 gap-4 border-t border-[var(--border-default)] pt-6 sm:grid-cols-3 sm:items-center"
      >
        <div>
          {prevCandidate ? (
            <Link
              href={`/star/${prevCandidate.source_id}`}
              className="group block space-y-1 text-left"
            >
              <span className="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)]">
                <ArrowLeft
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="h-3.5 w-3.5"
                />
                <span>Previous candidate</span>
              </span>
              <span className="block text-sm font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 group-hover:text-[var(--accent-hover)]">
                {prevCandidate.designation
                  ? `${prevCandidate.designation} · `
                  : ""}
                <code className="font-code text-xs">
                  {prevCandidate.source_id}
                </code>
              </span>
            </Link>
          ) : (
            <Link
              href="/catalog"
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)]"
            >
              <ArrowLeft
                strokeWidth={1.6}
                aria-hidden="true"
                className="h-3.5 w-3.5"
              />
              <span>Back to candidate catalog</span>
            </Link>
          )}
        </div>

        <div className="text-left text-xs text-[var(--ink-muted)] tnum sm:text-center">
          {currentIdx >= 0 ? (
            <>
              Candidate {currentIdx + 1} of {orderedDiscoveries.length}
            </>
          ) : null}
          <div>
            <Link
              href={`/verification#${d.source_id}`}
              className="editorial-link text-[var(--ink-secondary)]"
            >
              Verification decision
            </Link>
          </div>
        </div>

        <div className="sm:text-right">
          {nextCandidate ? (
            <Link
              href={`/star/${nextCandidate.source_id}`}
              className="group inline-block space-y-1 sm:text-right"
            >
              <span className="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)] sm:justify-end">
                <span>Next candidate</span>
                <ArrowRight
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="h-3.5 w-3.5"
                />
              </span>
              <span className="block text-sm font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 group-hover:text-[var(--accent-hover)]">
                {nextCandidate.designation
                  ? `${nextCandidate.designation} · `
                  : ""}
                <code className="font-code text-xs">
                  {nextCandidate.source_id}
                </code>
              </span>
            </Link>
          ) : (
            <Link
              href="/catalog"
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)]"
            >
              <span>All catalog candidates</span>
              <ArrowRight
                strokeWidth={1.6}
                aria-hidden="true"
                className="h-3.5 w-3.5"
              />
            </Link>
          )}
        </div>
      </nav>
    </div>
  );
}
