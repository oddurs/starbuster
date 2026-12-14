import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  buildVelocityExplorerData,
  loadLiveCatalog,
  parsePythonJson,
  readLivePlotSvg,
  trimCatalogForClient,
} from "../out/checks/lib/results.js";
import {
  buildVerificationExplorerData,
  readVerification,
  resolveVerificationCheckDetail,
} from "../out/checks/lib/verification.js";
import { readScholarly } from "../out/checks/lib/scholarly.js";
import {
  COMPANION_REPORT_SLUGS,
  loadCompanionPaperBundle,
  resolvePaperBundleAsset,
} from "../out/checks/lib/companion-papers.js";
import {
  buildArchitectureSnapshot,
  computeMedian,
  countFileLines,
} from "../out/checks/lib/architecture.js";
import {
  getPublicationBySlug,
  loadPublicationsCatalog,
} from "../out/checks/lib/publications.js";
import { listResearchPosts } from "../out/checks/lib/research.js";
import { buildGlobalSearchIndex } from "../out/checks/lib/search-index.js";
import {
  formatBlendRisk,
  formatNicheLabel,
  formatNssBadge,
  formatPublicationStatus,
  formatScientificReason,
  NICHE_DESCRIPTIONS,
} from "../out/checks/lib/format.js";
import { clearFileCache } from "../out/checks/lib/cache.js";

const REPO_ROOT = path.resolve(process.cwd(), "..");

function scratchDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stjarna-platform-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function listAllPythonFiles(dir, relBase) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "__pycache__") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listAllPythonFiles(full, relBase));
    } else if (entry.isFile() && entry.name.endsWith(".py")) {
      out.push(path.relative(relBase, full).split(path.sep).join("/"));
    }
  }
  return out.sort();
}

test("trimCatalogForClient meets < 250 KB JSON budget and preserves required UI/chart fields", () => {
  const full = loadLiveCatalog();
  const trimmed = trimCatalogForClient(full);
  const fullBytes = JSON.stringify(full).length;
  const trimmedBytes = JSON.stringify(trimmed).length;

  assert.ok(
    trimmedBytes < 250_000,
    `Expected trimmed catalog JSON < 250 KB, got ${trimmedBytes} bytes`
  );
  assert.ok(
    trimmedBytes * 10 < fullBytes,
    `Expected >10x payload reduction (full=${fullBytes}, trimmed=${trimmedBytes})`
  );

  assert.equal(trimmed.discoveries.length, full.discoveries.length);
  assert.equal(trimmed.rejected.length, full.rejected.length);
  assert.ok(trimmed.niches.some((n) => n.name === "dec12_fresh"));

  // Verify heavy raw fields are stripped while required chart/explorer fields remain.
  for (let i = 0; i < trimmed.discoveries.length; i += 1) {
    const raw = full.discoveries[i];
    const slim = trimmed.discoveries[i];
    assert.equal(slim.source_id, raw.source_id);
    assert.equal(slim.period, raw.period);
    assert.equal(slim.eccentricity, raw.eccentricity);
    assert.equal(slim.m2, raw.m2);
    assert.equal(slim.metadata.ra, raw.metadata.ra);
    assert.equal(slim.metadata.dec, raw.metadata.dec);
    assert.equal(slim.metadata.phot_g_mean_mag, raw.metadata.phot_g_mean_mag);

    assert.equal("rv_modes" in slim, false);
    assert.equal("eclipse_motion" in slim, false);
    assert.equal("astrometry_mask" in slim, false);
    assert.equal("fit_inputs" in slim, false);
    assert.equal("sb1_metadata" in slim, false);
    assert.equal("stellar_params" in slim, false);

    if (raw.posterior) {
      assert.ok(slim.posterior);
      assert.equal(slim.posterior.ess, raw.posterior.ess);
      if (raw.posterior.quantiles?.m2) {
        assert.deepEqual(slim.posterior.quantiles?.m2, raw.posterior.quantiles.m2);
      }
      assert.equal(slim.posterior.correlation_matrix, undefined);
    }

    if (raw.verification) {
      assert.ok(slim.verification);
      assert.equal(slim.verification.overall_status, raw.verification.overall_status);
      assert.equal(slim.verification.n_pass, raw.verification.n_pass);
      assert.equal(slim.verification.n_warn, raw.verification.n_warn);
      assert.equal(slim.verification.n_fail, raw.verification.n_fail);
      assert.equal(slim.verification.n_unavailable, raw.verification.n_unavailable ?? 0);
      assert.equal(slim.verification.n_error, raw.verification.n_error ?? 0);
      assert.equal(slim.verification.n_checks, raw.verification.checks.length);
      assert.deepEqual(slim.verification.checks, []);
      assert.equal("provenance" in slim.verification, false);
      assert.equal("multiwavelength" in slim.verification, false);
      if (raw.verification.nss_status) {
        assert.equal(
          slim.verification.nss_status?.publication_status,
          raw.verification.nss_status.publication_status
        );
        assert.equal(
          "queries" in (slim.verification.nss_status ?? {}),
          false
        );
      }
    }
  }

  let rejectedWithCoords = 0;
  for (const r of trimmed.rejected) {
    assert.equal("rv_modes" in r, false);
    assert.equal("eclipse_motion" in r, false);
    assert.equal("fit_inputs" in r, false);
    assert.equal("astrometry_mask" in r, false);
    if (
      typeof r.metadata?.ra === "number" &&
      typeof r.metadata?.dec === "number"
    ) {
      rejectedWithCoords += 1;
    }
  }
  assert.ok(
    rejectedWithCoords > 0,
    "Expected rejected[].metadata.{ra,dec} preserved for SkyMapPlot"
  );
});

test("buildVerificationExplorerData and buildVelocityExplorerData slim payloads accurately", () => {
  const catalog = loadLiveCatalog();
  const ver = readVerification();
  assert.notEqual(ver, "missing");
  assert.notEqual(ver, "invalid");

  const verData = buildVerificationExplorerData(ver);
  const verBytes = JSON.stringify(verData).length;
  assert.ok(
    verBytes < 350_000,
    `Expected verification explorer payload < 350 KB, got ${verBytes} bytes`
  );
  assert.equal(
    verData.passedRows.length + verData.rejectedRows.length + verData.staleRows.length,
    ver.rows.length
  );
  assert.ok(verData.sharedSubmissionBlockers.length > 0);
  assert.ok(verData.passedRows.every((r) => r.extraSubmissionBlockers.length === 0));
  const sampleCheck = verData.passedRows[0]?.failedChecks[0];
  assert.ok(sampleCheck);
  assert.ok(resolveVerificationCheckDetail(verData, sampleCheck).length > 0);

  const velData = buildVelocityExplorerData(catalog);
  const velBytes = JSON.stringify(velData).length;
  assert.ok(
    velBytes < 180_000,
    `Expected velocity explorer payload < 180 KB, got ${velBytes} bytes`
  );
  assert.ok(velData.rows.length > 0);
  for (let i = 1; i < velData.rows.length; i += 1) {
    const prev = velData.rows[i - 1].top_two_delta_bic ?? Number.MAX_VALUE;
    const curr = velData.rows[i].top_two_delta_bic ?? Number.MAX_VALUE;
    assert.ok(prev <= curr, "Expected velocity rows sorted ascending by top-two ΔBIC");
  }
  for (const row of velData.rows) {
    assert.equal("software" in row, false);
    assert.equal("trials" in row, false);
    assert.equal("rv_mask" in row, false);
    assert.equal(typeof row.converged_trials, "number");
    assert.equal(typeof row.total_trials, "number");
  }
});

test("companion-papers loads 3 checked unsubmitted reports, 7 figures, 43 claims, 3,878 values", () => {
  const bundle = loadCompanionPaperBundle();
  assert.ok(bundle, "Expected sealed companion paper bundle to verify and load");
  assert.equal(bundle.status, "unsubmitted");
  assert.equal(bundle.isUnsubmitted, true);
  assert.equal(bundle.framing.cohortScreened, 167);
  assert.equal(bundle.framing.primaryPasses, 48);
  assert.equal(bundle.framing.confirmedNewDiscoveries, 0);
  assert.equal(bundle.framing.qualifiedDrafts, 0);
  assert.equal(bundle.framing.readyForAuthorReview, 0);

  assert.equal(bundle.reports.length, 3);
  assert.equal(bundle.figures.length, 7);
  assert.equal(bundle.totals.claims, 43);
  assert.equal(bundle.totals.evidenceValues, 3878);

  const byId = Object.fromEntries(bundle.reports.map((r) => [r.id, r]));
  assert.equal(byId.catalog.pageCount, 6);
  assert.equal(byId.catalog.claimLedgerSummary.claimCount, 7);
  assert.equal(byId.catalog.claimLedgerSummary.evidenceValueCount, 631);
  assert.equal(byId.validation.pageCount, 8);
  assert.equal(byId.validation.claimLedgerSummary.claimCount, 23);
  assert.equal(byId.validation.claimLedgerSummary.evidenceValueCount, 551);
  assert.equal(byId["prior-work"].pageCount, 8);
  assert.equal(byId["prior-work"].claimLedgerSummary.claimCount, 13);
  assert.equal(byId["prior-work"].claimLedgerSummary.evidenceValueCount, 2696);

  // Confirm sections (including \subsection and \section*) and booktabs tables parse cleanly.
  assert.ok(byId.catalog.sections.some((s) => s.level === 3));
  assert.ok(byId.catalog.sections.some((s) => s.starred));
  assert.ok(byId.catalog.tables.length >= 1);
  assert.ok(byId.validation.tables.length >= 1);
  assert.ok(byId["prior-work"].tables.length >= 2);

  // Confirm raw multi-MB evidence arrays are NOT serialized into companion bundle props.
  const serialized = JSON.stringify(bundle);
  assert.ok(
    serialized.length < 250_000,
    `Expected companion bundle summary < 250 KB, got ${serialized.length} bytes`
  );
  for (const report of bundle.reports) {
    assert.doesNotMatch(report.bibtexCitation, /\bpublishable\b/i);
    assert.ok(report.artifacts.every((a) => !/\bpublishable\b/i.test(a.label)));
  }

  // Confirm all 7 expected figures exist with all 4 formats.
  assert.deepEqual(
    bundle.figures.map((f) => f.id),
    [
      "screening",
      "prior-overlap",
      "calibration",
      "rv-modes",
      "residuals",
      "eclipse",
      "checks",
    ]
  );
  for (const fig of bundle.figures) {
    assert.ok(fig.caption.length > 20);
    assert.ok(fig.usedInReportSlugs.length >= 1);
    assert.equal(fig.formats.svg.contentType, "image/svg+xml; charset=utf-8");
    assert.equal(fig.formats.pdf.contentType, "application/pdf");
    assert.equal(fig.formats.png.contentType, "image/png");
    assert.equal(fig.formats.json.contentType, "application/json; charset=utf-8");
  }
});

test("resolvePaperBundleAsset enforces allowlist, traversal/dotfile/symlink blocks, and SHA-256", (t) => {
  const pdf = resolvePaperBundleAsset("pdfs/stjarna-catalog.pdf");
  assert.equal(pdf.ok, true);
  assert.equal(pdf.contentType, "application/pdf");
  assert.equal(pdf.isSvg, false);

  const svg = resolvePaperBundleAsset("figures/checks.svg");
  assert.equal(svg.ok, true);
  assert.equal(svg.contentType, "image/svg+xml; charset=utf-8");
  assert.equal(svg.isSvg, true);

  const zip = resolvePaperBundleAsset("exports/stjarna-catalog-source.zip");
  assert.equal(zip.ok, true);
  assert.equal(zip.contentType, "application/zip");

  // Traversal, dotfile, backslash, and unknown path rejections.
  for (const badPath of [
    "../../README.md",
    "catalog/../README.md",
    "/etc/passwd",
    "pdfs\\stjarna-catalog.pdf",
    ".gitattributes",
    "catalog/.hidden",
    "",
  ]) {
    const res = resolvePaperBundleAsset(badPath);
    assert.equal(res.ok, false, `Expected rejection for ${badPath}`);
    assert.equal(res.status, 400, `Expected HTTP 400 for ${badPath}`);
  }

  const missing = resolvePaperBundleAsset("pdfs/does-not-exist.pdf");
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 404);

  // Tampered bytes (HTTP 500) and symlinked files (HTTP 400) fail closed in a scratch bundle.
  const dir = scratchDir(t);
  const pdfDir = path.join(dir, "pdfs");
  fs.mkdirSync(pdfDir, { recursive: true });
  const goodBytes = Buffer.from("%PDF-1.4\n%test\n");
  const goodPdfPath = path.join(pdfDir, "good.pdf");
  const realTargetPath = path.join(dir, "outside.pdf");
  const symlinkPdfPath = path.join(pdfDir, "link.pdf");
  fs.writeFileSync(goodPdfPath, goodBytes);
  fs.writeFileSync(realTargetPath, goodBytes);
  fs.symlinkSync(realTargetPath, symlinkPdfPath);

  const manifest = {
    schema_version: 1,
    author: "Oddur Sigurdsson",
    affiliation: "Serre AI",
    status: "unsubmitted",
    files: {
      "pdfs/good.pdf": sha256(goodBytes),
      "pdfs/link.pdf": sha256(goodBytes),
    },
  };
  fs.writeFileSync(
    path.join(dir, "bundle-manifest.json"),
    JSON.stringify(manifest)
  );

  assert.equal(resolvePaperBundleAsset("pdfs/good.pdf", dir).ok, true);

  const linkRes = resolvePaperBundleAsset("pdfs/link.pdf", dir);
  assert.equal(linkRes.ok, false);
  assert.equal(linkRes.status, 400);

  fs.writeFileSync(goodPdfPath, Buffer.from("%PDF-1.4\n%tampered\n"));
  const tamperedRes = resolvePaperBundleAsset("pdfs/good.pdf", dir);
  assert.equal(tamperedRes.ok, false);
  assert.equal(tamperedRes.status, 500);
});

test("architecture covers all 8 stages and maps 100% of Python modules in starnoodle/", () => {
  const snap = buildArchitectureSnapshot();
  assert.equal(snap.stages.length, 8);
  assert.deepEqual(
    snap.stages.map((s) => s.order),
    [1, 2, 3, 4, 5, 6, 7, 8]
  );
  assert.equal(snap.stages[7].id, "scholarly");
  assert.equal(snap.stages[7].name, "Scholarly review");

  const actualPyFiles = listAllPythonFiles(
    path.join(REPO_ROOT, "starnoodle"),
    REPO_ROOT
  );
  assert.equal(snap.totalModules, actualPyFiles.length);

  const mapped = snap.stages.flatMap((s) => s.modulePaths);
  const mappedSet = new Set(mapped);
  const unassigned = actualPyFiles.filter((file) => !mappedSet.has(file));
  const nonexistent = mapped.filter((file) => !actualPyFiles.includes(file));
  assert.deepEqual(unassigned, [], `Unassigned modules: ${unassigned.join(", ")}`);
  assert.deepEqual(nonexistent, [], `Nonexistent stage modules: ${nonexistent.join(", ")}`);
  assert.equal(mapped.length, mappedSet.size, "Expected each module mapped once");

  // Line count off-by-one and even-length median edge cases.
  assert.equal(countFileLines(""), 0);
  assert.equal(countFileLines("one"), 1);
  assert.equal(countFileLines("one\n"), 1);
  assert.equal(countFileLines("one\ntwo\n"), 2);
  assert.equal(countFileLines("one\r\ntwo\r\n"), 2);
  assert.equal(computeMedian([]), null);
  assert.equal(computeMedian([10, 20, 30]), 20);
  assert.equal(computeMedian([10, 20, 30, 40]), 25);
});

test("parsePythonJson, readLivePlotSvg, verification, scholarly, and mtime cache enforce safety", (t) => {
  const parsed = parsePythonJson(
    '{"source_id": 2572477297664367360, "alias_dbic": Infinity, "bad": -Infinity, "missing": NaN}'
  );
  assert.equal(parsed.source_id, "2572477297664367360");
  assert.equal(parsed.alias_dbic, "Infinity");
  assert.equal(parsed.bad, "-Infinity");
  assert.equal(parsed.missing, "NaN");

  // Traversal and invalid IDs rejected by readLivePlotSvg.
  assert.equal(readLivePlotSvg("../discoveries"), null);
  assert.equal(readLivePlotSvg("2572477297664367360/../../etc"), null);
  assert.equal(readLivePlotSvg("abc123"), null);

  // Symlink rejections in scratch results dir.
  const dir = scratchDir(t);
  const plotsDir = path.join(dir, "plots");
  fs.mkdirSync(plotsDir, { recursive: true });
  const externalSvg = path.join(dir, "secret.svg");
  fs.writeFileSync(externalSvg, "<svg></svg>");
  fs.symlinkSync(externalSvg, path.join(plotsDir, "12345.svg"));
  assert.equal(readLivePlotSvg("12345", dir), null);

  const realSvg = path.join(plotsDir, "67890.svg");
  fs.writeFileSync(realSvg, "<svg>ok</svg>");
  assert.equal(readLivePlotSvg("67890", dir), "<svg>ok</svg>");

  // Symlinked verification-pipeline.json and scholarly-review.json fail closed.
  const externalJson = path.join(dir, "outside.json");
  fs.writeFileSync(externalJson, "{}");
  fs.symlinkSync(externalJson, path.join(dir, "verification-pipeline.json"));
  assert.equal(readVerification(dir), "invalid");

  fs.symlinkSync(externalJson, path.join(dir, "scholarly-review.json"));
  assert.equal(readScholarly(dir).status, "invalid");

  // Memoization returns identical reference when unchanged and invalidates on file change.
  clearFileCache();
  const scratchResults = scratchDir(t);
  const discFile = path.join(scratchResults, "discoveries.json");
  const makeCatalogJson = (passed) =>
    JSON.stringify({
      summary: { screened: passed, passed, rejected: 0, tiers: {}, queued: {} },
      discoveries: [],
      rejected: [],
    });
  fs.writeFileSync(discFile, makeCatalogJson(0));
  const first = loadLiveCatalog(scratchResults);
  const second = loadLiveCatalog(scratchResults);
  assert.strictEqual(first, second, "Expected memoized cache hit for unchanged file");

  fs.writeFileSync(discFile, makeCatalogJson(12));
  const third = loadLiveCatalog(scratchResults);
  assert.notStrictEqual(first, third, "Expected cache invalidation after file update");
  assert.equal(third.summary.passed, 12);
});

test("format helpers, curated research posts, technical reports, and search index resolve cleanly", () => {
  // Sentence-case NSS badges and new formatters.
  assert.deepEqual(
    formatNssBadge({
      verification: {
        nss_status: { publication_status: "SB1_UPGRADED", coverage_status: "COMPLETE" },
      },
    }),
    { label: "SB1 upgraded", isUnmodeled: false }
  );
  assert.deepEqual(
    formatNssBadge({
      verification: {
        nss_status: { publication_status: "ACCEL_UPGRADED", coverage_status: "COMPLETE" },
      },
    }),
    { label: "Accel upgraded", isUnmodeled: false }
  );
  assert.deepEqual(
    formatNssBadge({
      verification: {
        nss_status: { publication_status: "PUBLISHED_ASTRO", coverage_status: "COMPLETE" },
      },
    }),
    { label: "Published orbit", isUnmodeled: false }
  );
  assert.deepEqual(
    formatNssBadge({
      verification: {
        nss_status: { publication_status: "VIM_FLAGGED", coverage_status: "COMPLETE" },
      },
    }),
    { label: "VIM flagged", isUnmodeled: false }
  );

  assert.equal(formatBlendRisk("MODERATE"), "Moderate");
  assert.equal(formatPublicationStatus("DRAFT_UNSUBMITTED"), "Unsubmitted draft");
  assert.match(formatScientificReason("blocked_cv"), /holdout/i);
  assert.match(
    formatScientificReason("verification_fail:loto_and_posterior,cmd_and_degeneracy"),
    /LOTO/i
  );
  assert.ok(NICHE_DESCRIPTIONS.dec12_fresh);
  assert.notEqual(formatNicheLabel("dec12_fresh"), "dec12 fresh");

  // Publications catalog resolves companion reports and all technical reports on disk.
  const pubCatalog = loadPublicationsCatalog();
  assert.equal(pubCatalog.companionReports.length, 3);
  assert.equal(pubCatalog.companionFigures.length, 7);
  assert.ok(
    pubCatalog.technicalReports.some(
      (r) => r.slug === "academic-evidence-audit-2026-12-13"
    )
  );
  assert.ok(
    pubCatalog.technicalReports.some(
      (r) => r.slug === "scholarly-review-2026-12-13"
    )
  );
  for (const slug of COMPANION_REPORT_SLUGS) {
    const detail = getPublicationBySlug(slug);
    assert.ok(detail, `Expected publication detail for ${slug}`);
    assert.equal(detail.track, "companion-report");
    assert.equal(detail.isUnsubmitted, true);
    assert.ok(detail.companionReport);
  }
  for (const report of pubCatalog.technicalReports) {
    const abs = path.join(REPO_ROOT, report.relPath);
    assert.ok(fs.existsSync(abs), `Missing technical report file: ${report.relPath}`);
  }

  // Curated research posts resolve on disk and include 2026-12-13 release post.
  const posts = listResearchPosts();
  assert.ok(posts.some((p) => p.slug === "academic-scholarly-papers-2026-12-13"));
  for (const post of posts) {
    const abs = path.join(REPO_ROOT, post.relPath);
    assert.ok(fs.existsSync(abs), `Missing research post file: ${post.relPath}`);
  }

  // Global search index includes all 3 companion reports and all 7 vector figures.
  const index = buildGlobalSearchIndex();
  for (const slug of COMPANION_REPORT_SLUGS) {
    const item = index.find((entry) => entry.id === `pub-${slug}`);
    assert.ok(item, `Missing search index entry for ${slug}`);
    assert.equal(item.href, `/publications/${slug}`);
  }
  for (const figId of [
    "screening",
    "prior-overlap",
    "calibration",
    "rv-modes",
    "residuals",
    "eclipse",
    "checks",
  ]) {
    const item = index.find((entry) => entry.id === `pub-figure-${figId}`);
    assert.ok(item, `Missing search index entry for figure ${figId}`);
    assert.ok(item.href.startsWith("/publications/"));
  }
});
