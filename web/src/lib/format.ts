import type { Discovery, NumericOrSpecial } from "./types";

export function fmtNum(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return val.toFixed(digits);
}

export function fmtValErr(
  val: number | null | undefined,
  err: number | null | undefined,
  digits = 2,
  unit = ""
): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const suffix = unit ? ` ${unit}` : "";
  if (err === null || err === undefined || Number.isNaN(err)) {
    return `${val.toFixed(digits)}${suffix}`;
  }
  return `${val.toFixed(digits)} ± ${err.toFixed(digits)}${suffix}`;
}

export function fmtMass(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  if (val < 0.1) return val.toFixed(4);
  if (val < 1) return val.toFixed(3);
  return val.toFixed(2);
}

export function fmtMassFunction(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  if (val < 0.001) return val.toExponential(2);
  if (val < 0.01) return val.toFixed(5);
  return val.toFixed(4);
}

export function fmtAliasDbic(val: NumericOrSpecial): string {
  if (val === "Infinity") return "∞";
  if (val === "-Infinity") return "-∞";
  if (val === "NaN" || val === null || val === undefined) return "—";
  return val.toFixed(1);
}

export function formatClassification(cls: string): string {
  const map: Record<string, string> = {
    stellar_or_wd_binary: "Stellar or WD binary",
    hierarchical_triple: "Hierarchical triple",
    dark_companion: "Dark companion",
    dark_compact_candidate: "Dark compact candidate",
    double_degenerate_wd_candidate: "Double-degenerate WD",
    wd_substellar_candidate: "WD substellar",
    exoplanet_candidate: "Exoplanet candidate",
    brown_dwarf_candidate: "Brown dwarf candidate",
  };
  return map[cls] ?? cls.replace(/_/g, " ");
}

export function formatMode(mode: string): string {
  const map: Record<string, string> = {
    joint: "Joint astro+RV",
    triple: "Orbit + accel (triple)",
    astro: "Astrometry",
  };
  return map[mode] ?? mode;
}

export function formatSimbadBadge(d: Discovery): {
  label: string;
  isNew: boolean;
  detail: string | null;
} {
  const cleanId = d.simbad_id ? d.simbad_id.replace(/\s+/g, " ").trim() : "";
  const otype = d.simbad_otype ? d.simbad_otype.trim() : "";
  const sp = d.simbad_sp_type ? d.simbad_sp_type.trim() : "";

  if (d.simbad_known_binary) {
    const meta = [otype, sp].filter(Boolean).join(", ");
    return {
      label: cleanId ? `SIMBAD: ${cleanId}` : "SIMBAD: Known Binary",
      isNew: false,
      detail: meta || null,
    };
  }

  const detail = cleanId
    ? `${cleanId}${otype ? ` (${otype})` : ""}${sp ? ` · ${sp}` : ""}`
    : "No match in cache";

  return {
    label: cleanId ? "SIMBAD match" : "SIMBAD",
    isNew: false,
    detail,
  };
}

export function formatNssBadge(d: Discovery): {
  label: string;
  isUnmodeled: boolean;
} {
  const pub = d.verification?.nss_status?.publication_status;
  if (pub && (pub !== "UNMODELED" || d.verification?.nss_status?.coverage_status === "COMPLETE")) {
    const map: Record<string, { label: string; isUnmodeled: boolean }> = {
      UNMODELED: { label: "No orbit in checked tables", isUnmodeled: true },
      SB1_UPGRADED: { label: "SB1 upgraded", isUnmodeled: false },
      ACCEL_UPGRADED: { label: "Accel upgraded", isUnmodeled: false },
      PUBLISHED_ASTRO: { label: "Published orbit", isUnmodeled: false },
      VIM_FLAGGED: { label: "VIM flagged", isUnmodeled: false },
    };
    if (map[pub]) return map[pub];
    return { label: "Catalog coverage unknown", isUnmodeled: false };
  }
  return { label: "Catalog coverage unknown", isUnmodeled: false };
}

export function getSimbadUrl(d: Discovery): { url: string; label: string } {
  const cleanId = d.simbad_id ? d.simbad_id.replace(/\s+/g, " ").trim() : "";
  if (cleanId) {
    return {
      url: `https://simbad.harvard.edu/simbad/sim-id?Ident=${encodeURIComponent(cleanId)}`,
      label: `SIMBAD: ${cleanId}`,
    };
  }
  const ra = d.metadata?.ra;
  const dec = d.metadata?.dec;
  if (typeof ra === "number" && typeof dec === "number") {
    const sign = dec >= 0 ? "+" : "";
    return {
      url: `https://simbad.harvard.edu/simbad/sim-coo?Coord=${encodeURIComponent(`${ra.toFixed(6)} ${sign}${dec.toFixed(6)}`)}&Radius=10&Radius.unit=arcsec`,
      label: "SIMBAD: Sky Cone (10\")",
    };
  }
  return {
    url: `https://simbad.harvard.edu/simbad/sim-id?Ident=${encodeURIComponent(`Gaia DR4 ${d.source_id}`)}`,
    label: "SIMBAD Lookup",
  };
}

export function extractSb1Diagnostics(d: Discovery): {
  hasSb1: boolean;
  dilutionRatio: number | null;
  m2DynMsun: number | null;
  sb1Period: number | null;
  sb1Eccentricity: number | null;
  sb1K1: number | null;
  sb1MassFunction: number | null;
  a0Sini: number | null;
  a1Sini: number | null;
  sb1Inclination: number | null;
} {
  const sb1 = d.sb1_metadata ?? null;
  const meta = d.metadata;

  const numOrNull = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;

  const dilutionRatio =
    numOrNull(d.dilution_ratio) ?? numOrNull(sb1?.dilution_ratio);
  const m2DynMsun = numOrNull(d.m2_dyn_msun) ?? numOrNull(sb1?.m2_dyn_msun);
  const sb1Period =
    numOrNull(sb1?.sb1_period) ??
    numOrNull(sb1?.period) ??
    numOrNull(meta?.sb1_period);
  const sb1Eccentricity =
    numOrNull(sb1?.sb1_eccentricity) ??
    numOrNull(sb1?.eccentricity) ??
    numOrNull(meta?.sb1_eccentricity);
  const sb1K1 =
    numOrNull(sb1?.sb1_k1) ??
    numOrNull(sb1?.k1) ??
    numOrNull(sb1?.semi_amplitude_kms) ??
    numOrNull(meta?.sb1_k1);
  const sb1MassFunction =
    numOrNull(sb1?.sb1_mass_function) ??
    numOrNull(sb1?.mass_function) ??
    numOrNull(meta?.sb1_mass_function);
  const a0Sini = numOrNull(sb1?.a0_sini);
  const a1Sini = numOrNull(sb1?.a1_sini);
  const sb1Inclination = numOrNull(sb1?.inclination);

  const hasSb1 =
    dilutionRatio !== null ||
    m2DynMsun !== null ||
    sb1Period !== null ||
    sb1 !== null;

  return {
    hasSb1,
    dilutionRatio,
    m2DynMsun,
    sb1Period,
    sb1Eccentricity,
    sb1K1,
    sb1MassFunction,
    a0Sini,
    a1Sini,
    sb1Inclination,
  };
}

export const NICHE_DESCRIPTIONS: Record<string, string> = {
  dec12_fresh: "Fresh Gaia DR4 targets queued during the 12 December audit",
  hunt_v2: "High-RUWE unmodeled stars with epoch astrometry and RV",
  hunt_sb1_compact: "NSS SB1 targets upgraded with full astrometric orbits",
  hunt_unmodeled_rv_astro: "Completely unmodeled high-RV + high-RUWE joint binaries",
  hunt_wd_companion: "Gaia DR4 white-dwarf cooling sequence companions",
  hunt_mdwarf_planet: "Ultra-nearby (<33 pc) spotless-PSF M-dwarf planet search",
  hunt_metal_poor_giant: "BH3-like metal-poor halo/thick-disk giant search",
  candidates: "Initial blind Gaia DR4 epoch-astrometry candidate set",
  hunt_accel: "Long-period accelerating stars queued for DataLink",
  hunt_exoplanet: "Low-mass companion and brown-dwarf search sample",
  hunt_halo_bh: "Metal-poor halo dark-companion search sample",
  hunt_dark: "High-mass-function dark remnant search sample",
};

export function formatNicheLabel(niche: string): string {
  const map: Record<string, string> = {
    dec12_fresh: "December 12 fresh targets",
    hunt_v2: "High-RUWE joint search",
    hunt_sb1_compact: "SB1 astrometric upgrade",
    hunt_unmodeled_rv_astro: "Unmodeled RV+astrometry",
    hunt_wd_companion: "White-dwarf companions",
    hunt_mdwarf_planet: "Nearby M-dwarf planets",
    hunt_metal_poor_giant: "Metal-poor halo giants",
    candidates: "Blind epoch astrometry",
    hunt_accel: "Long-period accelerators",
    hunt_exoplanet: "Substellar and exoplanet",
    hunt_halo_bh: "Halo dark companions",
    hunt_dark: "High-mass-function dark",
  };
  return map[niche] ?? niche.replace(/_/g, " ");
}

const SCIENTIFIC_REASON_LABELS: Record<string, string> = {
  blocked_cv: "Chronological holdout prediction did not pass",
  nss: "Gaia DR4 NSS coverage incomplete",
  posterior: "Posterior ESS or ordering requirement unmet",
  primary: "Primary screening did not pass",
  "provenance.astrometry_mask": "Astrometry observation mask provenance missing",
  "provenance.current": "Provenance evidence is not current",
  "provenance.input_files": "Input observation files missing or changed",
  "provenance.posterior_snapshot": "Posterior snapshot provenance mismatch",
  "provenance.verification_snapshot": "Verification snapshot provenance mismatch",
  "verification.cmd_and_degeneracy": "CMD lift and parallax degeneracy check",
  "verification.dark_companion_exclusion": "Photometric dilution exclusion check",
  "verification.inventory": "Ten-pillar verification inventory incomplete",
  "verification.loto_and_posterior": "LOTO stability and posterior ESS check",
  "verification.multiwavelength_sed_var": "Multi-wavelength SED and variability check",
  "verification.neighbor_and_nss": "Gaia neighbor blend and DR4 NSS check",
  "verification.oos_cv": "Odd/even transit cross-validation check",
  "verification.residual_diagnostics": "Residual normality and Durbin-Watson check",
  "verification.rv_astro_consistency": "RV and astrometry consistency check",
  "verification.scan_angle_psf": "Scan-angle PSF harmonic check",
  "verification.scan_law_alias": "Scan-law and 1-year alias check",
  "verification.summary": "Overall verification summary did not pass",
  all_blocks_improved: "All chronological blocks improved",
  fold_failure: "Chronological holdout fold failed to converge",
  mixed_prediction: "Mixed performance across chronological blocks",
  no_pooled_log_gain: "No pooled held-out log-score gain",
  incomplete_verification_coverage: "Incomplete verification coverage",
  missing_or_stale_written_draft: "Missing or stale written draft",
  one_year_alias_degeneracy_pending_rv: "1-year alias degeneracy pending RV follow-up",
  published_in_gaia_dr4_nss: "Published orbit in Gaia DR4 NSS",
  verification_error: "Verification evaluation error",
  verification_warn: "Verification warning recorded",
};

const PILLAR_SHORT_LABELS: Record<string, string> = {
  scan_law_alias: "scan-law alias",
  scan_angle_psf: "scan-angle PSF",
  oos_cv: "odd/even cross-validation",
  residual_diagnostics: "residual diagnostics",
  dark_companion_exclusion: "photometric dilution",
  neighbor_and_nss: "neighbor blend and NSS",
  loto_and_posterior: "LOTO and posterior",
  multiwavelength_sed_var: "multi-wavelength SED",
  rv_astro_consistency: "RV consistency",
  cmd_and_degeneracy: "CMD and degeneracy",
};

export function formatScientificReason(code: string): string {
  const trimmed = code.trim();
  if (!trimmed) return "—";
  if (SCIENTIFIC_REASON_LABELS[trimmed]) {
    return SCIENTIFIC_REASON_LABELS[trimmed];
  }

  if (trimmed.startsWith("verification_fail:")) {
    const pillars = trimmed
      .slice("verification_fail:".length)
      .split(",")
      .map((part) => PILLAR_SHORT_LABELS[part.trim()] ?? part.trim().replaceAll("_", " "))
      .filter(Boolean);
    return pillars.length > 0
      ? `Verification failure (${pillars.join(", ")})`
      : "Verification failure";
  }

  const eccMatch = trimmed.match(
    /^eccentricity_discrepancy_pending_rv\(([^)]+)\)$/
  );
  if (eccMatch) {
    return `Eccentricity discrepancy pending RV (${eccMatch[1]})`;
  }

  const normalized = trimmed.replaceAll(/[._]/g, " ").replace(/\s+/g, " ").trim();
  return normalized
    ? `${normalized[0].toUpperCase()}${normalized.slice(1)}`
    : trimmed;
}

export function formatBlendRisk(risk: string): string {
  const normalized = risk.trim().toUpperCase();
  switch (normalized) {
    case "NONE":
      return "None";
    case "LOW":
      return "Low";
    case "MODERATE":
      return "Moderate";
    case "HIGH":
      return "High";
    default: {
      const clean = risk.trim().replaceAll("_", " ");
      return clean
        ? `${clean[0].toUpperCase()}${clean.slice(1).toLowerCase()}`
        : "Unknown";
    }
  }
}

export function formatPublicationStatus(status: string): string {
  const normalized = status.trim().toUpperCase();
  const map: Record<string, string> = {
    UNMODELED: "No orbit in checked tables",
    SB1_UPGRADED: "SB1 upgraded",
    ACCEL_UPGRADED: "Accel upgraded",
    PUBLISHED_ASTRO: "Published orbit",
    VIM_FLAGGED: "VIM flagged",
    DRAFT_UNSUBMITTED: "Unsubmitted draft",
    UNSUBMITTED: "Unsubmitted",
    READY: "Ready for draft",
    BLOCKED: "Blocked",
    READY_FOR_AUTHOR_REVIEW: "Ready for author review",
    PUBLISHED: "Published",
  };
  if (map[normalized]) return map[normalized];
  const clean = status.trim().replaceAll("_", " ");
  return clean
    ? `${clean[0].toUpperCase()}${clean.slice(1).toLowerCase()}`
    : "Unknown";
}

export function formatCheckDetail(detail: string | null | undefined): string {
  if (!detail) return "—";
  const trimmed = detail.trim();
  if (trimmed === "ValueError") {
    return "Split-sample training fit failed numerical validation.";
  }
  if (/^[A-Z][A-Za-z0-9]+Error$/.test(trimmed)) {
    return `Check failed with solver exception (${trimmed}).`;
  }
  return trimmed.replace(
    /\bhunt_[a-z0-9_]+\b/g,
    (match) => formatNicheLabel(match)
  );
}

export function benchmarkStatus(result: Record<string, unknown>): string {
  const status = result.verification_status;
  if (status === "PASS" && result.verification_coverage !== "COMPLETE") {
    return "Coverage unknown";
  }
  return typeof status === "string" ? status : "UNAVAILABLE";
}

export function stressOutcome(result: Record<string, unknown>): {
  label: string; tone: "pass" | "fail" | "warn" | "neutral";
} {
  if (result.overall_status === "ERROR") return { label: "Fit error", tone: "fail" };
  if (result.overall_status === "FAIL") return { label: "Rejected", tone: "pass" };
  if (result.overall_status === "PASS" && result.coverage_status === "COMPLETE") {
    return { label: "Passed", tone: "fail" };
  }
  if (result.overall_status === "WARN" || result.overall_status === "PASS") {
    return { label: "Incomplete", tone: "warn" };
  }
  return { label: "Unavailable", tone: "neutral" };
}
