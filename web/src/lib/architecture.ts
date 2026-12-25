import fs from "node:fs";
import path from "node:path";
import { resolveRepoRoot } from "./documents";
import { loadLiveCatalog } from "./results";
import { loadCalibrationJson, loadExcludedSystemsJson } from "./paper";
import { readScholarly } from "./scholarly";
import { currentDraftHashes, readVerification } from "./verification";

export type ModuleSubsystem =
  | "sources"
  | "solvers"
  | "verification"
  | "pipeline";

export interface PythonModuleInfo {
  relPath: string;
  subsystem: ModuleSubsystem;
  subsystemLabel: string;
  lines: number;
  functions: number;
  classes: number;
  summary: string;
}

export interface PillarAggregate {
  name: string;
  label: string;
  pass: number;
  warn: number;
  fail: number;
  unavailable: number;
  notApplicable: number;
  error: number;
}

export interface EngineStage {
  id: string;
  order: number;
  name: string;
  role: string;
  inputs: string;
  outputs: string;
  metrics: Array<{ label: string; value: string }>;
  rules: string[];
  modulePaths: string[];
  actionHref: string;
  actionLabel: string;
}

export interface ArchitectureSnapshot {
  totalModules: number;
  totalLines: number;
  modules: PythonModuleInfo[];
  stages: EngineStage[];
  pillars: PillarAggregate[];
  nVettedWithVerification: number;
  modeCounts: Record<string, number>;
  posteriorStats: {
    sampled: number;
    medianEss: number | null;
    below100: number;
  };
  verificationPolicyVersion: string | null;
}

const PILLAR_ORDER: Array<{ name: string; label: string }> = [
  { name: "scan_law_alias", label: "Scan-law and 1-year aliases" },
  { name: "scan_angle_psf", label: "Scan-angle PSF harmonics" },
  { name: "oos_cv", label: "Odd/even transit cross-validation" },
  { name: "residual_diagnostics", label: "Residual normality and Durbin-Watson" },
  { name: "dark_companion_exclusion", label: "Photometric dilution exclusion" },
  { name: "neighbor_and_nss", label: "Gaia 10-arcsec blend and DR4 NSS" },
  { name: "loto_and_posterior", label: "LOTO stability and posterior ESS" },
  { name: "multiwavelength_sed_var", label: "Multi-wavelength SED and variability" },
  { name: "rv_astro_consistency", label: "RV and SB1 orbit consistency" },
  { name: "cmd_and_degeneracy", label: "CMD lift and parallax degeneracy" },
];

function classifyModule(relPath: string): {
  subsystem: ModuleSubsystem;
  label: string;
} {
  if (relPath.startsWith("starnoodle/sources/")) {
    return { subsystem: "sources", label: "Data sources" };
  }
  if (relPath.startsWith("starnoodle/solvers/")) {
    return { subsystem: "solvers", label: "Solvers" };
  }
  if (
    relPath === "starnoodle/verify.py" ||
    relPath === "starnoodle/evidence.py" ||
    relPath === "starnoodle/integrity.py" ||
    relPath === "starnoodle/qualification.py" ||
    relPath === "starnoodle/pipeline.py" ||
    relPath === "starnoodle/benchmark.py" ||
    relPath === "starnoodle/residual_calibration.py" ||
    relPath === "starnoodle/rv_calibration.py" ||
    relPath === "starnoodle/scholarly.py" ||
    relPath === "starnoodle/literature.py" ||
    relPath === "starnoodle/prior_catalogs.py"
  ) {
    return { subsystem: "verification", label: "Verification and review" };
  }
  return { subsystem: "pipeline", label: "Catalog and publication" };
}

export function countFileLines(content: string): number {
  if (content.length === 0) return 0;
  return content.replace(/\r?\n$/, "").split(/\r?\n/).length;
}

export function computeMedian(sortedValues: readonly number[]): number | null {
  if (sortedValues.length === 0) return null;
  const mid = Math.floor(sortedValues.length / 2);
  if (sortedValues.length % 2 === 1) {
    return sortedValues[mid];
  }
  return (sortedValues[mid - 1] + sortedValues[mid]) / 2;
}

function extractModuleDocstring(content: string): string {
  const m = content.match(/^\s*(?:#[^\n]*\n\s*)*("""|''')([\s\S]*?)\1/);
  if (!m) return "Package module";
  const firstLine = m[2]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  return firstLine ? firstLine.replace(/\.$/, "") : "Package module";
}

function scanPythonModules(repoRoot: string): PythonModuleInfo[] {
  const pkgRoot = path.join(repoRoot, "starnoodle");
  const out: PythonModuleInfo[] = [];

  function walk(dir: string) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "__pycache__") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith(".py")) {
        const relPath = path.relative(repoRoot, full).split(path.sep).join("/");
        const content = fs.readFileSync(full, "utf8");
        const lines = countFileLines(content);
        const functions = (content.match(/^def\s+[A-Za-z_]/gm) ?? []).length;
        const classes = (content.match(/^class\s+[A-Za-z_]/gm) ?? []).length;
        const { subsystem, label } = classifyModule(relPath);
        out.push({
          relPath,
          subsystem,
          subsystemLabel: label,
          lines,
          functions,
          classes,
          summary: extractModuleDocstring(content),
        });
      }
    }
  }

  walk(pkgRoot);
  out.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return out;
}

export function buildArchitectureSnapshot(): ArchitectureSnapshot {
  const repoRoot = resolveRepoRoot();
  const modules = scanPythonModules(repoRoot);
  const totalLines = modules.reduce((acc, m) => acc + m.lines, 0);

  const catalog = loadLiveCatalog();
  const verificationReport = readVerification();
  const scholarlyState = readScholarly();
  const excludedPayload = loadExcludedSystemsJson();
  const calibration = loadCalibrationJson();

  const allScreened = [...catalog.discoveries, ...catalog.rejected];
  const modeCounts: Record<string, number> = {};
  for (const d of catalog.discoveries) {
    modeCounts[d.mode] = (modeCounts[d.mode] ?? 0) + 1;
  }

  // Secondary branch counts
  let eclipseScored = 0;
  let eclipseError = 0;
  let rvScored = 0;
  let rvError = 0;
  let residualScored = 0;
  for (const row of allScreened) {
    const ext = row as unknown as {
      eclipse_motion?: { status?: string } | null;
      residual_status?: string | null;
    };
    if (ext.eclipse_motion?.status === "scored") eclipseScored += 1;
    if (ext.eclipse_motion?.status === "error") eclipseError += 1;
    if (row.rv_modes?.status === "scored") rvScored += 1;
    if (row.rv_modes?.status === "error") rvError += 1;
    if (ext.residual_status && ext.residual_status !== "UNAVAILABLE") {
      residualScored += 1;
    }
  }

  // Posterior ESS statistics
  const essValues = catalog.discoveries
    .map((d) => {
      const p = d.posterior;
      if (!p) return null;
      const val = typeof p.ess === "number" ? p.ess : p.ess_min;
      return typeof val === "number" && Number.isFinite(val) ? val : null;
    })
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);

  const medianEss = computeMedian(essValues);
  const below100 = essValues.filter((v) => v < 100).length;

  // Ten-pillar verification aggregate distribution
  const pillarMap = new Map<string, PillarAggregate>();
  for (const spec of PILLAR_ORDER) {
    pillarMap.set(spec.name, {
      name: spec.name,
      label: spec.label,
      pass: 0,
      warn: 0,
      fail: 0,
      unavailable: 0,
      notApplicable: 0,
      error: 0,
    });
  }

  let nVettedWithVerification = 0;
  let verPass = 0;
  let verWarn = 0;
  let verFail = 0;
  let verError = 0;
  for (const d of catalog.discoveries) {
    const ver = d.verification;
    if (!ver) continue;
    nVettedWithVerification += 1;
    if (ver.overall_status === "PASS") verPass += 1;
    else if (ver.overall_status === "WARN") verWarn += 1;
    else if (ver.overall_status === "FAIL") verFail += 1;
    else if (ver.overall_status === "ERROR") verError += 1;

    for (const check of ver.checks ?? []) {
      const agg = pillarMap.get(check.name) ?? {
        name: check.name,
        label: check.label || check.name,
        pass: 0,
        warn: 0,
        fail: 0,
        unavailable: 0,
        notApplicable: 0,
        error: 0,
      };
      if (check.status === "PASS") agg.pass += 1;
      else if (check.status === "WARN") agg.warn += 1;
      else if (check.status === "FAIL") agg.fail += 1;
      else if (check.status === "UNAVAILABLE") agg.unavailable += 1;
      else if (check.status === "NOT_APPLICABLE") agg.notApplicable += 1;
      else agg.error += 1;
      pillarMap.set(check.name, agg);
    }
  }

  // Qualification pipeline counts
  let qualReady = 0;
  let qualBlocked = 0;
  let qualStale = 0;
  let writerWritten = 0;
  let verificationPolicyVersion: string | null = null;
  if (verificationReport !== "missing" && verificationReport !== "invalid") {
    verificationPolicyVersion = verificationReport.policy_version;
    for (const row of verificationReport.rows) {
      if (!row.current) {
        qualStale += 1;
      } else if (row.qualification.status === "READY") {
        qualReady += 1;
      } else {
        qualBlocked += 1;
      }
    }
    writerWritten = currentDraftHashes(verificationReport).size;
  }
  const reportCount = (n: number) =>
    typeof verificationReport === "string" ? verificationReport : String(n);
  const nPublishable = excludedPayload?.n_publishable ?? "Unavailable";
  const nExcluded = excludedPayload?.n_excluded ?? "Unavailable";
  const nBenchmarks = Array.isArray(calibration?.benchmarks)
    ? calibration.benchmarks.length
    : 0;

  const stages: EngineStage[] = [
    {
      id: "ingest",
      order: 1,
      name: "Target selection and harvest",
      role: "Queries Gaia DR4 search niches via indexed TAP slices, ranks targets by priority, and retrieves epoch astrometry and radial velocities.",
      inputs: "Gaia DR4 TAP tables, DataLink or DR4 CDN VOParquet, SIMBAD and stellar metadata",
      outputs: "Per-source epoch CSV files and queued target rows in data/discoveries.db",
      metrics: [
        { label: "Total targets", value: String(catalog.summary.totalTargets) },
        { label: "Search niches", value: String(catalog.summary.totalNiches) },
        { label: "Screened", value: String(catalog.summary.screened) },
        { label: "Queued", value: String(catalog.summary.queuedTotal) },
      ],
      rules: [
        "Archive searches depend on the tables and filters in each query.",
        "Tracks per-source epoch file paths, SHA-256 digests, and retry backoff in SQLite.",
        "Supports niche-specific selection across unmodeled high-RUWE, SB1 compact, acceleration, white-dwarf, M-dwarf, metal-poor giant, and RV+astro populations.",
      ],
      modulePaths: [
        "starnoodle/sources/__init__.py",
        "starnoodle/sources/gaia_tap.py",
        "starnoodle/sources/datalink.py",
        "starnoodle/sources/http.py",
        "starnoodle/sources/priority.py",
        "starnoodle/gaia.py",
        "starnoodle/daemon.py",
        "starnoodle/hunt.py",
      ],
      actionHref: "/#niches",
      actionLabel: "View niche breakdown",
    },
    {
      id: "primary-solver",
      order: 2,
      name: "Primary orbit and acceleration solvers",
      role: "Collapses CCD along-scan observations into transit normal points and fits 12p astrometric, 13p joint astrometry+RV, and 14p inner-orbit plus outer-acceleration models.",
      inputs: "Epoch astrometry CCDs, optional epoch RVs, optional Gaia DR4 SB1 priors",
      outputs: "Exact observation masks, fitted orbital elements, null-model ΔBICs, TUWE, and LOTO stability",
      metrics: [
        { label: "Passed primary", value: String(catalog.summary.passed) },
        { label: "Rejected", value: String(catalog.summary.rejected) },
        { label: "Joint fits", value: String(modeCounts.joint ?? 0) },
        { label: "Triple / Astro", value: `${modeCounts.triple ?? 0} / ${modeCounts.astro ?? 0}` },
      ],
      rules: [
        "Uses vectorized QR-projected periodograms and Golub-Pereyra variable projection.",
        "Compares every candidate against 5p single-star, 7p acceleration, and 9p jerk nulls with independent excess jitter.",
        "Primary cuts: dBIC_single >= 25, dBIC_accel >= 20, dBIC_jerk >= 20, a0/sigma >= 5, e < 0.985, TUWE <= 3.0, n_cycles >= 0.4, max_phase_gap <= 0.65.",
        "Retains exact CCD and RV observation masks with SHA-256 hashes for reproducible replay.",
      ],
      modulePaths: [
        "starnoodle/solvers/__init__.py",
        "starnoodle/solvers/astrometry.py",
        "starnoodle/solvers/radial_velocity.py",
        "starnoodle/solvers/kepler.py",
        "starnoodle/solvers/sb1_seeded.py",
        "starnoodle/solvers/loto.py",
        "starnoodle/orbit.py",
      ],
      actionHref: "/",
      actionLabel: "Browse candidate orbits",
    },
    {
      id: "branches",
      order: 3,
      name: "Competing-mode, eclipse, and residual branches",
      role: "Additional diagnostics preserve the primary decision. These include multi-mode RV period searches, VIMO eclipse-motion comparisons, and second-orbit residual scans.",
      inputs: "Retained epoch observations, cached Gaia geometric eclipsing-binary light curves",
      outputs: "Ranked RV period alternatives, chronological held-out eclipse RMS comparisons, and residual alert scores",
      metrics: [
        { label: "RV modes scored", value: String(rvScored) },
        { label: "RV mode errors", value: String(rvError) },
        { label: "Eclipse scored", value: `${eclipseScored} (${eclipseError} err)` },
        { label: "Residual scored", value: String(residualScored) },
      ],
      rules: [
        "RV alternatives retain distinct local optima on identical observations, including failed starts and top-two velocity divergence dates.",
        "Eclipse motion compares five models (orbit, variable light, static blend, drifting blend, scan-angle bias) on chronological holdout blocks.",
        "The dilution fit frees the velocity amplitude from the photocentre orbit and measures companion light. It does not change catalog decisions.",
        "Residual scans preserve original-position scan-angle diagnostics beside residual alerts to expose subtraction artifacts.",
      ],
      modulePaths: [
        "starnoodle/solvers/dilution.py",
        "starnoodle/solvers/rv_modes.py",
        "starnoodle/solvers/eclipse.py",
        "starnoodle/residual_calibration.py",
        "starnoodle/rv_calibration.py",
      ],
      actionHref: "/velocities",
      actionLabel: "Inspect RV alternatives",
    },
    {
      id: "posteriors",
      order: 4,
      name: "Conditional posterior inference",
      role: "Samples asymmetric parameter intervals and full correlation matrices on the exact retained fit observations.",
      inputs: "Exact astrometry and RV masks from the primary fit",
      outputs: "16th/50th/84th quantiles, effective sample size (ESS), and correlation matrices",
      metrics: [
        { label: "Sampled orbits", value: String(essValues.length) },
        {
          label: "Median ESS",
          value: medianEss !== null ? medianEss.toFixed(0) : "—",
        },
        { label: "ESS below 100", value: String(below100) },
        { label: "Benchmarks", value: String(nBenchmarks) },
      ],
      rules: [
        "Astrometric fits use marginalized importance sampling with conditional linear draws.",
        "Joint fits use affine-invariant ensemble MCMC.",
        "Flags low-ESS posteriors explicitly rather than hiding poorly mixed chains.",
      ],
      modulePaths: [
        "starnoodle/solvers/posterior.py",
        "starnoodle/benchmark.py",
      ],
      actionHref: "/methods",
      actionLabel: "Open calibration metrics",
    },
    {
      id: "verify",
      order: 5,
      name: "Ten-pillar verification engine",
      role: "Checks passing orbits where data permit. Tests cover scanning-law aliases, PSF harmonics, cross-validation, residuals, luminosity dilution, Gaia neighbors, multi-wavelength SEDs, RV consistency, and CMD degeneracy.",
      inputs: "Fitted orbit, posteriors, 5-table DR4 NSS cache, 10-arcsec Gaia neighbors, 10-catalog VizieR SED/variability cache",
      outputs: "Explicit PASS, WARN, FAIL, UNAVAILABLE, NOT_APPLICABLE, or ERROR verdicts per check",
      metrics: [
        { label: "With report", value: String(nVettedWithVerification) },
        { label: "Overall pass", value: String(verPass) },
        { label: "Overall warn", value: String(verWarn) },
        { label: "Overall fail", value: String(verFail) },
        { label: "Overall error", value: String(verError) },
        { label: "No report", value: String(catalog.discoveries.length - nVettedWithVerification) },
      ],
      rules: [
        "Never collapses unavailable or failed archive queries into a passing check.",
        "Separates tested checks from unavailable checks via explicit coverage_status.",
      ],
      modulePaths: [
        "starnoodle/verify.py",
        "starnoodle/sources/verify_catalogs.py",
        "starnoodle/sources/multiwavelength.py",
        "starnoodle/sources/simbad.py",
      ],
      actionHref: "#pillar-matrix",
      actionLabel: "Jump to pillar matrix",
    },
    {
      id: "qualification",
      order: 6,
      name: "Evidence provenance and qualification gate",
      role: "Binds verification decisions to current observation hashes and code versions, runs chronological held-out prediction tests, and gates research-draft dispatch.",
      inputs: "Exact-mask observations, verification verdicts, code revision, policy hash",
      outputs: "READY, BLOCKED, or STALE qualification decisions in results/verification-pipeline.json",
      metrics: [
        { label: "Ready for draft", value: reportCount(qualReady) },
        { label: "Blocked", value: reportCount(qualBlocked) },
        { label: "Stale", value: reportCount(qualStale) },
        {
          label: "Policy",
          value: verificationPolicyVersion ?? "Unavailable",
        },
      ],
      rules: [
        "Chronological time-block test requires lower pooled held-out RMS than acceleration alone and positive log-score gain in every block.",
        "Invalidates prior decisions automatically if input files or code change.",
        "Preserves blocked sources and explicit blocker explanations instead of dropping them.",
      ],
      modulePaths: [
        "starnoodle/integrity.py",
        "starnoodle/evidence.py",
        "starnoodle/sources/provenance.py",
        "starnoodle/solvers/validation.py",
        "starnoodle/qualification.py",
        "starnoodle/pipeline.py",
      ],
      actionHref: "/verification",
      actionLabel: "Inspect qualification queue",
    },
    {
      id: "export",
      order: 7,
      name: "Research writer and publication export",
      role: "Dispatches immutable per-source research drafts with claim ledgers for qualified targets and builds ECSV, VOTable, AASTeX, BibTeX, SVG plots, and SHA-256 bundles.",
      inputs: "Qualified dossiers and SQLite catalog",
      outputs: "Immutable draft bundles, results/discoveries.json, results/plots/, results/paper/, results/submission/",
      metrics: [
        { label: "Current written jobs", value: reportCount(writerWritten) },
        { label: "Included in snapshot", value: String(nPublishable) },
        { label: "Excluded from snapshot", value: String(nExcluded) },
        { label: "SVG plots", value: String(catalog.summary.passed) },
      ],
      rules: [
        "Generated drafts remain explicitly labeled unsubmitted and carry machine-checked allowed/prohibited claim ledgers.",
        "The archived draft selection applies only to its export date.",
        "SHA256SUMS.txt covers the six files in the draft bundle.",
      ],
      modulePaths: [
        "starnoodle/__init__.py",
        "starnoodle/writer.py",
        "starnoodle/export.py",
        "starnoodle/plots.py",
        "starnoodle/catalog.py",
        "starnoodle/cli.py",
      ],
      actionHref: "/papers",
      actionLabel: "Read drafts and reports",
    },
    {
      id: "scholarly",
      order: 8,
      name: "Scholarly review",
      role: "Audits passing candidates against Gaia DR4 main/supplementary and DR3 two-body orbit tables, logs Crossref and arXiv query receipts, scores five independent evidence dimensions, and gates author release review.",
      inputs: "Current screening fits, verification decisions, Gaia release neighbourhood and orbit catalogs, literature receipts, and curated case comparisons",
      outputs: "Sealed prior-work decisions, search receipts, rubric dimensions, and release blockers in results/scholarly-review.json",
      metrics:
        scholarlyState.status === "current"
          ? [
              {
                label: "Candidates reviewed",
                value: String(scholarlyState.report.summary.candidates),
              },
              {
                label: "Prior orbits found",
                value: String(scholarlyState.report.summary.known_orbit),
              },
              {
                label: "Author-review ready",
                value: String(scholarlyState.report.summary.ready_for_author_review),
              },
              { label: "Review status", value: "Current" },
            ]
          : [
              { label: "Candidates reviewed", value: String(catalog.summary.passed) },
              {
                label: "Review status",
                value:
                  scholarlyState.status.charAt(0).toUpperCase() +
                  scholarlyState.status.slice(1),
              },
            ],
      rules: [
        "Cross-release matching uses Gaia DR4 neighbourhood probable-match flags rather than numeric ID equality.",
        "Empty or truncated metadata searches leave novelty unresolved and never establish discovery priority.",
        "Venue format checks cover RNAAS limits separately and can never override a blocked scientific gate.",
      ],
      modulePaths: [
        "starnoodle/scholarly.py",
        "starnoodle/literature.py",
        "starnoodle/prior_catalogs.py",
      ],
      actionHref: "/scholarly",
      actionLabel: "Open scholarly review",
    },
  ];

  return {
    totalModules: modules.length,
    totalLines,
    modules,
    stages,
    pillars: Array.from(pillarMap.values()),
    nVettedWithVerification,
    modeCounts,
    posteriorStats: {
      sampled: essValues.length,
      medianEss,
      below100,
    },
    verificationPolicyVersion,
  };
}
