import type { Metadata } from "next";
import { loadLiveCatalog } from "@/lib/results";
import { listResearchPosts } from "@/lib/research";
import { buildGlobalSearchIndex } from "@/lib/search-index";
import { fmtMass, fmtMassFunction, fmtNum, fmtValErr } from "@/lib/format";
import { Breadcrumbs, SectionHeader } from "@/components/ui";
import {
  DesignSpecimen,
  type SpecimenFeaturedStar,
  type SpecimenLiveCounts,
  type SpecimenStarRow,
} from "@/components/DesignSpecimen";

export const metadata: Metadata = {
  title: "Design system",
  description:
    "Semantic surface and ink tokens, typography scale, Okabe-Ito data-visualization palette, and interactive component primitives shared across Starbuster.",
};

function loadSpecimenData(): {
  sampleStars: SpecimenStarRow[];
  featuredStar: SpecimenFeaturedStar | null;
  counts: SpecimenLiveCounts;
} {
  let sampleStars: SpecimenStarRow[] = [];
  let featuredStar: SpecimenFeaturedStar | null = null;
  const counts: SpecimenLiveCounts = {
    modeAll: null,
    modeJoint: null,
    modeAstro: null,
    modeTriple: null,
    postsAll: null,
    postsDiscovery: null,
    postsMethods: null,
    postsAudit: null,
    postsStrategy: null,
  };

  try {
    const catalog = loadLiveCatalog();
    const discoveries = catalog.discoveries;
    const joint = discoveries.filter((d) => d.mode === "joint").length;
    const triple = discoveries.filter((d) => d.mode === "triple").length;
    const astro = discoveries.length - joint - triple;

    counts.modeAll = discoveries.length;
    counts.modeJoint = joint;
    counts.modeAstro = astro;
    counts.modeTriple = triple;

    sampleStars = discoveries.slice(0, 4).map((d) => ({
      sourceId: d.source_id,
      designation: d.designation ?? d.source_id,
      simbadId: d.simbad_id ? d.simbad_id.replace(/\s+/g, " ").trim() : null,
      tier: d.tier,
      mode: d.mode,
      periodDays: fmtNum(d.period, 2),
      eccentricity: fmtNum(d.eccentricity, 3),
      massLabel: d.m2 !== null && d.m2 !== undefined ? fmtMass(d.m2) : "—",
      verificationStatus: d.verification?.overall_status ?? null,
    }));

    const lead =
      discoveries.find((d) => d.m2 !== null && d.m2 !== undefined && d.verification) ??
      discoveries[0];

    if (lead) {
      const ver = lead.verification;
      featuredStar = {
        sourceId: lead.source_id,
        designation: lead.designation ?? lead.source_id,
        periodValue: fmtValErr(lead.period, lead.period_error, 2),
        cyclesDetail: `${fmtNum(lead.n_cycles, 2)} cycles covered`,
        massValue:
          lead.m2 !== null && lead.m2 !== undefined
            ? `${fmtMass(lead.m2)}${lead.m2_error ? ` ± ${fmtMass(lead.m2_error)}` : ""}`
            : "—",
        massFunctionDetail: `f(M) = ${fmtMassFunction(lead.mass_function)} M☉`,
        verdictValue: ver
          ? `${ver.n_pass} / ${ver.checks.length}`
          : "Unavailable",
        verdictDetail: ver
          ? `${ver.n_warn} warn · ${ver.n_fail} fail · ${ver.n_unavailable ?? 0} unavailable`
          : "Verification record absent",
        verdictStatus: ver?.overall_status ?? null,
        eccentricity: fmtNum(lead.eccentricity, 3),
        tuweOrbit: fmtNum(lead.tuwe_orbit, 2),
        rmsMas: fmtNum(lead.rms_mas, 4),
        singleRmsMas: fmtNum(lead.single_star_rms_mas, 4),
        fittedDate: lead.fitted_at ? lead.fitted_at.slice(0, 10) : "—",
      };
    }
  } catch {
    // Allow graceful rendering when results/discoveries.json is absent.
  }

  try {
    const posts = listResearchPosts();
    counts.postsAll = posts.length;
    counts.postsDiscovery = posts.filter(
      (p) => p.kind === "Discovery release"
    ).length;
    counts.postsMethods = posts.filter(
      (p) => p.kind === "Methods & validation"
    ).length;
    counts.postsAudit = posts.filter(
      (p) => p.kind === "Negative result & audit"
    ).length;
    counts.postsStrategy = posts.filter(
      (p) => p.kind === "Research strategy"
    ).length;
  } catch {
    // Allow graceful rendering when research reports are absent.
  }

  return { sampleStars, featuredStar, counts };
}

export default function DesignSystemPage() {
  const { sampleStars, featuredStar, counts } = loadSpecimenData();
  const totalIndexedItems = buildGlobalSearchIndex().length;

  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Workbench", href: "/catalog" },
          { label: "Design system" },
        ]}
      />

      <SectionHeader
        as="h1"
        title="Design system"
        description="Semantic tokens, typography rules, colorblind-safe Okabe-Ito chart encodings, and reusable interface primitives shared across Starbuster's public editorial pages and observatory workbench."
      />

      <DesignSpecimen
        sampleStars={sampleStars}
        featuredStar={featuredStar}
        counts={counts}
        totalIndexedItems={totalIndexedItems}
      />
    </div>
  );
}
