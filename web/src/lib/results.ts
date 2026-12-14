import fs from "node:fs";
import path from "node:path";
import { memoizeRegularFile, validateRegularFileInDir } from "./cache";
import {
  isValidSourceId,
  parsePythonJson,
  resolveResultsDir,
} from "./results-io";
import { readScholarly, type Review as ScholarlyReview } from "./scholarly";
import { readVerification, type Decision as VerificationDecision } from "./verification";
import type {
  CatalogPayload,
  Discovery,
  NicheBreakdown,
  NumericOrSpecial,
  PosteriorSummary,
  RejectedCandidate,
  SourceMetadata,
  VerificationReport,
} from "./types";

export {
  isValidSourceId,
  parsePythonJson,
  resolveResultsDir,
} from "./results-io";

const NICHE_ORDER = [
  "dec12_fresh",
  "hunt_v2",
  "hunt_sb1_compact",
  "hunt_unmodeled_rv_astro",
  "hunt_wd_companion",
  "hunt_mdwarf_planet",
  "hunt_metal_poor_giant",
  "candidates",
  "hunt_accel",
  "hunt_exoplanet",
  "hunt_halo_bh",
  "hunt_dark",
];

function buildCatalogPayload(parsed: Record<string, unknown>): CatalogPayload {
  const rawDiscoveries = Array.isArray(parsed.discoveries)
    ? (parsed.discoveries as Record<string, unknown>[])
    : [];
  const rawRejected = Array.isArray(parsed.rejected)
    ? (parsed.rejected as Record<string, unknown>[])
    : [];
  const rawSummary = (parsed.summary ?? {}) as Record<string, unknown>;
  const queuedMap = (rawSummary.queued ?? {}) as Record<string, number>;
  const rawTiers = (rawSummary.tiers ?? {}) as Record<string, number>;

  const discoveries: Discovery[] = rawDiscoveries.map((item) => {
    const sourceId = String(item.source_id);
    return {
      ...(item as unknown as Discovery),
      source_id: sourceId,
      plot_url: `/api/plots/${sourceId}`,
    };
  });

  const rejected: RejectedCandidate[] = rawRejected.map((item) => ({
    ...(item as unknown as RejectedCandidate),
    source_id: String(item.source_id),
  }));

  const nicheStats = new Map<
    string,
    { name: string; passed: number; rejected: number; queued: number }
  >();

  for (const name of NICHE_ORDER) {
    nicheStats.set(name, {
      name,
      passed: 0,
      rejected: 0,
      queued: Number(queuedMap[name] ?? 0),
    });
  }

  for (const [name, count] of Object.entries(queuedMap)) {
    if (!nicheStats.has(name)) {
      nicheStats.set(name, {
        name,
        passed: 0,
        rejected: 0,
        queued: Number(count ?? 0),
      });
    }
  }

  for (const d of discoveries) {
    const entry = nicheStats.get(d.niche) ?? {
      name: d.niche,
      passed: 0,
      rejected: 0,
      queued: 0,
    };
    entry.passed += 1;
    nicheStats.set(d.niche, entry);
  }

  for (const r of rejected) {
    const entry = nicheStats.get(r.niche) ?? {
      name: r.niche,
      passed: 0,
      rejected: 0,
      queued: 0,
    };
    entry.rejected += 1;
    nicheStats.set(r.niche, entry);
  }

  const niches: NicheBreakdown[] = Array.from(nicheStats.values()).map((n) => {
    const screened = n.passed + n.rejected;
    return {
      ...n,
      screened,
      total: screened + n.queued,
    };
  });

  const queuedTotal = niches.reduce((acc, n) => acc + n.queued, 0);
  const totalTargets = niches.reduce((acc, n) => acc + n.total, 0);
  const unpublishedInSimbad = discoveries.filter(
    (d) => d.simbad_known_binary === false
  ).length;

  const latestFittedAt =
    [...discoveries, ...rejected]
      .map((x) => (x as { fitted_at?: string }).fitted_at)
      .filter((v): v is string => Boolean(v))
      .sort()
      .at(-1) ?? null;

  return {
    latestFittedAt,
    loadedAt: new Date().toISOString(),
    summary: {
      totalTargets,
      totalNiches: niches.length,
      screened: Number(
        rawSummary.screened ?? discoveries.length + rejected.length
      ),
      passed: Number(rawSummary.passed ?? discoveries.length),
      rejected: Number(rawSummary.rejected ?? rejected.length),
      queuedTotal,
      unpublishedInSimbad,
      tiers: {
        GOLD: Number(rawTiers.GOLD ?? 0),
        VERIFIED: Number(rawTiers.VERIFIED ?? 0),
        PROVISIONAL: Number(rawTiers.PROVISIONAL ?? 0),
      },
      queued: queuedMap,
    },
    niches,
    discoveries,
    rejected,
  };
}

export function loadLiveCatalog(resultsDirOverride?: string): CatalogPayload {
  const resultsDir = resultsDirOverride ?? resolveResultsDir();
  const jsonPath = path.join(resultsDir, "discoveries.json");

  const loaded = memoizeRegularFile(
    resultsDir,
    "discoveries.json",
    "catalog",
    (absPath) => {
      const rawText = fs.readFileSync(absPath, "utf8");
      const parsed = parsePythonJson(rawText);
      return buildCatalogPayload(parsed);
    }
  );

  if (!loaded.ok) {
    if (loaded.error === "missing") {
      throw new Error(`Missing pipeline output: ${jsonPath}`);
    }
    throw new Error(`Invalid pipeline output path: ${jsonPath}`);
  }

  return loaded.value;
}

function trimMetadata(meta: SourceMetadata | null | undefined): SourceMetadata {
  const m = meta ?? ({} as Partial<SourceMetadata>);
  return {
    ra: m.ra ?? Number.NaN,
    dec: m.dec ?? Number.NaN,
    parallax: m.parallax ?? Number.NaN,
    phot_g_mean_mag: m.phot_g_mean_mag ?? Number.NaN,
    bp_rp: m.bp_rp ?? Number.NaN,
    ruwe: m.ruwe ?? Number.NaN,
    astrometric_excess_noise: m.astrometric_excess_noise ?? Number.NaN,
  };
}

function trimPosteriorForClient(
  posterior: PosteriorSummary | null | undefined
): PosteriorSummary | null {
  if (!posterior) return null;
  const quantilesSource =
    posterior.quantiles ?? posterior.intervals ?? posterior.percentiles;
  const m2Interval = quantilesSource?.m2;
  const companionInterval = quantilesSource?.companion_mass;
  const trimmedQuantiles: Record<string, NonNullable<typeof m2Interval>> = {};
  if (m2Interval) trimmedQuantiles.m2 = m2Interval;
  if (companionInterval) trimmedQuantiles.companion_mass = companionInterval;

  const hasEss = typeof posterior.ess === "number";
  const hasEssMin = typeof posterior.ess_min === "number";
  const hasQuantiles = Object.keys(trimmedQuantiles).length > 0;
  if (!hasEss && !hasEssMin && !hasQuantiles) return null;

  const out: PosteriorSummary = {};
  if (hasEss) out.ess = posterior.ess;
  if (hasEssMin) out.ess_min = posterior.ess_min;
  if (hasQuantiles) out.quantiles = trimmedQuantiles;
  return out;
}

function trimVerificationForClient(
  verification: VerificationReport | null | undefined
): VerificationReport | null {
  if (!verification) return null;
  const nUnavailable = verification.n_unavailable ?? 0;
  const nError = verification.n_error ?? 0;
  const nNotApplicable = verification.n_not_applicable ?? 0;
  const nTested =
    verification.n_tested ??
    verification.n_pass + verification.n_warn + verification.n_fail;
  const nChecks =
    verification.n_checks ??
    (Array.isArray(verification.checks) && verification.checks.length > 0
      ? verification.checks.length
      : verification.n_pass +
        verification.n_warn +
        verification.n_fail +
        nUnavailable +
        nError +
        nNotApplicable);

  return {
    overall_status: verification.overall_status,
    n_pass: verification.n_pass,
    n_warn: verification.n_warn,
    n_fail: verification.n_fail,
    n_unavailable: nUnavailable,
    n_error: nError,
    n_not_applicable: nNotApplicable,
    n_tested: nTested,
    n_checks: nChecks,
    coverage_status: verification.coverage_status,
    companion_class: verification.companion_class ?? null,
    // Keep only the two status fields needed by formatNssBadge(); drop raw TAP query logs.
    nss_status: verification.nss_status
      ? {
          publication_status: verification.nss_status.publication_status,
          coverage_status: verification.nss_status.coverage_status,
          nss_tables: [],
          nss_solution_types: [],
        }
      : null,
    checks: [],
  };
}

/**
 * Strip multi-megabyte raw solver masks, RV/eclipse branches, and full verification
 * subtrees while preserving every field required by CatalogShell, DiscoveryExplorer,
 * population charts, NicheBreakdown, and ExportBar.
 */
export function trimCatalogForClient(catalog: CatalogPayload): CatalogPayload {
  const discoveries: Discovery[] = catalog.discoveries.map((d) => ({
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
    metadata: trimMetadata(d.metadata),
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
    m1: d.m1,
    m2: d.m2,
    m2_error: d.m2_error,
    posterior: trimPosteriorForClient(d.posterior),
    verification: trimVerificationForClient(d.verification),
    elapsed_s: d.elapsed_s,
    plot_path: d.plot_path,
    plot_url: d.plot_url,
  }));

  const rejected: RejectedCandidate[] = catalog.rejected.map((r) => {
    const rawMeta = (
      r as RejectedCandidate & {
        metadata?: {
          ra?: number;
          dec?: number;
          phot_g_mean_mag?: number;
        } | null;
      }
    ).metadata;
    const slimMeta: NonNullable<RejectedCandidate["metadata"]> = {};
    if (typeof rawMeta?.ra === "number" && Number.isFinite(rawMeta.ra)) {
      slimMeta.ra = rawMeta.ra;
    }
    if (typeof rawMeta?.dec === "number" && Number.isFinite(rawMeta.dec)) {
      slimMeta.dec = rawMeta.dec;
    }
    if (
      typeof rawMeta?.phot_g_mean_mag === "number" &&
      Number.isFinite(rawMeta.phot_g_mean_mag)
    ) {
      slimMeta.phot_g_mean_mag = rawMeta.phot_g_mean_mag;
    }

    return {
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
      ...(Object.keys(slimMeta).length > 0 ? { metadata: slimMeta } : {}),
    };
  });

  return {
    latestFittedAt: catalog.latestFittedAt,
    loadedAt: catalog.loadedAt,
    summary: catalog.summary,
    niches: catalog.niches,
    discoveries,
    rejected,
  };
}

export interface VelocityExplorerMode {
  trial_index: number;
  period_days: number;
  eccentricity: number;
  jitter_kms: number;
  delta_bic: number;
  dbic_vs_const: number;
  active_bounds: string[];
}

export interface VelocityExplorerGap {
  t_days: number;
  rv_kms: number[];
  top_two_gap_kms: number | null;
}

export interface VelocityExplorerRow {
  source_id: string;
  designation: string | null;
  passed: boolean;
  mode: string;
  niche: string;
  status: "scored" | "error";
  reason: string | null;
  n_rv: number | null;
  config: {
    min_period: number;
    max_period: number;
    top_k: number;
    max_nfev: number;
  } | null;
  converged_trials: number;
  total_trials: number;
  top_two_delta_bic: number | null;
  modes: VelocityExplorerMode[];
  largest_gap: VelocityExplorerGap | null;
}

export interface VelocityExplorerData {
  counts: {
    screened: number;
    queuedTotal: number;
    scored: number;
    ranked: number;
    errors: number;
    excluded: number;
    missing: number;
    ambiguousBelow2Bic: number;
  };
  rows: VelocityExplorerRow[];
}

/**
 * Project RV mode-search results for /velocities while pre-computing trial
 * convergence counts and maximum top-two velocity divergence server-side and
 * dropping raw software, trial, mask, and dense prediction arrays.
 */
export function buildVelocityExplorerData(
  catalog: CatalogPayload
): VelocityExplorerData {
  const all = [...catalog.discoveries, ...catalog.rejected];
  const rows: VelocityExplorerRow[] = [];
  let excluded = 0;
  let missing = 0;

  for (const item of all) {
    const rv = item.rv_modes;
    if (!rv) {
      missing += 1;
      continue;
    }
    if (rv.status === "excluded") {
      excluded += 1;
      continue;
    }

    const trials = Array.isArray(rv.trials) ? rv.trials : [];
    const convergedTrials = trials.filter(
      (trial) => trial.status === "converged"
    ).length;

    const modes: VelocityExplorerMode[] = Array.isArray(rv.modes)
      ? rv.modes.map((m) => ({
          trial_index: m.trial_index,
          period_days: m.period_days,
          eccentricity: m.eccentricity,
          jitter_kms: m.jitter_kms,
          delta_bic: m.delta_bic,
          dbic_vs_const: m.dbic_vs_const,
          active_bounds: Array.isArray(m.active_bounds) ? m.active_bounds : [],
        }))
      : [];

    const predictions = Array.isArray(rv.predictions) ? rv.predictions : [];
    const largestGap = predictions.reduce<VelocityExplorerGap | null>(
      (largest, point) =>
        point.top_two_gap_kms !== null &&
        Number.isFinite(point.top_two_gap_kms) &&
        point.top_two_gap_kms > (largest?.top_two_gap_kms ?? 0)
          ? {
              t_days: point.t_days,
              rv_kms: Array.isArray(point.rv_kms)
                ? point.rv_kms.slice(0, 2)
                : [],
              top_two_gap_kms: point.top_two_gap_kms,
            }
          : largest,
      null
    );

    const topTwoGap =
      typeof modes[1]?.delta_bic === "number" &&
      Number.isFinite(modes[1].delta_bic)
        ? modes[1].delta_bic
        : null;

    rows.push({
      source_id: item.source_id,
      designation: item.designation ?? null,
      passed: item.passed,
      mode: item.mode,
      niche: item.niche,
      status: rv.status === "error" ? "error" : "scored",
      reason: rv.reason ?? null,
      n_rv: typeof rv.n_rv === "number" ? rv.n_rv : null,
      config: rv.config
        ? {
            min_period: rv.config.min_period,
            max_period: rv.config.max_period,
            top_k: rv.config.top_k,
            max_nfev: rv.config.max_nfev,
          }
        : null,
      converged_trials: convergedTrials,
      total_trials: trials.length,
      top_two_delta_bic: topTwoGap,
      modes,
      largest_gap: largestGap,
    });
  }

  rows.sort(
    (a, b) =>
      (a.top_two_delta_bic ?? Number.MAX_VALUE) -
      (b.top_two_delta_bic ?? Number.MAX_VALUE)
  );

  const errors = rows.filter((row) => row.status === "error").length;
  const ranked = rows.length - errors;
  const ambiguousBelow2Bic = rows.filter(
    (row) =>
      row.status === "scored" &&
      row.top_two_delta_bic !== null &&
      row.top_two_delta_bic < 2
  ).length;

  return {
    counts: {
      screened: all.length,
      queuedTotal: catalog.summary.queuedTotal,
      scored: rows.length,
      ranked,
      errors,
      excluded,
      missing,
      ambiguousBelow2Bic,
    },
    rows,
  };
}

export function getLiveDiscoveryById(sourceId: string): Discovery | null {
  if (!isValidSourceId(sourceId)) return null;
  const catalog = loadLiveCatalog();
  return catalog.discoveries.find((d) => d.source_id === sourceId) ?? null;
}

export function readLivePlotSvg(
  sourceId: string,
  resultsDirOverride?: string
): string | null {
  if (!isValidSourceId(sourceId)) return null;
  const resultsDir = resultsDirOverride ?? resolveResultsDir();
  const plotsDir = path.resolve(resultsDir, "plots");
  const checked = validateRegularFileInDir(plotsDir, `${sourceId}.svg`);
  if (!checked.ok) {
    return null;
  }
  return fs.readFileSync(checked.absPath, "utf8");
}

export const MAX_COMPARISON_CANDIDATES = 4;

export interface SelectableComparisonCandidate {
  source_id: string;
  designation: string | null;
  simbad_id: string | null;
  tier: Discovery["tier"];
  mode: string;
  classification: string;
  period: number;
  eccentricity: number;
  m2: number | null;
  verification_status: string | null;
}

export interface ComparisonCandidate {
  source_id: string;
  designation: string | null;
  custom_name: string | null;
  simbad_id: string | null;
  simbad_otype: string | null;
  simbad_sp_type: string | null;
  simbad_known_binary: boolean;
  star_href: string;
  plot_url: string;
  niche: string;
  tier: Discovery["tier"];
  mode: string;
  classification: string;
  period: number;
  period_error: number;
  eccentricity: number;
  eccentricity_error: number;
  semi_major_axis: number;
  semi_major_axis_error: number;
  inclination: number;
  inclination_error: number;
  arg_periastron: number;
  pos_ascending_node: number;
  mass_function: number;
  mass_function_error: number;
  m1: number | null;
  m2: number | null;
  m2_error: number | null;
  ra: number | null;
  dec: number | null;
  parallax: number;
  parallax_error: number;
  phot_g_mean_mag: number | null;
  bp_rp: number | null;
  ruwe: number | null;
  n_transits: number;
  n_ccd_kept: number;
  n_ccd_total: number;
  n_cycles: number;
  max_phase_gap: number;
  rms_mas: number;
  single_star_rms_mas: number;
  jitter: number;
  tuwe_single: number;
  tuwe_orbit: number;
  significance: number;
  dbic_vs_single: number;
  dbic_vs_accel: number;
  dbic_vs_jerk: number;
  alias_dbic: NumericOrSpecial;
  loto_max_sigma: number | null;
  loto_max_dp_rel: number | null;
  posterior_ess: number | null;
  rv_confirmed: boolean;
  n_rv: number | null;
  semi_amplitude_kms: number | null;
  rv_rms_kms: number | null;
  rv_modes: {
    status: "scored" | "excluded" | "error" | "unavailable";
    n_rv: number | null;
    n_modes: number;
    converged_trials: number;
    total_trials: number;
    top_period_days: number | null;
    second_period_days: number | null;
    top_two_delta_bic: number | null;
    largest_gap_kms: number | null;
  };
  verification: {
    overall_status: string | null;
    coverage_status: string | null;
    n_pass: number;
    n_warn: number;
    n_fail: number;
    n_unavailable: number;
    n_error: number;
    nss_publication_status: string | null;
    nss_coverage_status: string | null;
    blend_risk: string | null;
    companion_class: string | null;
    checks: Array<{
      name: string;
      label: string;
      status: string;
      value: string;
    }>;
  };
  qualification: {
    status: "READY" | "BLOCKED" | "UNAVAILABLE";
    current: boolean;
    provenance_status: string | null;
    validation_status: string | null;
    validation_orbit_rms_mas: number | null;
    validation_null_rms_mas: number | null;
    validation_delta_log_score: number | null;
    validation_worst_block_delta_log_score: number | null;
    reasons: string[];
  };
  scholarly: {
    available: boolean;
    identity_status: string | null;
    prior_status: string | null;
    novelty_status: string | null;
    release_status: string | null;
    ready_for_author_review: boolean;
    search_coverage_status: string | null;
    venue_status: string | null;
    prior_orbit_count: number;
    prior_signal_count: number;
    prior_observation_count: number;
  };
}

export interface ComparisonPayload {
  candidates: ComparisonCandidate[];
  selectable: SelectableComparisonCandidate[];
  unmatchedIds: string[];
  truncated: boolean;
  maxCandidates: number;
}

const TIER_RANK: Record<string, number> = {
  GOLD: 0,
  VERIFIED: 1,
  PROVISIONAL: 2,
};

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function cleanSimbadLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.replace(/\s+/g, " ").trim();
  return cleaned || null;
}

function buildComparisonCandidate(
  d: Discovery,
  decision: VerificationDecision | null,
  scholarlyRow: ScholarlyReview | null,
  scholarlyAvailable: boolean
): ComparisonCandidate {
  const rv = d.rv_modes ?? null;
  const rvTrials = Array.isArray(rv?.trials) ? rv.trials : [];
  const rvConverged = rvTrials.filter((t) => t.status === "converged").length;
  const rvModes = Array.isArray(rv?.modes) ? rv.modes : [];
  const rvPredictions = Array.isArray(rv?.predictions) ? rv.predictions : [];
  let largestGapKms: number | null = null;
  for (const pt of rvPredictions) {
    const gap = finiteOrNull(pt?.top_two_gap_kms);
    if (gap !== null && (largestGapKms === null || gap > largestGapKms)) {
      largestGapKms = gap;
    }
  }

  const ver = d.verification ?? null;
  const checks = Array.isArray(ver?.checks)
    ? ver.checks.map((c) => ({
        name: c.name,
        label: c.label,
        status: c.status,
        value: c.value,
      }))
    : [];

  const posteriorEss =
    finiteOrNull(d.posterior?.ess_min) ?? finiteOrNull(d.posterior?.ess);

  const pooled = decision?.validation?.pooled ?? null;

  return {
    source_id: d.source_id,
    designation: d.designation ?? null,
    custom_name: d.custom_name ?? null,
    simbad_id: cleanSimbadLabel(d.simbad_id),
    simbad_otype: d.simbad_otype ?? null,
    simbad_sp_type: d.simbad_sp_type ?? null,
    simbad_known_binary: Boolean(d.simbad_known_binary),
    star_href: `/star/${d.source_id}`,
    plot_url: d.plot_url,
    niche: d.niche,
    tier: d.tier,
    mode: d.mode,
    classification: d.classification,
    period: d.period,
    period_error: d.period_error,
    eccentricity: d.eccentricity,
    eccentricity_error: d.eccentricity_error,
    semi_major_axis: d.semi_major_axis,
    semi_major_axis_error: d.semi_major_axis_error,
    inclination: d.inclination,
    inclination_error: d.inclination_error,
    arg_periastron: d.arg_periastron,
    pos_ascending_node: d.pos_ascending_node,
    mass_function: d.mass_function,
    mass_function_error: d.mass_function_error,
    m1: finiteOrNull(d.m1),
    m2: finiteOrNull(d.m2),
    m2_error: finiteOrNull(d.m2_error),
    ra: finiteOrNull(d.metadata?.ra),
    dec: finiteOrNull(d.metadata?.dec),
    parallax: d.parallax,
    parallax_error: d.parallax_error,
    phot_g_mean_mag: finiteOrNull(d.metadata?.phot_g_mean_mag),
    bp_rp: finiteOrNull(d.metadata?.bp_rp),
    ruwe: finiteOrNull(d.metadata?.ruwe),
    n_transits: d.n_transits,
    n_ccd_kept: d.n_ccd_kept,
    n_ccd_total: d.n_ccd_total,
    n_cycles: d.n_cycles,
    max_phase_gap: d.max_phase_gap,
    rms_mas: d.rms_mas,
    single_star_rms_mas: d.single_star_rms_mas,
    jitter: d.jitter,
    tuwe_single: d.tuwe_single,
    tuwe_orbit: d.tuwe_orbit,
    significance: d.significance,
    dbic_vs_single: d.dbic_vs_single,
    dbic_vs_accel: d.dbic_vs_accel,
    dbic_vs_jerk: d.dbic_vs_jerk,
    alias_dbic: d.alias_dbic,
    loto_max_sigma: finiteOrNull(d.loto_max_sigma),
    loto_max_dp_rel: finiteOrNull(d.loto_max_dp_rel),
    posterior_ess: posteriorEss,
    rv_confirmed: Boolean(d.rv_confirmed),
    n_rv: finiteOrNull(d.n_rv),
    semi_amplitude_kms: finiteOrNull(d.semi_amplitude_kms),
    rv_rms_kms: finiteOrNull(d.rv_rms_kms),
    rv_modes: {
      status: rv?.status ?? "unavailable",
      n_rv: finiteOrNull(rv?.n_rv),
      n_modes: rvModes.length,
      converged_trials: rvConverged,
      total_trials: rvTrials.length,
      top_period_days: finiteOrNull(rvModes[0]?.period_days),
      second_period_days: finiteOrNull(rvModes[1]?.period_days),
      top_two_delta_bic: finiteOrNull(rvModes[1]?.delta_bic),
      largest_gap_kms: largestGapKms,
    },
    verification: {
      overall_status: ver?.overall_status ?? null,
      coverage_status: ver?.coverage_status ?? null,
      n_pass: ver?.n_pass ?? 0,
      n_warn: ver?.n_warn ?? 0,
      n_fail: ver?.n_fail ?? 0,
      n_unavailable: ver?.n_unavailable ?? 0,
      n_error: ver?.n_error ?? 0,
      nss_publication_status: ver?.nss_status?.publication_status ?? null,
      nss_coverage_status: ver?.nss_status?.coverage_status ?? null,
      blend_risk: ver?.neighbor_blend?.blend_risk ?? null,
      companion_class: ver?.companion_class ?? null,
      checks,
    },
    qualification: decision
      ? {
          status: decision.qualification.status,
          current: decision.current,
          provenance_status: decision.provenance.status,
          validation_status: decision.validation.status,
          validation_orbit_rms_mas: finiteOrNull(pooled?.orbit_rms_mas),
          validation_null_rms_mas: finiteOrNull(pooled?.null_rms_mas),
          validation_delta_log_score: finiteOrNull(pooled?.delta_log_score),
          validation_worst_block_delta_log_score: finiteOrNull(
            pooled?.worst_block_delta_log_score
          ),
          reasons: decision.qualification.reasons,
        }
      : {
          status: "UNAVAILABLE",
          current: false,
          provenance_status: null,
          validation_status: null,
          validation_orbit_rms_mas: null,
          validation_null_rms_mas: null,
          validation_delta_log_score: null,
          validation_worst_block_delta_log_score: null,
          reasons: [],
        },
    scholarly:
      scholarlyAvailable && scholarlyRow
        ? {
            available: true,
            identity_status: scholarlyRow.identity_status,
            prior_status: scholarlyRow.prior_status,
            novelty_status: scholarlyRow.novelty_status,
            release_status: scholarlyRow.release.status,
            ready_for_author_review: scholarlyRow.release.ready_for_author_review,
            search_coverage_status: scholarlyRow.search.coverage_status,
            venue_status: scholarlyRow.venue.status,
            prior_orbit_count: scholarlyRow.prior_evidence.orbits.length,
            prior_signal_count: scholarlyRow.prior_evidence.signals.length,
            prior_observation_count:
              scholarlyRow.prior_evidence.observations.length,
          }
        : {
            available: false,
            identity_status: null,
            prior_status: null,
            novelty_status: null,
            release_status: null,
            ready_for_author_review: false,
            search_coverage_status: null,
            venue_status: null,
            prior_orbit_count: 0,
            prior_signal_count: 0,
            prior_observation_count: 0,
          },
  };
}

/**
 * Load up to 4 candidates side by side by Gaia DR4 source_id or BH-xxx
 * designation, joining live catalog fits, ten-pillar verification, pipeline
 * qualification/holdout checks, RV mode searches, and fail-closed scholarly
 * review summaries, plus a compact list of all 48 selectable candidates.
 */
export function loadComparisonCandidates(
  ids: readonly string[],
  resultsDirOverride?: string
): ComparisonPayload {
  const catalog = loadLiveCatalog(resultsDirOverride);

  const bySourceId = new Map<string, Discovery>();
  const byDesignation = new Map<string, Discovery>();
  for (const d of catalog.discoveries) {
    bySourceId.set(d.source_id, d);
    if (d.designation) {
      byDesignation.set(d.designation.trim().toUpperCase(), d);
    }
  }

  const selectable: SelectableComparisonCandidate[] = [...catalog.discoveries]
    .sort((a, b) => {
      const tierDiff =
        (TIER_RANK[a.tier] ?? 9) - (TIER_RANK[b.tier] ?? 9);
      if (tierDiff !== 0) return tierDiff;
      const aBic = Number.isFinite(a.dbic_vs_jerk) ? a.dbic_vs_jerk : -Infinity;
      const bBic = Number.isFinite(b.dbic_vs_jerk) ? b.dbic_vs_jerk : -Infinity;
      if (aBic !== bBic) return bBic - aBic;
      return a.source_id.localeCompare(b.source_id);
    })
    .map((d) => ({
      source_id: d.source_id,
      designation: d.designation ?? null,
      simbad_id: cleanSimbadLabel(d.simbad_id),
      tier: d.tier,
      mode: d.mode,
      classification: d.classification,
      period: d.period,
      eccentricity: d.eccentricity,
      m2: finiteOrNull(d.m2),
      verification_status: d.verification?.overall_status ?? null,
    }));

  const matchedDiscoveries: Discovery[] = [];
  const seenSourceIds = new Set<string>();
  const unmatchedIds: string[] = [];
  let truncated = false;

  for (const rawToken of ids) {
    const token = typeof rawToken === "string" ? rawToken.trim() : "";
    if (!token) continue;
    const matched =
      (isValidSourceId(token) ? bySourceId.get(token) : undefined) ??
      byDesignation.get(token.toUpperCase());

    if (!matched) {
      if (unmatchedIds.length < 10) {
        unmatchedIds.push(token.slice(0, 64));
      }
      continue;
    }
    if (seenSourceIds.has(matched.source_id)) continue;
    seenSourceIds.add(matched.source_id);
    if (matchedDiscoveries.length >= MAX_COMPARISON_CANDIDATES) {
      truncated = true;
      continue;
    }
    matchedDiscoveries.push(matched);
  }

  const verificationReport = readVerification(resultsDirOverride);
  const decisionBySourceId = new Map<string, VerificationDecision>();
  if (typeof verificationReport !== "string") {
    for (const row of verificationReport.rows) {
      decisionBySourceId.set(row.source_id, row);
    }
  }

  const scholarlyResult = readScholarly(resultsDirOverride);
  const scholarlyAvailable = scholarlyResult.status === "current";
  const scholarlyBySourceId = new Map<string, ScholarlyReview>();
  if (scholarlyResult.status === "current") {
    for (const row of scholarlyResult.report.rows) {
      scholarlyBySourceId.set(row.source_id, row);
    }
  }

  const candidates = matchedDiscoveries.map((d) =>
    buildComparisonCandidate(
      d,
      decisionBySourceId.get(d.source_id) ?? null,
      scholarlyBySourceId.get(d.source_id) ?? null,
      scholarlyAvailable
    )
  );

  return {
    candidates,
    selectable,
    unmatchedIds,
    truncated,
    maxCandidates: MAX_COMPARISON_CANDIDATES,
  };
}
