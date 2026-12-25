import { loadLiveCatalog } from "./results";
import { listResearchPosts } from "./research";
import { loadPublicationsCatalog } from "./publications";
import { formatClassification, formatMode } from "./format";

export type SearchItemGroup = "routes" | "stars" | "research" | "publications";

export interface SearchIndexItem {
  id: string;
  group: SearchItemGroup;
  title: string;
  subtitle: string;
  href: string;
  keywords: string;
  meta?: string;
  codeMeta?: string;
  surface?: "public" | "workbench";
}

const STATIC_ROUTES: readonly SearchIndexItem[] = [
  {
    id: "route-home",
    group: "routes",
    title: "Overview",
    subtitle: "Public home, Gaia DR4 orbit discovery and verification",
    href: "/",
    keywords: "home landing overview gaia dr4 starbuster",
    meta: "Public",
    surface: "public",
  },
  {
    id: "route-research",
    group: "routes",
    title: "Research releases",
    subtitle: "Chronological search runs, null yields, and validation audits",
    href: "/research",
    keywords: "research blog releases reports findings null yields",
    meta: "Public",
    surface: "public",
  },
  {
    id: "route-publications",
    group: "routes",
    title: "Publications hub",
    subtitle: "Catalog preprint, qualified candidate drafts, and technical reports",
    href: "/publications",
    keywords: "publications preprint rnaas drafts bibtex zenodo ecsv votable",
    meta: "Public",
    surface: "public",
  },
  {
    id: "route-catalog",
    group: "routes",
    title: "Candidate catalog",
    subtitle: "Vetted Gaia DR4 orbits, tiers, population diagrams, and exports",
    href: "/catalog",
    keywords: "catalog workbench discoveries stars orbits table filter",
    meta: "Workbench",
    surface: "workbench",
  },
  {
    id: "route-catalog-compare",
    group: "routes",
    title: "Compare candidates",
    subtitle: "Side-by-side orbital, verification, RV-mode, and scholarly comparison",
    href: "/catalog/compare",
    keywords: "compare diff side by side candidates orbits stars workbench",
    meta: "Workbench",
    surface: "workbench",
  },
  {
    id: "route-planner",
    group: "routes",
    title: "Follow-up planner",
    subtitle: "Spectroscopic quadrature ephemerides, sky access, and observing-list CSV",
    href: "/planner",
    keywords: "planner followup follow-up ephemeris quadrature observing target list csv rv telescope",
    meta: "Workbench",
    surface: "workbench",
  },
  {
    id: "route-velocities",
    group: "routes",
    title: "RV alternatives",
    subtitle: "Multi-mode radial-velocity period rankings and orbital aliases",
    href: "/velocities",
    keywords: "velocities rv radial velocity modes aliases periods",
    meta: "Workbench",
    surface: "workbench",
  },
  {
    id: "route-verification",
    group: "routes",
    title: "Verification matrix",
    subtitle: "Ten-pillar checks, chronological holdouts, and READY/BLOCKED queue",
    href: "/verification",
    keywords: "verification qualification ready blocked pillars holdout audit",
    meta: "Workbench",
    surface: "workbench",
  },
  {
    id: "route-scholarly",
    group: "routes",
    title: "Scholarly review",
    subtitle: "Novelty checks, prior-catalog searches, and release readiness",
    href: "/scholarly",
    keywords: "scholarly review novelty prior catalog release readiness evidence",
    meta: "Workbench",
    surface: "workbench",
  },
  {
    id: "route-papers",
    group: "routes",
    title: "Raw report library",
    subtitle: "Tracked repository Markdown reports and per-source drafts",
    href: "/papers",
    keywords: "papers documents markdown raw library archive",
    meta: "Workbench",
    surface: "workbench",
  },
  {
    id: "route-submission",
    group: "routes",
    title: "Draft bundle",
    subtitle: "Strict complete-coverage subset, ECSV, VOTable, and SHA-256 checksums",
    href: "/submission",
    keywords: "submission bundle checksums sha256 excluded systems rnaas",
    meta: "Workbench",
    surface: "workbench",
  },
  {
    id: "route-paper",
    group: "routes",
    title: "Manuscript",
    subtitle: "Formatted catalog manuscript preview and citation records",
    href: "/paper",
    keywords: "paper manuscript latex aastex preview",
    meta: "Workbench",
    surface: "workbench",
  },
  {
    id: "route-architecture",
    group: "routes",
    title: "Engine architecture",
    subtitle: "Pipeline stages, variable-projection solvers, and verification map",
    href: "/architecture",
    keywords: "architecture pipeline stages solvers tap voparquet",
    meta: "Workbench",
    surface: "workbench",
  },
  {
    id: "route-methods",
    group: "routes",
    title: "Calibration & methods",
    subtitle: "Benchmark pull residuals, null false-alert bounds, and recovery",
    href: "/methods",
    keywords: "methods calibration benchmarks completeness far adversarial systematics",
    meta: "Workbench",
    surface: "workbench",
  },
  {
    id: "route-design",
    group: "routes",
    title: "Design system",
    subtitle: "Surface tokens, typography scale, Okabe-Ito palette, and UI kit",
    href: "/design",
    keywords: "design system tokens typography colors okabe-ito components specimen",
    meta: "Workbench",
    surface: "workbench",
  },
];

function formatTierShort(tier: string): string {
  switch (tier) {
    case "GOLD":
      return "Gold";
    case "VERIFIED":
      return "Verified";
    case "PROVISIONAL":
      return "Provisional";
    case "REJECTED":
      return "Rejected";
    default:
      return tier;
  }
}

export function buildGlobalSearchIndex(): SearchIndexItem[] {
  const items: SearchIndexItem[] = [...STATIC_ROUTES];

  try {
    const catalog = loadLiveCatalog();
    for (const d of catalog.discoveries) {
      const cleanSimbad = d.simbad_id
        ? d.simbad_id.replace(/\s+/g, " ").trim()
        : "";
      const primaryLabel = d.designation || cleanSimbad || d.source_id;
      const title =
        d.designation && cleanSimbad && cleanSimbad !== d.designation
          ? `${d.designation} · ${cleanSimbad}`
          : primaryLabel;
      const periodLabel = Number.isFinite(d.period)
        ? `${d.period >= 100 ? d.period.toFixed(1) : d.period.toFixed(2)} d`
        : null;
      const verStatus = d.verification?.overall_status ?? null;
      const subtitleParts = [
        formatTierShort(d.tier),
        formatMode(d.mode),
        formatClassification(d.classification),
        verStatus ? `Verdict ${verStatus.toLowerCase()}` : null,
      ].filter(Boolean);

      items.push({
        id: `star-${d.source_id}`,
        group: "stars",
        title,
        subtitle: subtitleParts.join(" · "),
        href: `/star/${d.source_id}`,
        meta: periodLabel ? `P = ${periodLabel}` : undefined,
        codeMeta: d.source_id,
        surface: "workbench",
        keywords: [
          d.designation ?? "",
          d.custom_name ?? "",
          d.source_id,
          cleanSimbad,
          d.simbad_sp_type ?? "",
          d.tier,
          d.mode,
          d.niche,
          d.classification,
          verStatus ?? "",
          periodLabel ?? "",
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
      });
    }
  } catch {
    // Allow graceful fallback when discoveries.json is unavailable.
  }

  try {
    const posts = listResearchPosts();
    for (const post of posts) {
      const sourceTokens = post.relatedSources
        .flatMap((src) => [src.sourceId, src.designation ?? "", src.simbadId ?? ""])
        .filter(Boolean);

      items.push({
        id: `research-${post.slug}`,
        group: "research",
        title: post.title,
        subtitle: `${post.kind} · ${post.readMinutes} min read`,
        href: post.href,
        meta: post.date,
        surface: "public",
        keywords: [
          post.title,
          post.slug,
          post.kind,
          post.date,
          ...post.tags,
          ...sourceTokens,
        ]
          .join(" ")
          .toLowerCase(),
      });
    }
  } catch {
    // Allow graceful fallback when research reports are absent.
  }

  try {
    const publications = loadPublicationsCatalog();
    for (const companion of publications.companionReports) {
      items.push({
        id: `pub-${companion.slug}`,
        group: "publications",
        title: companion.title,
        subtitle: `Checked companion report · ${companion.pageCount} pp · ${companion.claimLedgerSummary.claimCount} claims · ${companion.statusLabel}`,
        href: companion.href,
        meta: companion.date,
        codeMeta: companion.opentexProjectId,
        surface: "public",
        keywords: [
          companion.title,
          companion.subtitle ?? "",
          companion.shortTitle,
          companion.slug,
          companion.id,
          companion.opentexProjectId,
          "companion",
          "report",
          "pdf",
          "opentex",
          "unsubmitted",
          "claims",
          ...companion.figureIds,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
      });
    }

    for (const fig of publications.companionFigures) {
      const primarySlug = fig.usedInReportSlugs[0];
      items.push({
        id: `pub-figure-${fig.id}`,
        group: "publications",
        title: `Figure: ${fig.title}`,
        subtitle: `Reproducible vector figure · ${fig.cohort}`,
        href: primarySlug
          ? `/publications/${primarySlug}#figure-${fig.id}`
          : "/publications#companion-figures",
        meta: "SVG · PDF · PNG",
        codeMeta: fig.id,
        surface: "public",
        keywords: [
          fig.id,
          fig.title,
          fig.cohort,
          fig.caption,
          "figure",
          "svg",
          "pdf",
          "png",
          "vector",
          "companion",
          ...fig.usedInReportSlugs,
        ]
          .join(" ")
          .toLowerCase(),
      });
    }

    if (publications.catalogPreprint) {
      const pre = publications.catalogPreprint;
      items.push({
        id: `pub-${pre.slug}`,
        group: "publications",
        title: pre.manuscriptTitle,
        subtitle: `Catalog preprint · v${pre.version} · ${pre.statusLabel}`,
        href: pre.href,
        meta: pre.date,
        surface: "public",
        keywords: [
          pre.manuscriptTitle,
          pre.title,
          pre.slug,
          "preprint",
          "rnaas",
          "aastex",
          ...pre.keywords,
        ]
          .join(" ")
          .toLowerCase(),
      });
    }

    for (const draft of publications.candidateDrafts) {
      items.push({
        id: `pub-${draft.slug}`,
        group: "publications",
        title: draft.title,
        subtitle: `Candidate draft · ${draft.statusLabel}`,
        href: draft.href,
        meta: draft.date,
        codeMeta: draft.sourceId,
        surface: "public",
        keywords: [
          draft.title,
          draft.slug,
          draft.sourceId,
          draft.catalogEntry?.designation ?? "",
          draft.catalogEntry?.simbadId ?? "",
          "draft",
          "claim ledger",
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
      });
    }

    for (const report of publications.technicalReports) {
      items.push({
        id: `pub-${report.slug}`,
        group: "publications",
        title: report.title,
        subtitle: `${report.documentType} · ${report.statusLabel}`,
        href: report.href,
        meta: report.date,
        surface: "public",
        keywords: [
          report.title,
          report.slug,
          report.documentType,
          report.statusLabel,
          report.date,
        ]
          .join(" ")
          .toLowerCase(),
      });
    }
  } catch {
    // Allow graceful fallback when publication artifacts are absent.
  }

  return items;
}
