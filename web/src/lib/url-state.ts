import type { DocumentCategory } from "./documents";
import type { ResearchPostKind } from "./research";
import type { DiscoveryTier } from "./types";

/**
 * Shared SSR + client URL query-parameter parsers and client `replaceState` sync.
 *
 * Server Components convert Next.js `searchParams` records via
 * `searchParamsRecordToUrlParams` and pass validated initial filter values into
 * client explorers so Frame-0 SSR HTML renders the exact filtered subset with
 * zero flash and zero hydration mismatch. Client explorers persist subsequent
 * updates via `syncUrlParams` (`window.history.replaceState`) without triggering
 * a Next.js router refetch while preserving unrelated query keys and `#hash`.
 */

export type SearchParamsRecord = Record<string, string | string[] | undefined>;

export function searchParamsRecordToUrlParams(
  record: SearchParamsRecord | null | undefined
): URLSearchParams {
  const params = new URLSearchParams();
  if (!record) return params;

  for (const [key, value] of Object.entries(record)) {
    if (typeof value === "string") {
      params.append(key, value);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string") {
          params.append(key, item);
        }
      }
    }
  }
  return params;
}

export function readUrlParams(): URLSearchParams | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search);
}

export function readStringParam(
  params: URLSearchParams,
  key: string,
  fallback = ""
): string {
  const value = params.get(key);
  return value === null ? fallback : value;
}

export function readEnumParam<T extends string>(
  params: URLSearchParams,
  key: string,
  allowed: readonly T[],
  fallback: T,
  aliases?: Readonly<Record<string, T>>
): T {
  const raw = params.get(key);
  if (raw === null) return fallback;
  if ((allowed as readonly string[]).includes(raw)) {
    return raw as T;
  }
  const lower = raw.trim().toLowerCase();
  const match = allowed.find((item) => item.toLowerCase() === lower);
  if (match !== undefined) {
    return match;
  }
  if (aliases) {
    const aliased = aliases[lower];
    if (aliased !== undefined && (allowed as readonly string[]).includes(aliased)) {
      return aliased;
    }
  }
  return fallback;
}

export function readBoolParam(
  params: URLSearchParams,
  key: string,
  fallback = false
): boolean {
  const raw = params.get(key);
  if (raw === null) return fallback;
  const norm = raw.trim().toLowerCase();
  if (norm === "1" || norm === "true" || norm === "yes") return true;
  if (norm === "0" || norm === "false" || norm === "no") return false;
  return fallback;
}

export function syncUrlParams(
  updates: Record<string, string | null | undefined>,
  defaults: Record<string, string> = {}
): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const params = url.searchParams;

  for (const [key, rawValue] of Object.entries(updates)) {
    const value = rawValue ?? "";
    const defaultVal = defaults[key] ?? "";
    if (!value || value === defaultVal) {
      params.delete(key);
    } else {
      params.set(key, value);
    }
  }

  const nextSearch = params.toString();
  const nextHref = `${url.pathname}${nextSearch ? `?${nextSearch}` : ""}${url.hash}`;
  const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextHref !== currentHref) {
    window.history.replaceState(window.history.state, "", nextHref);
  }
}

/* -------------------------------------------------------------------------- */
/* Shared typed filter parsers for SSR pages & client explorers               */
/* -------------------------------------------------------------------------- */

export type PopulationFigureKey = "period-ecc" | "mass-period" | "sky-map";

export const POPULATION_FIGURE_KEYS: readonly PopulationFigureKey[] = [
  "period-ecc",
  "mass-period",
  "sky-map",
];

export function parseCatalogFigureParam(
  params: URLSearchParams
): PopulationFigureKey {
  return readEnumParam(params, "fig", POPULATION_FIGURE_KEYS, "period-ecc");
}

export type TierFilter = "ALL" | DiscoveryTier;
export type VerificationFilter = "ALL" | "PASS" | "WARN" | "FAIL" | "PENDING";
export type DiscoverySortKey =
  | "default"
  | "period"
  | "eccentricity"
  | "m2"
  | "dbic_j"
  | "loto";
export type SortDir = "asc" | "desc";

export const DISCOVERY_TIER_VALUES: readonly TierFilter[] = [
  "ALL",
  "GOLD",
  "VERIFIED",
  "PROVISIONAL",
];
export const DISCOVERY_VER_VALUES: readonly VerificationFilter[] = [
  "ALL",
  "PASS",
  "WARN",
  "FAIL",
  "PENDING",
];
export const DISCOVERY_SORT_VALUES: readonly DiscoverySortKey[] = [
  "default",
  "period",
  "eccentricity",
  "m2",
  "dbic_j",
  "loto",
];
export const SORT_DIR_VALUES: readonly SortDir[] = ["asc", "desc"];

export interface DiscoveryExplorerFilters {
  tier: TierFilter;
  mode: string;
  niche: string;
  classification: string;
  ver: VerificationFilter;
  q: string;
  sort: DiscoverySortKey;
  dir: SortDir;
}

export const DEFAULT_DISCOVERY_FILTERS: DiscoveryExplorerFilters = {
  tier: "ALL",
  mode: "ALL",
  niche: "ALL",
  classification: "ALL",
  ver: "ALL",
  q: "",
  sort: "default",
  dir: "desc",
};

export function parseDiscoveryFilters(
  params: URLSearchParams,
  allowed: {
    validModes: readonly string[];
    validNiches: readonly string[];
    validClasses: readonly string[];
  }
): DiscoveryExplorerFilters {
  return {
    tier: readEnumParam(params, "tier", DISCOVERY_TIER_VALUES, "ALL"),
    mode: readEnumParam(params, "mode", allowed.validModes, "ALL"),
    niche: readEnumParam(params, "niche", allowed.validNiches, "ALL"),
    classification: readEnumParam(params, "class", allowed.validClasses, "ALL"),
    ver: readEnumParam(params, "ver", DISCOVERY_VER_VALUES, "ALL"),
    q: readStringParam(params, "q", ""),
    sort: readEnumParam(params, "sort", DISCOVERY_SORT_VALUES, "default"),
    dir: readEnumParam(params, "dir", SORT_DIR_VALUES, "desc"),
  };
}

export type VerdictFilter =
  | "ALL"
  | "PASS"
  | "WARN"
  | "FAIL"
  | "ERROR"
  | "UNAVAILABLE";
export type QualificationFilter = "ALL" | "READY" | "BLOCKED";

export const VERIFICATION_VERDICT_VALUES: readonly VerdictFilter[] = [
  "ALL",
  "PASS",
  "WARN",
  "FAIL",
  "ERROR",
  "UNAVAILABLE",
];
export const VERIFICATION_QUAL_VALUES: readonly QualificationFilter[] = [
  "ALL",
  "READY",
  "BLOCKED",
];

export interface VerificationExplorerFilters {
  q: string;
  verdict: VerdictFilter;
  qual: QualificationFilter;
}

export const DEFAULT_VERIFICATION_FILTERS: VerificationExplorerFilters = {
  q: "",
  verdict: "ALL",
  qual: "ALL",
};

export function parseVerificationFilters(
  params: URLSearchParams
): VerificationExplorerFilters {
  return {
    q: readStringParam(params, "q", ""),
    verdict: readEnumParam(params, "verdict", VERIFICATION_VERDICT_VALUES, "ALL"),
    qual: readEnumParam(params, "qual", VERIFICATION_QUAL_VALUES, "ALL"),
  };
}

export type AmbiguityFilter = "ALL" | "AMBIGUOUS" | "DECISIVE";
export type ModeCountFilter = "ALL" | "MULTI" | "SINGLE" | "ERROR";

export const VELOCITY_AMBIGUITY_VALUES: readonly AmbiguityFilter[] = [
  "ALL",
  "AMBIGUOUS",
  "DECISIVE",
];
export const VELOCITY_MODE_COUNT_VALUES: readonly ModeCountFilter[] = [
  "ALL",
  "MULTI",
  "SINGLE",
  "ERROR",
];

export interface VelocityExplorerFilters {
  q: string;
  ambiguity: AmbiguityFilter;
  modes: ModeCountFilter;
}

export const DEFAULT_VELOCITY_FILTERS: VelocityExplorerFilters = {
  q: "",
  ambiguity: "ALL",
  modes: "ALL",
};

export function parseVelocityFilters(
  params: URLSearchParams
): VelocityExplorerFilters {
  return {
    q: readStringParam(params, "q", ""),
    ambiguity: readEnumParam(
      params,
      "ambiguity",
      VELOCITY_AMBIGUITY_VALUES,
      "ALL"
    ),
    modes: readEnumParam(params, "modes", VELOCITY_MODE_COUNT_VALUES, "ALL"),
  };
}

export interface ScholarlyExplorerFilters {
  q: string;
  prior: string;
  novelty: string;
  claim: string;
}

export const DEFAULT_SCHOLARLY_FILTERS: ScholarlyExplorerFilters = {
  q: "",
  prior: "ALL",
  novelty: "ALL",
  claim: "ALL",
};

export function parseScholarlyFilters(
  params: URLSearchParams,
  allowed: {
    validPriors: readonly string[];
    validNovelties: readonly string[];
    validClaims: readonly string[];
  }
): ScholarlyExplorerFilters {
  return {
    q: readStringParam(params, "q", ""),
    prior: readEnumParam(params, "prior", allowed.validPriors, "ALL"),
    novelty: readEnumParam(params, "novelty", allowed.validNovelties, "ALL"),
    claim: readEnumParam(params, "claim", allowed.validClaims, "ALL"),
  };
}

export type ResearchCategoryFilter = "All" | ResearchPostKind;

const RESEARCH_KIND_ALIASES: Readonly<Record<string, ResearchCategoryFilter>> = {
  release: "Discovery release",
  releases: "Discovery release",
  discovery: "Discovery release",
  methods: "Methods & validation",
  validation: "Methods & validation",
  audit: "Negative result & audit",
  negative: "Negative result & audit",
  strategy: "Research strategy",
};

export interface ResearchFeedFilters {
  kind: ResearchCategoryFilter;
  q: string;
}

export const DEFAULT_RESEARCH_FILTERS: ResearchFeedFilters = {
  kind: "All",
  q: "",
};

export function parseResearchFilters(
  params: URLSearchParams,
  kinds: readonly ResearchPostKind[]
): ResearchFeedFilters {
  const validCategories: readonly ResearchCategoryFilter[] = ["All", ...kinds];
  return {
    kind: readEnumParam(
      params,
      "kind",
      validCategories,
      "All",
      RESEARCH_KIND_ALIASES
    ),
    q: readStringParam(params, "q", ""),
  };
}

export type PapersCategoryFilter = "all" | DocumentCategory;

export const PAPERS_CATEGORY_VALUES: readonly PapersCategoryFilter[] = [
  "all",
  "draft",
  "run",
  "strategy",
];

const PAPERS_CATEGORY_ALIASES: Readonly<Record<string, PapersCategoryFilter>> = {
  drafts: "draft",
  report: "run",
  reports: "run",
  runs: "run",
};

export interface PapersBrowserFilters {
  cat: PapersCategoryFilter;
  q: string;
  sub: boolean;
}

export const DEFAULT_PAPERS_FILTERS: PapersBrowserFilters = {
  cat: "all",
  q: "",
  sub: false,
};

export function parsePapersFilters(
  params: URLSearchParams
): PapersBrowserFilters {
  return {
    cat: readEnumParam(
      params,
      "cat",
      PAPERS_CATEGORY_VALUES,
      "all",
      PAPERS_CATEGORY_ALIASES
    ),
    q: readStringParam(params, "q", ""),
    sub: readBoolParam(params, "sub", false),
  };
}

export type PlannerFocusFilter =
  | "ALL"
  | "DARK"
  | "UNMODELED"
  | "PASS10"
  | "JOINT";
export type PlannerHemisphereFilter = "ALL" | "NORTH" | "SOUTH";
export type PlannerMagFilter = "ALL" | "G11" | "G13";
export type PlannerSortKey = "quadrature" | "k1" | "mag" | "verification";

export const PLANNER_FOCUS_VALUES: readonly PlannerFocusFilter[] = [
  "ALL",
  "DARK",
  "UNMODELED",
  "PASS10",
  "JOINT",
];

const PLANNER_FOCUS_ALIASES: Readonly<Record<string, PlannerFocusFilter>> = {
  dark_compact: "DARK",
  "dark-compact": "DARK",
  compact: "DARK",
  new: "UNMODELED",
  pass: "PASS10",
  verified: "PASS10",
  "10/10": "PASS10",
  "pass-10": "PASS10",
  rv: "JOINT",
  astro_rv: "JOINT",
};

export const PLANNER_HEMISPHERE_VALUES: readonly PlannerHemisphereFilter[] = [
  "ALL",
  "NORTH",
  "SOUTH",
];

const PLANNER_HEMI_ALIASES: Readonly<Record<string, PlannerHemisphereFilter>> = {
  northern: "NORTH",
  n: "NORTH",
  southern: "SOUTH",
  s: "SOUTH",
};

export const PLANNER_MAG_VALUES: readonly PlannerMagFilter[] = [
  "ALL",
  "G11",
  "G13",
];

const PLANNER_MAG_ALIASES: Readonly<Record<string, PlannerMagFilter>> = {
  "11": "G11",
  "<=11": "G11",
  bright: "G11",
  "13": "G13",
  "<=13": "G13",
};

export const PLANNER_SORT_VALUES: readonly PlannerSortKey[] = [
  "quadrature",
  "k1",
  "mag",
  "verification",
];

const PLANNER_SORT_ALIASES: Readonly<Record<string, PlannerSortKey>> = {
  next: "quadrature",
  quad: "quadrature",
  utc: "quadrature",
  rv: "k1",
  "2k1": "k1",
  swing: "k1",
  g: "mag",
  brightness: "mag",
  ver: "verification",
  verdict: "verification",
};

export interface PlannerFilters {
  focus: PlannerFocusFilter;
  hemi: PlannerHemisphereFilter;
  mag: PlannerMagFilter;
  q: string;
  sort: PlannerSortKey;
}

export const DEFAULT_PLANNER_FILTERS: PlannerFilters = {
  focus: "ALL",
  hemi: "ALL",
  mag: "ALL",
  q: "",
  sort: "quadrature",
};

export function parsePlannerFilters(params: URLSearchParams): PlannerFilters {
  return {
    focus: readEnumParam(
      params,
      "focus",
      PLANNER_FOCUS_VALUES,
      "ALL",
      PLANNER_FOCUS_ALIASES
    ),
    hemi: readEnumParam(
      params,
      "hemi",
      PLANNER_HEMISPHERE_VALUES,
      "ALL",
      PLANNER_HEMI_ALIASES
    ),
    mag: readEnumParam(
      params,
      "mag",
      PLANNER_MAG_VALUES,
      "ALL",
      PLANNER_MAG_ALIASES
    ),
    q: readStringParam(params, "q", ""),
    sort: readEnumParam(
      params,
      "sort",
      PLANNER_SORT_VALUES,
      "quadrature",
      PLANNER_SORT_ALIASES
    ),
  };
}
