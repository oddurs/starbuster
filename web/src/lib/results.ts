import fs from "node:fs";
import path from "node:path";
import { memoizeRegularFile, validateRegularFileInDir } from "./cache";
import type {
  CatalogPayload,
  Discovery,
  NicheBreakdown,
  PosteriorSummary,
  RejectedCandidate,
  SourceMetadata,
  VerificationReport,
} from "./types";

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

const SOURCE_ID_REGEX = /^\d+$/;

export function resolveResultsDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "..", "results"),
    path.resolve(process.cwd(), "results"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "discoveries.json"))) {
      return dir;
    }
  }
  return candidates[0];
}

export function isValidSourceId(sourceId: string): boolean {
  return SOURCE_ID_REGEX.test(sourceId);
}

export function parsePythonJson(rawText: string): Record<string, unknown> {
  // Preserve 64-bit Gaia DR4 source_id integers without IEEE-754 precision loss.
  let sanitized = rawText.replace(/"source_id"\s*:\s*(\d+)/g, '"source_id": "$1"');
  // Convert Python's non-standard JSON Infinity/NaN literals into explicit strings.
  if (sanitized.includes("Infinity") || sanitized.includes("NaN")) {
    sanitized = sanitized.replace(
      /:\s*(-?Infinity|NaN)\b/g,
      (_, token: string) => `: "${token}"`
    );
  }
  return JSON.parse(sanitized) as Record<string, unknown>;
}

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
