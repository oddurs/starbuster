import type { Metadata } from "next";
import { loadLiveCatalog } from "@/lib/results";
import { readScholarly } from "@/lib/scholarly";
import {
  GAIA_DR4_EPOCH_BJD,
  computeObservingEphemeris,
  dateToBjd,
  formatBjdUtc,
  formatBjdUtcDate,
} from "@/lib/ephemeris";
import { formatNssBadge } from "@/lib/format";
import { canonicalUrl } from "@/lib/seo";
import {
  parsePlannerFilters,
  searchParamsRecordToUrlParams,
  type SearchParamsRecord,
} from "@/lib/url-state";
import {
  Callout,
  MetricStrip,
  SectionHeader,
  type MetricStripItem,
} from "@/components/ui";
import {
  FollowupPlanner,
  type PlannerTargetRow,
} from "@/components/FollowupPlanner";

export const dynamic = "force-dynamic";

const PAGE_TITLE = "Follow-up target planner";
const PAGE_DESCRIPTION =
  "Spectroscopic quadrature ephemerides, sky accessibility, peak-to-peak radial-velocity swings, and telescope-ready observing-list CSV export for vetted Gaia DR4 orbit candidates.";

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: canonicalUrl("/planner"),
  },
  openGraph: {
    title: `${PAGE_TITLE} — Starbuster`,
    description: PAGE_DESCRIPTION,
    url: canonicalUrl("/planner"),
  },
};

const PRIOR_SHORT_LABELS: Record<string, string> = {
  KNOWN_ORBIT: "Known orbit",
  PRIOR_SIGNAL: "Prior signal",
  PRIOR_OBSERVATION: "Prior observation",
  NO_MATCH_IN_SCOPE: "No prior match",
  UNASSESSED: "Unassessed",
};

export default async function PlannerPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsRecord>;
}) {
  const urlParams = searchParamsRecordToUrlParams(await searchParams);
  const initialFilters = parsePlannerFilters(urlParams);

  const catalog = loadLiveCatalog();
  const scholarlyState = readScholarly();
  const priorBySourceId = new Map<string, string>();
  if (scholarlyState.status === "current") {
    for (const row of scholarlyState.report.rows) {
      priorBySourceId.set(row.source_id, row.prior_status);
    }
  }

  const referenceBjd = dateToBjd(new Date());
  const referenceUtc = formatBjdUtc(referenceBjd);
  const referenceDateIso = formatBjdUtcDate(referenceBjd);

  const targets: PlannerTargetRow[] = catalog.discoveries.map((d) => {
    const ephem = computeObservingEphemeris(d, referenceBjd);
    const nss = formatNssBadge(d);
    const ver = d.verification ?? null;
    const tested = ver
      ? (ver.n_tested ?? ver.n_pass + ver.n_warn + ver.n_fail)
      : null;
    const isPass10 =
      ver !== null &&
      ver.overall_status === "PASS" &&
      ver.n_pass === 10 &&
      tested === 10;
    const isDarkCompact =
      d.classification === "dark_compact_candidate" ||
      d.verification?.dark_exclusion?.is_dark_compact === true;
    const priorStatus = priorBySourceId.get(d.source_id) ?? "UNASSESSED";
    const priorLabel =
      PRIOR_SHORT_LABELS[priorStatus] ??
      (nss.isUnmodeled ? "Unmodeled" : nss.label);
    const cleanSimbad = d.simbad_id
      ? d.simbad_id.replace(/\s+/g, " ").trim()
      : null;
    const nextQuad = ephem.nextQuadrature;
    const nextPeri = ephem.nextPeriastron;

    return {
      sourceId: d.source_id,
      designation: d.designation ?? null,
      customName: d.custom_name ?? null,
      simbadId: cleanSimbad,
      mode: d.mode,
      classification: d.classification,
      niche: d.niche,
      isDarkCompact,
      isUnmodeledNss: nss.isUnmodeled,
      isPass10,
      raDeg: ephem.raDeg,
      decDeg: ephem.decDeg,
      raSexagesimal: ephem.raSexagesimal,
      decSexagesimal: ephem.decSexagesimal,
      hemisphere: ephem.observatory?.hemisphere ?? null,
      northAccessible: ephem.observatory?.northAccessible ?? false,
      southAccessible: ephem.observatory?.southAccessible ?? false,
      gMag: ephem.gMag,
      periodDays: d.period,
      periodErrorDays:
        typeof d.period_error === "number" && Number.isFinite(d.period_error)
          ? d.period_error
          : null,
      eccentricity: d.eccentricity,
      k1Kms: ephem.rvAmplitude.k1Kms,
      peakToPeakKms: ephem.rvAmplitude.peakToPeakKms,
      isPredictedFromPhotocenter: ephem.rvAmplitude.isPredictedFromPhotocenter,
      hasOmegaDegeneracy: ephem.hasOmegaDegeneracy,
      nextQuadratureLabel: nextQuad?.label ?? "—",
      nextQuadratureShortLabel: nextQuad?.shortLabel ?? "—",
      nextQuadratureUtc: nextQuad?.utc ?? "—",
      nextQuadratureBjd: nextQuad?.bjd ?? null,
      nextQuadratureDaysAhead: nextQuad?.daysFromReference ?? null,
      nextQuadratureSigmaDays: nextQuad?.sigmaDays ?? null,
      nextQuadratureSigmaLabel: nextQuad?.sigmaLabel ?? "—",
      nextQuadratureCycleCount: nextQuad?.cycleCount ?? null,
      nextPeriastronUtc: nextPeri?.utc ?? "—",
      nextPeriastronBjd: nextPeri?.bjd ?? null,
      nssLabel: nss.label,
      priorStatus,
      priorLabel,
      verificationVerdict: ver?.overall_status ?? "PENDING",
      verificationPassed: ver ? ver.n_pass : null,
      verificationTested: tested,
    };
  });

  const jointCount = targets.filter((t) => t.mode === "joint").length;
  const astroCount = targets.filter((t) => t.mode === "astro").length;
  const tripleCount = targets.filter((t) => t.mode === "triple").length;
  const darkCompactCount = targets.filter((t) => t.isDarkCompact).length;
  const unmodeledCount = targets.filter((t) => t.isUnmodeledNss).length;
  const bright12Count = targets.filter(
    (t) => t.gMag !== null && t.gMag <= 12
  ).length;

  const summaryMetrics: MetricStripItem[] = [
    {
      label: "Vetted candidates",
      value: targets.length,
      detail: `${jointCount} joint · ${astroCount} astro · ${tripleCount} triple`,
    },
    {
      label: "Dark compact leads",
      value: darkCompactCount,
      detail: "Photometric dilution dark-exclusion",
    },
    {
      label: "Unmodeled in Gaia tables",
      value: unmodeledCount,
      detail: "No orbit in checked NSS tables",
    },
    {
      label: "Bright G ≤ 12 targets",
      value: bright12Count,
      detail: "Accessible to 1–4 m spectrographs",
    },
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        as="h1"
        title="Follow-up target planner"
        description={`Exact quadrature windows propagated from Gaia DR4 J2017.5 (BJD ${GAIA_DR4_EPOCH_BJD.toFixed(3)}), sky accessibility, and peak-to-peak radial-velocity swings for spectroscopic follow-up.`}
      />

      <MetricStrip items={summaryMetrics} columns={4} bordered="bottom" />

      <Callout tone="neutral" title="Provisional follow-up planning scope">
        Quadrature windows guide radial-velocity follow-up scheduling and do not
        constitute confirmation of any candidate orbit or companion identity.
        Astrometry-only and triple fits carry an unresolved ω ↔ ω+180° velocity
        sign degeneracy and report photocenter 2·K₁ lower bounds.
      </Callout>

      <FollowupPlanner
        targets={targets}
        referenceUtc={referenceUtc}
        referenceDateIso={referenceDateIso}
        initialFilters={initialFilters}
      />
    </div>
  );
}
