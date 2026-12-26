import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { collectListItems } from "../out/checks/lib/markdown-list.js";
import { figureHref } from "../out/checks/lib/figures.js";
import {
  buildVelocityExplorerData,
  loadComparisonCandidates,
  loadLiveCatalog,
  MAX_COMPARISON_CANDIDATES,
  parsePythonJson,
  readLivePlotSvg,
  trimCatalogForClient,
} from "../out/checks/lib/results.js";
import {
  buildBibtexIndex,
  cleanBibtexLatex,
  parseBibtex,
  resolveCitation,
} from "../out/checks/lib/bibtex.js";
import {
  buildResearchFeedXml,
  buildSitemapEntries,
  escapeXml,
  SITE_URL,
} from "../out/checks/lib/seo.js";
import {
  buildVerificationExplorerData,
  readVerification,
  resolveVerificationCheckDetail,
} from "../out/checks/lib/verification.js";
import { readScholarly } from "../out/checks/lib/scholarly.js";
import {
  COMPANION_REPORT_SLUGS,
  loadCompanionPaperBundle,
  parseBooktabsTables,
  parseLatexBlocks,
  parseLatexMath,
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
  ASTROMETRIC_DEGENERACY_NOTE,
  AU_PER_DAY_TO_KM_S,
  GAIA_DR4_EPOCH_BJD,
  buildObservingListCsv,
  classifyHemisphere,
  computeObservingEphemeris,
  dateToBjd,
  formatBjdUtc,
  formatDecSexagesimal,
  formatRaSexagesimal,
  getObservatoryAccess,
  predictPhotocenterK1,
  propagateEpochSigma,
  trueAnomalyToMeanAnomaly,
} from "../out/checks/lib/ephemeris.js";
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "starbuster-platform-"));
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
  assert.ok(
    index.some((entry) => entry.href === "/catalog/compare"),
    "Expected /catalog/compare route in global search index"
  );
  assert.ok(
    index.some((entry) => entry.href === "/planner"),
    "Expected /planner route in global search index"
  );
});

test("bibtex parser decodes accents, nested braces, corporate authors, URLs, and natbib citations", () => {
  // Verify accent decoding (both braced and unbraced forms) and dashes.
  assert.equal(
    cleanBibtexLatex("Soci\\'et\\'e Royale de Li\\`ege, Lalo{\\\"e}, Hern{\\'a}ndez, {\\~n}, {\\c{c}}, {\\\"o}, {\\\"u}, 413--432 --- note"),
    "Société Royale de Liège, Laloë, Hernández, ñ, ç, ö, ü, 413–432 — note"
  );

  // Verify synthetic multi-author, nested brace, unsafe URL, and pre/post citation handling.
  const synthetic = `
    @article{alpha2024,
      author = {Mu{\\~n}oz, C. and Garc{\\'i}a, L. and others},
      title = {{Nested {Gaia DR4} Study} on {\\c{C}}epheids},
      journal = {Astronomy \\& Astrophysics},
      year = {2024},
      volume = {680},
      pages = {10--25},
      doi = {10.1051/0004-6361/202400001}
    }
    @misc{unsafe2025,
      author = {{Test Group}},
      title = {Unsafe link check},
      year = {2025},
      url = {javascript:alert(1)}
    }
  `;
  const parsed = parseBibtex(synthetic);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].shortAuthor, "Muñoz et al.");
  assert.match(parsed[0].authors, /et al\./);
  assert.equal(parsed[0].title, "Nested Gaia DR4 Study on Çepheids");
  assert.equal(parsed[0].journal, "Astronomy & Astrophysics");
  assert.equal(parsed[0].pages, "10–25");
  assert.equal(
    parsed[0].resolvedUrl,
    "https://doi.org/10.1051/0004-6361/202400001"
  );
  assert.equal(parsed[1].shortAuthor, "Test Group");
  assert.equal(parsed[1].resolvedUrl, null);

  const idx = buildBibtexIndex(parsed);
  const prePost = resolveCitation("citep", "alpha2024,unsafe2025", idx, "e.g.", "p. 12");
  assert.equal(prePost.plainText, "(e.g. Muñoz et al. 2024; Test Group 2025, p. 12)");
  assert.deepEqual(
    prePost.items.map((item) => item.href),
    ["#ref-alpha2024", "#ref-unsafe2025"]
  );
  const postOnly = resolveCitation("citep", "alpha2024", idx, "section 3");
  assert.equal(postOnly.plainText, "(Muñoz et al. 2024, section 3)");
  const narrative = resolveCitation("citet", "alpha2024", idx);
  assert.equal(narrative.plainText, "Muñoz et al. (2024)");
  const plainCite = resolveCitation("cite", "alpha2024", idx);
  assert.equal(plainCite.plainText, "(Muñoz et al. 2024)");
});

test("all 4 LaTeX publications parse cleanly with zero leaked TeX, BibTeX keys, table specs, or dangling refs", () => {
  const pubCatalog = loadPublicationsCatalog();
  const bundle = pubCatalog.companionBundle;
  const preprint = pubCatalog.catalogPreprint;
  assert.ok(bundle);
  assert.ok(preprint);

  const byId = Object.fromEntries(bundle.reports.map((r) => [r.id, r]));

  // All 4 LaTeX publications expose non-empty parsed references with exact entry counts.
  assert.equal(byId.catalog.references.length, 4);
  assert.equal(byId.validation.references.length, 5);
  assert.equal(byId["prior-work"].references.length, 15);
  assert.equal(preprint.references.length, 8);
  assert.equal(preprint.referenceCount, 8);

  // Spot-check key parsed reference metadata across all 4 bibliographies.
  const catRefs = Object.fromEntries(byId.catalog.references.map((r) => [r.key, r]));
  assert.equal(catRefs.gaia_dr4.shortAuthor, "Gaia Collaboration");
  assert.equal(catRefs.gaia_dr4.year, "2026");
  assert.equal(catRefs.gaia_dr4.resolvedUrl, "https://arxiv.org/abs/2612.06191");
  assert.equal(catRefs.golub_pereyra1973.shortAuthor, "Golub & Pereyra");
  assert.equal(catRefs.golub_pereyra1973.resolvedUrl, "https://doi.org/10.1137/0710036");

  const pwRefs = Object.fromEntries(byId["prior-work"].references.map((r) => [r.key, r]));
  assert.equal(pwRefs.halbwachs.shortAuthor, "Halbwachs et al.");
  assert.equal(pwRefs.desidera.shortAuthor, "Desidera et al.");
  assert.equal(pwRefs.richichi.shortAuthor, "Richichi et al.");
  assert.equal(
    pwRefs.maceroni.journal,
    "Bulletin de la Société Royale des Sciences de Liège"
  );

  const preRefs = Object.fromEntries(preprint.references.map((r) => [r.key, r]));
  assert.ok(preRefs.simbad_wenger2000.authorList.includes("Laloë, S."));
  assert.ok(preRefs.lindegren2021.authorList.includes("Hernández, J."));
  assert.ok(preRefs.lindegren2021.authorList.includes("Steidelmüller, H."));

  // Forbidden leaked raw BibTeX key strings across all 4 publications.
  const leakedKeyPatterns = [
    /\(gaia_dr4\b/,
    /\bhalbwachs\./,
    /\bdesidera\s/,
    /\brichichi\./,
    /\(elbadry\)/,
    /\(orbitize\)/,
    /\(joker\)/,
    /\(baluev\)/,
    /\(cope\)/,
    /\(rnaas\b/,
    /\(gaia\)/,
    /\(gaia3\b/,
    /\(stjarna\)/,
    /\(golub_pereyra1973\)/,
    /\(prismas\)/,
    /\(griffin\b/,
    /\(maceroni\)/,
    /\(aasrefs\)/,
    /\(neighbourhood\)/,
    /\(dr4main\b/,
    /\(dr4supp\b/,
  ];

  // Forbidden dangling numberless figure/table cross-ref strings.
  const danglingRefPatterns = [
    /\(Figure\)/,
    /\bFigure records\b/,
    /\bFigure displays\b/,
    /\bFigure gives\b/,
    /\bin Table without\b/,
    /\bTable counts\b/,
    /\bTable supplies\b/,
  ];

  // Forbidden raw TeX / tabular leaks.
  const leakedTexPatterns = [
    /lrrrrr/,
    /@\{\}\}/,
    /\\pi\b/,
    /\\\{/,
    /\\\}/,
    /\\href\b/,
    /\\citep\b/,
    /\\citet\b/,
    /\\ref\b/,
    /\\multicolumn\b/,
  ];

  for (const report of bundle.reports) {
    // No embedded newlines in abstractText (used in <meta name="description">).
    assert.equal(
      report.abstractText.includes("\n"),
      false,
      `Found newline in abstractText for ${report.id}`
    );
    assert.equal(
      report.abstractText.includes("\r"),
      false,
      `Found CR in abstractText for ${report.id}`
    );

    const allTableStrings = report.tables.flatMap((t) => [
      t.caption,
      ...t.columns,
      ...t.rows.flat(),
    ]);
    for (const cell of allTableStrings) {
      assert.doesNotMatch(cell, /lrrrrr/, `Tabular column spec leaked in ${report.id}: ${cell}`);
      assert.doesNotMatch(cell, /@\{\}\}/, `Tabular brace leaked in ${report.id}: ${cell}`);
    }

    const allParsedStrings = [
      report.title,
      report.subtitle ?? "",
      report.abstractText,
      ...report.sections.flatMap((s) => [s.heading, ...s.paragraphs]),
      ...allTableStrings,
    ];

    for (const text of allParsedStrings) {
      for (const re of leakedKeyPatterns) {
        assert.doesNotMatch(text, re, `Leaked BibTeX key in ${report.id}: ${text}`);
      }
      for (const re of danglingRefPatterns) {
        assert.doesNotMatch(text, re, `Dangling cross-ref in ${report.id}: ${text}`);
      }
      for (const re of leakedTexPatterns) {
        assert.doesNotMatch(text, re, `Leaked TeX token in ${report.id}: ${text}`);
      }
      assert.equal(
        text.includes("\\"),
        false,
        `Unexpected raw backslash in ${report.id}: ${text}`
      );
    }
  }

  // Verify validation Table 1 column 0 is clean "Selection" (regression for {@{}lrrrrr@{}}).
  assert.deepEqual(byId.validation.tables[0].columns, [
    "Selection",
    "Visits",
    "First",
    "Second",
    "Gap",
    "Failed",
  ]);

  // Verify ALL 10 expected Figure/Table cross-references resolve into clickable anchor links.
  const collectCrossRefs = (report) =>
    report.sections.flatMap((s) =>
      s.blocks.flatMap((blk) =>
        blk.type === "paragraph"
          ? blk.nodes
              .filter((n) => n.type === "crossref")
              .map((n) => `${n.text}->${n.href}`)
          : []
      )
    );
  assert.deepEqual(collectCrossRefs(byId.catalog), [
    "Figure 1->#figure-screening",
    "Figure 2->#figure-checks",
  ]);
  assert.deepEqual(collectCrossRefs(byId.validation), [
    "Figure 1->#figure-residuals",
    "Table 1->#table-1",
    "Figure 2->#figure-rv-modes",
    "Figure 3->#figure-eclipse",
    "Figure 4->#figure-calibration",
  ]);
  assert.deepEqual(collectCrossRefs(byId["prior-work"]), [
    "Figure 1->#figure-prior-overlap",
    "Table 1->#table-1",
    "Table 2->#table-2",
  ]);

  // Verify display equations are preserved as structured equation blocks (not paragraph nodes).
  const valEqs = byId.validation.sections.flatMap((s) =>
    s.blocks.filter((b) => b.type === "equation")
  );
  assert.equal(valEqs.length, 4);
  assert.deepEqual(
    valEqs.map((e) => e.number),
    [1, 2, null, 3]
  );
  assert.ok(valEqs[1].text.includes("π"), "Expected \\pi converted to π in validation Eq 2");
  assert.ok(
    valEqs[1].nodes.some((n) => n.type === "frac"),
    "Expected structured fraction node in validation Eq 2"
  );

  const pwEqs = byId["prior-work"].sections.flatMap((s) =>
    s.blocks.filter((b) => b.type === "equation")
  );
  assert.equal(pwEqs.length, 2);
  assert.ok(pwEqs[0].text.includes("{s ∈ A ∪ B ∪ C}"));

  // Verify \href produces structured external link node in validation report.
  const valLinks = byId.validation.sections.flatMap((s) =>
    s.blocks.flatMap((blk) =>
      blk.type === "paragraph" ? blk.nodes.filter((n) => n.type === "link") : []
    )
  );
  assert.ok(
    valLinks.some(
      (lnk) =>
        lnk.text === "Stjarna results archive" &&
        lnk.href.startsWith("https://github.com/oddurs/stjarna/")
    )
  );

  // Verify align*, \\[\d+pt] spacing, and \multicolumn edge cases.
  const synthTables = parseBooktabsTables(`
    \\begin{table}[htbp]
    \\caption{Synthetic table}
    \\label{tab:synth}
    \\begin{tabular}{@{}lrr@{}}
    \\toprule
    Item & \\multicolumn{2}{c}{Metrics} \\\\[4pt]
    \\midrule
    Alpha & 1.2 & 3.4 \\\\[2.5pt]
    Beta & \\multicolumn{2}{c}{---} \\\\
    \\bottomrule
    \\end{tabular}
    \\end{table}
  `);
  assert.equal(synthTables.tables.length, 1);
  assert.deepEqual(synthTables.tables[0].columns, ["Item", "Metrics", ""]);
  assert.deepEqual(synthTables.tables[0].rows, [
    ["Alpha", "1.2", "3.4"],
    ["Beta", "—", ""],
  ]);

  const alignBlocks = parseLatexBlocks(
    "Intro paragraph.\n\n\\begin{align*} a &\\approx b \\neq c \\\\ x &\\le y \\ge z \\end{align*}\n\nFollow-up."
  );
  assert.equal(alignBlocks.length, 3);
  assert.equal(alignBlocks[1].type, "equation");
  assert.equal(alignBlocks[1].number, null);
  assert.match(alignBlocks[1].text, /≈/);
  assert.match(alignBlocks[1].text, /≠/);
  assert.match(alignBlocks[1].text, /≤/);
  assert.match(alignBlocks[1].text, /≥/);

  const symCheck = parseLatexMath(
    "\\alpha + \\beta + \\Delta + \\Sigma + \\sigma + \\mu + \\delta + \\chi + \\infty + \\odot + \\sim + \\cap + \\cdot"
  );
  for (const glyph of ["α", "β", "Δ", "Σ", "σ", "μ", "δ", "χ", "∞", "☉", "∼", "∩", "·"]) {
    assert.ok(symCheck.text.includes(glyph), `Missing math glyph ${glyph} in ${symCheck.text}`);
  }

  // Verify RNAAS preprint has no newlines in abstractText and resolves (gaia_dr4) cleanly.
  assert.equal(preprint.abstractText.includes("\n"), false);
  const preText = preprint.latexPreview.sections.flatMap((s) => s.paragraphs).join("\n");
  assert.doesNotMatch(preText, /\(gaia_dr4\)/);
  assert.match(preText, /\(Gaia Collaboration 2026\)/);
  const preCitations = preprint.latexPreview.sections.flatMap((s) =>
    s.blocks.flatMap((blk) =>
      blk.type === "paragraph"
        ? blk.nodes.filter((n) => n.type === "citation")
        : []
    )
  );
  assert.ok(
    preCitations.some((c) => c.items.some((i) => i.href === "#ref-gaia_dr4")),
    "Expected clickable #ref-gaia_dr4 citation node in RNAAS preprint"
  );
});

test("Open Science sitemap, RSS 2.0 feed, and XML escaping enforce canonical URLs and strict validity", () => {
  assert.equal(
    escapeXml('A & B <tag attr="1"> \'ok\'\u0000\u0007'),
    "A &amp; B &lt;tag attr=&quot;1&quot;&gt; &apos;ok&apos;"
  );

  const entries = buildSitemapEntries();
  const urls = entries.map((e) => e.url);
  assert.equal(new Set(urls).size, urls.length, "Expected deduplicated sitemap URLs");
  for (const url of urls) {
    assert.ok(url.startsWith(`${SITE_URL}/`), `Expected canonical URL, got ${url}`);
  }
  assert.ok(urls.includes(`${SITE_URL}/`));
  assert.ok(urls.includes(`${SITE_URL}/publications/companion-catalog-audit`));
  assert.ok(urls.includes(`${SITE_URL}/publications/companion-validation-report`));
  assert.ok(urls.includes(`${SITE_URL}/publications/companion-prior-work-audit`));
  assert.ok(urls.includes(`${SITE_URL}/publications/gaia-dr4-orbit-candidates-rnaas`));
  assert.ok(urls.includes(`${SITE_URL}/research/academic-scholarly-papers-2026-12-13`));
  assert.ok(urls.includes(`${SITE_URL}/catalog/compare`));
  assert.ok(urls.includes(`${SITE_URL}/planner`));

  const starUrls = urls.filter((u) => u.startsWith(`${SITE_URL}/star/`));
  assert.equal(starUrls.length, 48, "Expected all 48 /star/[source_id] dossiers in sitemap");
  const paperUrls = urls.filter((u) => u.startsWith(`${SITE_URL}/papers/`));
  assert.ok(paperUrls.length > 0, "Expected /papers/[...slug] documents in sitemap");

  const rss = buildResearchFeedXml();
  assert.ok(rss.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(rss.includes('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">'));
  assert.ok(
    rss.includes(
      `<atom:link href="${SITE_URL}/research/feed.xml" rel="self" type="application/rss+xml" />`
    )
  );
  assert.ok(rss.includes(`${SITE_URL}/research/academic-scholarly-papers-2026-12-13`));
  for (const slug of COMPANION_REPORT_SLUGS) {
    assert.ok(
      rss.includes(`${SITE_URL}/publications/${slug}`),
      `Expected companion report ${slug} in RSS feed`
    );
  }
  // Confirm zero unescaped bare ampersands in XML.
  assert.doesNotMatch(
    rss,
    /&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/,
    "Found unescaped ampersand in RSS XML"
  );
  assert.ok(rss.trimEnd().endsWith("</rss>"));
});

test("loadComparisonCandidates resolves source_id and BH designations, deduplicates, and caps at 4", () => {
  assert.equal(MAX_COMPARISON_CANDIDATES, 4);

  // Mix designation, lowercase designation, source_id, duplicate, and unknown token.
  const mixed = loadComparisonCandidates([
    "BH-039",
    "2019208922116329856", // duplicate of BH-039
    "bh-048",
    "1864682733293254016", // BH-023
    "NONEXISTENT-999",
  ]);
  assert.equal(mixed.selectable.length, 48);
  assert.equal(mixed.candidates.length, 3);
  assert.equal(mixed.truncated, false);
  assert.deepEqual(mixed.unmatchedIds, ["NONEXISTENT-999"]);
  assert.deepEqual(
    mixed.candidates.map((c) => c.source_id),
    ["2019208922116329856", "2572477297664367360", "1864682733293254016"]
  );

  // Verify joined live catalog + verification + RV modes + scholarly review data.
  const bh039 = mixed.candidates[0];
  assert.equal(bh039.designation, "BH-039");
  assert.equal(bh039.star_href, "/star/2019208922116329856");
  assert.equal(bh039.qualification.status, "BLOCKED");
  assert.equal(bh039.qualification.validation_status, "PASS");
  assert.equal(bh039.rv_modes.status, "scored");
  assert.ok(bh039.rv_modes.n_modes > 0);
  assert.equal(bh039.verification.checks.length, 10);
  assert.equal(bh039.scholarly.available, true);
  assert.equal(bh039.scholarly.prior_status, "KNOWN_ORBIT");
  assert.equal(bh039.scholarly.ready_for_author_review, false);

  const bh048 = mixed.candidates[1];
  assert.equal(bh048.designation, "BH-048");
  assert.equal(bh048.scholarly.available, true);
  assert.equal(bh048.scholarly.prior_status, "PRIOR_OBSERVATION");
  assert.equal(bh048.scholarly.novelty_status, "UNRESOLVED");

  // Cap at 4 when 5 distinct candidates are requested.
  const fiveIds = mixed.selectable.slice(0, 5).map((s) => s.source_id);
  const capped = loadComparisonCandidates(fiveIds);
  assert.equal(capped.candidates.length, 4);
  assert.equal(capped.truncated, true);
  assert.deepEqual(
    capped.candidates.map((c) => c.source_id),
    fiveIds.slice(0, 4)
  );
});

test("SSR url-state parsers validate searchParams cleanly without client directive", () => {
  const urlStatePath = path.join(process.cwd(), "src", "lib", "url-state.ts");
  const source = fs.readFileSync(urlStatePath, "utf8");
  assert.doesNotMatch(
    source,
    /^\s*["']use client["']/,
    "src/lib/url-state.ts must not contain a 'use client' directive"
  );

  const require = createRequire(import.meta.url);
  const ts = require("typescript");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      strict: true,
    },
  });
  const mod = { exports: {} };
  const loader = new Function("module", "exports", transpiled.outputText);
  loader(mod, mod.exports);
  const urlState = mod.exports;

  // SSR-safe guards when window is undefined
  assert.equal(urlState.readUrlParams(), null);
  assert.doesNotThrow(() => urlState.syncUrlParams({ tier: "GOLD" }));

  // Record conversion (strings, arrays, undefined)
  const converted = urlState.searchParamsRecordToUrlParams({
    tier: "gold",
    fig: ["mass-period", "sky-map"],
    ignored: undefined,
  });
  assert.equal(converted.get("tier"), "gold");
  assert.equal(converted.get("fig"), "mass-period");
  assert.equal(converted.get("ignored"), null);
  assert.equal(urlState.searchParamsRecordToUrlParams(undefined).toString(), "");

  // Catalog figure + discovery explorer filters
  assert.equal(
    urlState.parseCatalogFigureParam(
      urlState.searchParamsRecordToUrlParams({ fig: "mass-period" })
    ),
    "mass-period"
  );
  assert.equal(
    urlState.parseCatalogFigureParam(
      urlState.searchParamsRecordToUrlParams({ fig: "invalid" })
    ),
    "period-ecc"
  );
  assert.deepEqual(
    urlState.parseDiscoveryFilters(
      urlState.searchParamsRecordToUrlParams({
        tier: "gold",
        mode: "joint",
        niche: "hunt_dark",
        class: "BH_CANDIDATE",
        ver: "pass",
        q: "BH-039",
        sort: "m2",
        dir: "asc",
      }),
      {
        validModes: ["ALL", "joint", "astrometric"],
        validNiches: ["ALL", "hunt_dark"],
        validClasses: ["ALL", "BH_CANDIDATE"],
      }
    ),
    {
      tier: "GOLD",
      mode: "joint",
      niche: "hunt_dark",
      classification: "BH_CANDIDATE",
      ver: "PASS",
      q: "BH-039",
      sort: "m2",
      dir: "asc",
    }
  );

  // Verification, velocity, and scholarly filters
  assert.deepEqual(
    urlState.parseVerificationFilters(
      urlState.searchParamsRecordToUrlParams({
        q: "25724",
        verdict: "fail",
        qual: "blocked",
      })
    ),
    { q: "25724", verdict: "FAIL", qual: "BLOCKED" }
  );
  assert.deepEqual(
    urlState.parseVelocityFilters(
      urlState.searchParamsRecordToUrlParams({
        q: "BH",
        ambiguity: "ambiguous",
        modes: "multi",
      })
    ),
    { q: "BH", ambiguity: "AMBIGUOUS", modes: "MULTI" }
  );
  assert.deepEqual(
    urlState.parseScholarlyFilters(
      urlState.searchParamsRecordToUrlParams({
        q: "BH-039",
        prior: "KNOWN_ORBIT",
        novelty: "INVALID",
        claim: "recovery",
      }),
      {
        validPriors: ["ALL", "KNOWN_ORBIT", "NO_MATCH_IN_SCOPE"],
        validNovelties: ["ALL", "PRIOR_ORBIT_FOUND", "UNRESOLVED"],
        validClaims: ["ALL", "recovery", "new_orbit"],
      }
    ),
    {
      q: "BH-039",
      prior: "KNOWN_ORBIT",
      novelty: "ALL",
      claim: "recovery",
    }
  );

  // Research feed (canonical + short alias) and papers browser (canonical + alias + bool)
  const kinds = [
    "Discovery release",
    "Methods & validation",
    "Negative result & audit",
    "Research strategy",
  ];
  assert.deepEqual(
    urlState.parseResearchFilters(
      urlState.searchParamsRecordToUrlParams({ kind: "release", q: "dr4" }),
      kinds
    ),
    { kind: "Discovery release", q: "dr4" }
  );
  assert.deepEqual(
    urlState.parseResearchFilters(
      urlState.searchParamsRecordToUrlParams({ kind: "Methods & validation" }),
      kinds
    ),
    { kind: "Methods & validation", q: "" }
  );
  assert.deepEqual(
    urlState.parsePapersFilters(
      urlState.searchParamsRecordToUrlParams({ cat: "reports", q: "audit", sub: "1" })
    ),
    { cat: "run", q: "audit", sub: true }
  );
  assert.deepEqual(
    urlState.parsePapersFilters(
      urlState.searchParamsRecordToUrlParams({ cat: "draft", sub: "0" })
    ),
    { cat: "draft", q: "", sub: false }
  );

  // Follow-up planner filters (canonical + aliases + invalid fallback)
  assert.deepEqual(
    urlState.parsePlannerFilters(
      urlState.searchParamsRecordToUrlParams({
        focus: "dark",
        hemi: "north",
        mag: "11",
        q: "BH-025",
        sort: "k1",
      })
    ),
    { focus: "DARK", hemi: "NORTH", mag: "G11", q: "BH-025", sort: "k1" }
  );
  assert.deepEqual(
    urlState.parsePlannerFilters(
      urlState.searchParamsRecordToUrlParams({
        focus: "10/10",
        hemi: "southern",
        mag: "g13",
        sort: "verdict",
      })
    ),
    { focus: "PASS10", hemi: "SOUTH", mag: "G13", q: "", sort: "verification" }
  );
  assert.deepEqual(
    urlState.parsePlannerFilters(
      urlState.searchParamsRecordToUrlParams({
        focus: "bogus",
        hemi: "mars",
        mag: "99",
        sort: "unknown",
      })
    ),
    urlState.DEFAULT_PLANNER_FILTERS
  );
});

test("observing ephemeris calculates exact quadrature epochs, sigma_t, K1, sexagesimal coords, and astrometric degeneracy honesty", () => {
  // Exact Gaia DR4 J2017.5 zero-point and deterministic BJD <-> UTC formatting.
  assert.equal(GAIA_DR4_EPOCH_BJD, 2455197.5 + 7.5 * 365.25);
  assert.equal(GAIA_DR4_EPOCH_BJD, 2457936.875);
  const refBjd = dateToBjd("2026-12-15T12:00:00Z");
  assert.equal(refBjd, 2461390.0);
  assert.equal(formatBjdUtc(refBjd), "2026-12-15 12:00 UTC");
  assert.equal(formatBjdUtc(GAIA_DR4_EPOCH_BJD), "2017-07-02 09:00 UTC");

  // Sexagesimal RA/Dec formatting including rollover boundaries.
  assert.equal(formatRaSexagesimal(0), "00:00:00.00");
  assert.equal(formatRaSexagesimal(180), "12:00:00.00");
  assert.equal(formatRaSexagesimal(291.67214440693573), "19:26:41.31");
  assert.equal(formatRaSexagesimal(359.999999), "00:00:00.00");
  assert.equal(formatDecSexagesimal(0), "+00:00:00.0");
  assert.equal(formatDecSexagesimal(-0.000001), "+00:00:00.0");
  assert.equal(formatDecSexagesimal(-23.580356463756974), "-23:34:49.3");
  assert.equal(formatDecSexagesimal(89.99999), "+90:00:00.0");

  // Hemisphere & ground-based observatory visibility helpers.
  assert.equal(classifyHemisphere(30), "Northern");
  assert.equal(classifyHemisphere(25), "Equatorial");
  assert.equal(classifyHemisphere(-25), "Equatorial");
  assert.equal(classifyHemisphere(-30), "Southern");
  assert.deepEqual(getObservatoryAccess(0), {
    hemisphere: "Equatorial",
    northAccessible: true,
    southAccessible: true,
    label: "North & South",
  });
  assert.equal(getObservatoryAccess(40).northAccessible, true);
  assert.equal(getObservatoryAccess(40).southAccessible, false);
  assert.equal(getObservatoryAccess(-40).northAccessible, false);
  assert.equal(getObservatoryAccess(-40).southAccessible, true);

  // Exact analytical quadrature test for eccentric orbit (e = 0.5, omega = 90 deg, P = 100 d).
  // nu_max = -90 deg = 270 deg -> E = atan2(-sqrt(0.75), 0.5) = -60 deg = -pi/3
  // M_max = (-pi/3 - 0.5 * (-sqrt(0.75))) mod 2pi = 2pi - pi/3 + sqrt(3)/4
  const eTest = 0.5;
  const omegaDeg = 90;
  const nuMaxRad = ((-omegaDeg * Math.PI) / 180 + 2 * Math.PI) % (2 * Math.PI);
  const nuMinRad = ((180 - omegaDeg) * Math.PI) / 180;
  const expectedMMax = 2 * Math.PI - Math.PI / 3 + Math.sqrt(3) / 4;
  const expectedMMin = Math.PI / 3 - Math.sqrt(3) / 4;
  assert.ok(
    Math.abs(trueAnomalyToMeanAnomaly(nuMaxRad, eTest) - expectedMMax) < 1e-12
  );
  assert.ok(
    Math.abs(trueAnomalyToMeanAnomaly(nuMinRad, eTest) - expectedMMin) < 1e-12
  );

  // Propagate from T_p = 10 d after J2017.5 over exact cycle count n = 10.
  const tpBjd = GAIA_DR4_EPOCH_BJD + 10.0;
  const testRefBjd = tpBjd + 1000.0; // exact start of cycle n = 10
  const syntheticJoint = {
    mode: "joint",
    period: 100.0,
    period_error: 0.05,
    eccentricity: eTest,
    t_periastron: 10.0,
    t_periastron_error: 0.3,
    arg_periastron: omegaDeg,
    inclination: 60.0,
    semi_major_axis: 2.0,
    parallax: 4.0,
    semi_amplitude_kms: 15.0,
    gamma_kms: -12.5,
    metadata: { ra: 180.0, dec: 10.0, phot_g_mean_mag: 9.2 },
  };
  const jointEphem = computeObservingEphemeris(syntheticJoint, testRefBjd);
  assert.equal(jointEphem.isValid, true);
  assert.equal(jointEphem.hasOmegaDegeneracy, false);
  assert.equal(jointEphem.degeneracyNote, null);
  assert.equal(jointEphem.rvAmplitude.isPredictedFromPhotocenter, false);
  assert.equal(jointEphem.rvAmplitude.k1Kms, 15.0);
  assert.equal(jointEphem.rvAmplitude.peakToPeakKms, 30.0);

  // Next periastron should be right at testRefBjd (n = 10).
  assert.equal(jointEphem.nextPeriastron.cycleCount, 10);
  assert.ok(Math.abs(jointEphem.nextPeriastron.bjd - testRefBjd) < 1e-10);
  assert.ok(
    Math.abs(
      jointEphem.nextPeriastron.sigmaDays - Math.hypot(0.3, 10 * 0.05)
    ) < 1e-12
  );
  assert.ok(
    Math.abs(propagateEpochSigma(10, 0.3, 0.05) - Math.hypot(0.3, 0.5)) < 1e-12
  );

  // Next quadratures sorted chronologically: RV minimum (M_min ~ 0.614 rad) precedes RV maximum (M_max ~ 5.669 rad).
  assert.equal(jointEphem.nextQuadratures[0].kind, "rv_min");
  assert.equal(jointEphem.nextQuadratures[0].label, "RV minimum");
  assert.equal(jointEphem.nextQuadratures[1].kind, "rv_max");
  assert.equal(jointEphem.nextQuadratures[1].label, "RV maximum");
  assert.ok(
    Math.abs(
      jointEphem.nextQuadratures[0].bjd -
        (tpBjd + 100.0 * (10 + expectedMMin / (2 * Math.PI)))
    ) < 1e-10
  );
  assert.ok(
    Math.abs(
      jointEphem.nextQuadratures[1].bjd -
        (tpBjd + 100.0 * (10 + expectedMMax / (2 * Math.PI)))
    ) < 1e-10
  );

  // Pure astrometry / triple fits MUST use Quadrature A/B labels + ω+180° degeneracy caveat + photocenter K1.
  for (const mode of ["astro", "triple"]) {
    const astroEphem = computeObservingEphemeris(
      { ...syntheticJoint, mode, semi_amplitude_kms: null },
      testRefBjd
    );
    assert.equal(astroEphem.hasOmegaDegeneracy, true);
    assert.equal(astroEphem.degeneracyNote, ASTROMETRIC_DEGENERACY_NOTE);
    assert.equal(astroEphem.rvAmplitude.isPredictedFromPhotocenter, true);
    const labels = astroEphem.nextQuadratures.map((q) => q.label).sort();
    assert.deepEqual(labels, ["Quadrature A", "Quadrature B"]);
    const expectedK1 =
      (AU_PER_DAY_TO_KM_S * (2 * Math.PI * (2.0 / 4.0)) * Math.sin(Math.PI / 3)) /
      (100.0 * Math.sqrt(1 - eTest * eTest));
    assert.ok(Math.abs(astroEphem.rvAmplitude.k1Kms - expectedK1) < 1e-10);
    assert.ok(
      Math.abs(astroEphem.rvAmplitude.peakToPeakKms - 2 * expectedK1) < 1e-10
    );
  }

  // Verify photocenter K1 formula matches real joint fits in discoveries.json and all 48 candidates compute cleanly.
  const catalog = loadLiveCatalog();
  assert.equal(catalog.discoveries.length, 48);
  for (const d of catalog.discoveries) {
    const ep = computeObservingEphemeris(d, refBjd);
    assert.equal(ep.isValid, true, `Expected valid ephemeris for ${d.source_id}`);
    assert.ok(ep.nextPeriastron.bjd >= refBjd);
    assert.ok(ep.nextQuadratures[0].bjd >= refBjd);
    assert.ok(ep.nextQuadratures[0].bjd <= ep.nextQuadratures[1].bjd);
    if (d.mode === "joint" && typeof d.semi_amplitude_kms === "number") {
      const predicted = predictPhotocenterK1({
        semiMajorAxisMas: d.semi_major_axis,
        parallaxMas: d.parallax,
        periodDays: d.period,
        eccentricity: d.eccentricity,
        inclinationDeg: d.inclination,
      });
      assert.ok(
        Math.abs(predicted - d.semi_amplitude_kms) < 1e-6,
        `Predicted photocenter K1 mismatch for ${d.designation}: ${predicted} vs ${d.semi_amplitude_kms}`
      );
    }
  }

  // Verify observing-list CSV preserves exact 64-bit string source_id and flags.
  const csv = buildObservingListCsv([
    {
      designation: "BH-025",
      sourceId: "2259369440143024128",
      simbadId: "HD 123,456",
      raSexagesimal: "19:26:41.31",
      decSexagesimal: "+67:12:34.5",
      raDeg: 291.672144,
      decDeg: 67.209583,
      hemisphere: "Northern",
      gMag: 13.585,
      mode: "triple",
      classification: "dark_compact_candidate",
      periodDays: 250.12345,
      periodErrorDays: 0.12,
      eccentricity: 0.3456,
      k1Kms: 12.345,
      peakToPeakKms: 24.69,
      isPredictedFromPhotocenter: true,
      nextQuadratureLabel: "Quadrature A",
      nextQuadratureUtc: "2027-01-10 08:15 UTC",
      nextQuadratureBjd: 2461415.8438,
      nextQuadratureSigmaDays: 1.45,
      nextQuadratureCycleCount: 14,
      hasOmegaDegeneracy: true,
      nextPeriastronUtc: "2027-02-05 14:00 UTC",
      nextPeriastronBjd: 2461442.0833,
      nssStatus: "No orbit in checked tables",
      priorStatus: "No prior match",
      verificationVerdict: "PASS",
      verificationPassed: 10,
      verificationTested: 10,
    },
  ]);
  assert.ok(csv.includes("2259369440143024128"));
  assert.ok(csv.includes('"HD 123,456"'));
  assert.ok(csv.includes("photocenter_lower_bound"));
  assert.ok(csv.includes("omega_plus_180_pending_rv"));
});

test("root Open-Science release metadata files exist, parse cleanly, and contain zero placeholder ORCID or attribution leaks", () => {
  const citationPath = path.join(REPO_ROOT, "CITATION.cff");
  const zenodoPath = path.join(REPO_ROOT, ".zenodo.json");
  const cocPath = path.join(REPO_ROOT, "CODE_OF_CONDUCT.md");
  const changelogPath = path.join(REPO_ROOT, "CHANGELOG.md");

  for (const fp of [citationPath, zenodoPath, cocPath, changelogPath]) {
    assert.ok(fs.existsSync(fp), `Missing root Open-Science metadata file: ${fp}`);
  }

  const citationText = fs.readFileSync(citationPath, "utf8");
  assert.match(citationText, /^cff-version:\s*1\.2\.0/m);
  assert.match(citationText, /title:\s*"Starbuster"/);
  assert.match(citationText, /family-names:\s*"Sigurdsson"/);
  assert.match(citationText, /given-names:\s*"Oddur"/);
  assert.match(citationText, /affiliation:\s*"Serre AI"/);
  assert.match(citationText, /license:\s*MIT/);
  assert.match(citationText, /https:\/\/github\.com\/oddurs\/starbuster/);
  assert.match(citationText, /https:\/\/starbuster\.oddurs\.com/);
  assert.doesNotMatch(citationText, /orcid/i, "No empty or placeholder ORCID fields");

  const zenodo = JSON.parse(fs.readFileSync(zenodoPath, "utf8"));
  assert.equal(zenodo.upload_type, "software");
  assert.equal(zenodo.access_right, "open");
  assert.equal(zenodo.license, "MIT");
  assert.equal(zenodo.version, "0.1.0");
  assert.equal(zenodo.creators[0].affiliation, "Serre AI");

  const cocText = fs.readFileSync(cocPath, "utf8");
  assert.match(cocText, /Contributor Covenant/);
  assert.doesNotMatch(cocText, /\[INSERT/i);

  const changelogText = fs.readFileSync(changelogPath, "utf8");
  assert.match(changelogText, /## \[0\.1\.0\]/);
});

test("the build reads fonts from the repository", () => {
  const appDir = path.join(REPO_ROOT, "web", "src", "app");
  const layout = fs.readFileSync(path.join(appDir, "layout.tsx"), "utf8");
  assert.doesNotMatch(layout, /next\/font\/google/);
  const files = [...layout.matchAll(/src: "(\.\/fonts\/[^"]+)"/g)].map((match) => match[1]);
  assert.equal(files.length, 3);
  for (const file of files) {
    assert.equal(fs.readFileSync(path.join(appDir, file)).subarray(0, 4).toString("latin1"), "wOF2");
  }
});

test("reports show only tracked figures from their run folder", () => {
  assert.equal(
    figureHref("results/deep-2026-12-12/predictions.svg"),
    "/api/figures/results/deep-2026-12-12/predictions.svg"
  );
  for (const bad of ["results/../secret.svg", "results/x/../../a.svg", "docs/a/b.svg", "results/a/b.html"]) {
    assert.equal(figureHref(bad), null, bad);
  }
  const root = path.resolve(import.meta.dirname, "../..");
  for (const run of fs.readdirSync(path.join(root, "results"))) {
    const report = path.join(root, "results", run, "README.md");
    if (!fs.existsSync(report)) continue;
    for (const [, target] of fs.readFileSync(report, "utf8").matchAll(/^!\[[^\]]+\]\(([^)\s]+)\)$/gm)) {
      assert.ok(figureHref(`results/${run}/${target}`), `${run}/${target} is not a figure path`);
      assert.ok(fs.existsSync(path.join(root, "results", run, target)), `${run}/${target} is missing`);
    }
  }
});

test("a wrapped list item stays one item", () => {
  const lines = ["1. **First** goes", "   on here.", "2. Second is", "   -0.97 long.", "", "3. Third", "", "After."];
  assert.deepEqual(collectListItems(lines, 0, /^\d+\.\s+/), {
    items: ["**First** goes on here.", "Second is -0.97 long.", "Third"],
    next: 6,
  });
  assert.deepEqual(collectListItems(["- a", "Text"], 0, /^[-*]\s+/), { items: ["a"], next: 1 });
});
