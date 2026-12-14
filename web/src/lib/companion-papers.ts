import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  memoizeBySignature,
  memoizeRegularFile,
  validateRegularFileInDir,
} from "./cache";
import {
  resolveRepoRoot,
  slugifyHeading,
  type DocumentHeading,
} from "./documents";

export type CompanionReportId = "catalog" | "validation" | "prior-work";

export type CompanionReportSlug =
  | "companion-catalog-audit"
  | "companion-validation-report"
  | "companion-prior-work-audit";

export const COMPANION_REPORT_SLUGS: readonly CompanionReportSlug[] = [
  "companion-catalog-audit",
  "companion-validation-report",
  "companion-prior-work-audit",
] as const;

export interface CompanionAuthor {
  name: string;
  affiliation: string;
}

export interface CompanionBundleFileRef {
  relPath: string;
  filename: string;
  byteSize: number;
  sha256: string;
  contentType: string;
  inlineHref: string;
  downloadHref: string;
}

export interface CompanionBundleArtifact {
  id: string;
  label: string;
  format: string;
  description: string;
  relPath: string;
  filename: string;
  byteSize: number;
  sha256: string;
  inlineHref: string | null;
  downloadHref: string;
}

export interface CompanionFigure {
  id: string;
  title: string;
  cohort: string;
  caption: string;
  widthInches: number;
  heightInches: number;
  usedInReportSlugs: CompanionReportSlug[];
  inputs: Array<{ file: string; sha256: string }>;
  formats: {
    svg: CompanionBundleFileRef;
    pdf: CompanionBundleFileRef;
    png: CompanionBundleFileRef;
    json: CompanionBundleFileRef;
  };
}

export interface CompanionReportSection {
  id: string;
  heading: string;
  level: 2 | 3;
  starred: boolean;
  paragraphs: string[];
}

export interface CompanionReportTable {
  id: string;
  caption: string;
  columns: string[];
  rows: string[][];
}

export interface CompanionClaimSummary {
  id: string;
  statement: string;
  evidenceCount: number;
  sourceFiles: string[];
  samplePointers: string[];
}

export interface CompanionClaimLedgerSummary {
  schemaVersion: number;
  commit: string;
  claimCount: number;
  evidenceValueCount: number;
  sourceFiles: Array<{
    file: string;
    sha256: string;
    pointerCount: number;
  }>;
  claims: CompanionClaimSummary[];
}

export interface CompanionOpentexConfig {
  documentClass: string | null;
  paper: string | null;
  font: string | null;
  fontSize: number | null;
  bibliographyStyle: string | null;
  bibliographyEngine: string | null;
  title: string | null;
  author: string | null;
  subject: string | null;
}

export interface CompanionBuildVerification {
  completedWith: string;
  unresolvedCitationsOrReferences: number;
  overfullBoxes: number;
  pdfSha256: string;
}

export interface CompanionReportPublication {
  track: "companion-report";
  id: CompanionReportId;
  slug: CompanionReportSlug;
  href: string;
  title: string;
  shortTitle: string;
  subtitle: string | null;
  date: string;
  authors: CompanionAuthor[];
  status: "unsubmitted";
  statusLabel: string;
  isUnsubmitted: true;
  pageCount: number;
  opentexUrl: string;
  opentexProjectId: string;
  opentexConfig: CompanionOpentexConfig;
  buildVerification: CompanionBuildVerification;
  pdf: CompanionBundleFileRef;
  sourceZip: CompanionBundleFileRef;
  texRelPath: string;
  texHref: string;
  bibRelPath: string;
  bibHref: string;
  claimsRelPath: string;
  claimsHref: string;
  abstractText: string;
  sections: CompanionReportSection[];
  tables: CompanionReportTable[];
  headings: DocumentHeading[];
  figureIds: string[];
  figures: CompanionFigure[];
  latexContent: string;
  referencesBibtex: string;
  referenceCount: number;
  bibtexCitation: string;
  claimLedgerSummary: CompanionClaimLedgerSummary;
  artifacts: CompanionBundleArtifact[];
  wordCount: number;
  readMinutes: number;
}

export interface CompanionBundleFraming {
  status: "unsubmitted";
  cohortScreened: number;
  primaryPasses: number;
  confirmedNewDiscoveries: number;
  qualifiedDrafts: number;
  readyForAuthorReview: number;
  sharedEvidenceNote: string;
  auditScopeNote: string;
}

export interface CompanionPaperBundle {
  schemaVersion: 1;
  bundleRelDir: string;
  date: string;
  status: "unsubmitted";
  statusLabel: string;
  isUnsubmitted: true;
  author: CompanionAuthor;
  framing: CompanionBundleFraming;
  sourceSnapshotCommit: string | null;
  totals: {
    reports: number;
    figures: number;
    claims: number;
    evidenceValues: number;
    sealedFiles: number;
  };
  reports: CompanionReportPublication[];
  figures: CompanionFigure[];
  dogfoodReport: {
    relPath: string;
    title: string;
    opentexUrl: string;
    inlineHref: string;
    downloadHref: string;
  } | null;
}

interface BundleManifest {
  schema_version: 1;
  author: string;
  affiliation: string;
  status: "unsubmitted";
  files: Record<string, string>;
}

interface PdfsManifest {
  author: string;
  affiliation: string;
  status: string;
  papers: Record<
    string,
    {
      pdf_sha256: string;
      completed_with: string;
      unresolved_citations_or_references: number;
      overfull_boxes: number;
    }
  >;
}

interface FiguresManifest {
  source_snapshot?: string;
  command?: string;
  png_dpi?: number;
  figures: Record<
    string,
    {
      cohort: string;
      caption: string;
      width_inches: number;
      height_inches: number;
      inputs: Record<string, string>;
      files: Record<string, string>;
    }
  >;
}

interface RawClaimsLedger {
  schema_version: number;
  commit: string;
  manuscript: string;
  claims: Array<{
    id: string;
    statement: string;
    evidence: Array<{
      file: string;
      sha256: string;
      pointer: string;
      value: unknown;
    }>;
  }>;
}

interface ReportSpec {
  id: CompanionReportId;
  slug: CompanionReportSlug;
  shortTitle: string;
  pageCount: number;
  pdfRelPath: string;
  zipRelPath: string;
  opentexUrl: string;
  opentexProjectId: string;
  bibKey: string;
}

const REPORT_SPECS: readonly ReportSpec[] = [
  {
    id: "catalog",
    slug: "companion-catalog-audit",
    shortTitle: "Catalog audit",
    pageCount: 6,
    pdfRelPath: "pdfs/stjarna-catalog.pdf",
    zipRelPath: "exports/stjarna-catalog-source.zip",
    opentexUrl: "https://opentex.org/app/doc/proj-831253b4-e",
    opentexProjectId: "proj-831253b4-e",
    bibKey: "sigurdsson2026_stjarna_catalog_audit",
  },
  {
    id: "validation",
    slug: "companion-validation-report",
    shortTitle: "Methods & validation",
    pageCount: 8,
    pdfRelPath: "pdfs/stjarna-validation.pdf",
    zipRelPath: "exports/stjarna-validation-source.zip",
    opentexUrl: "https://opentex.org/app/doc/proj-75baf994-e",
    opentexProjectId: "proj-75baf994-e",
    bibKey: "sigurdsson2026_stjarna_validation",
  },
  {
    id: "prior-work",
    slug: "companion-prior-work-audit",
    shortTitle: "Prior-work audit",
    pageCount: 8,
    pdfRelPath: "pdfs/stjarna-prior-work.pdf",
    zipRelPath: "exports/stjarna-prior-work-source.zip",
    opentexUrl: "https://opentex.org/app/doc/proj-80c85a5f-2",
    opentexProjectId: "proj-80c85a5f-2",
    bibKey: "sigurdsson2026_stjarna_prior_work",
  },
] as const;

const FIGURE_ORDER = [
  "screening",
  "prior-overlap",
  "calibration",
  "rv-modes",
  "residuals",
  "eclipse",
  "checks",
] as const;

const FIGURE_TITLES: Record<string, string> = {
  screening: "Primary screening and decision-layer outcomes (167 sources)",
  "prior-overlap": "Prior-orbit membership across three Gaia catalog tables",
  calibration: "Primary null calibration and injection recovery grid",
  "rv-modes": "Radial-velocity period recovery across competing modes",
  residuals: "Historical primary and residual scan-angle alert experiment",
  eclipse: "Held-out eclipse-motion RMS comparisons across five models",
  checks: "Ten-pillar verification state matrix across 48 primary passes",
};

const CONTENT_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".zip": "application/zip",
  ".tex": "text/plain; charset=utf-8",
  ".bib": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".toml": "text/plain; charset=utf-8",
  ".patch": "text/plain; charset=utf-8",
  ".mjs": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".gz": "application/gzip",
};

const SHA256_RE = /^[0-9a-f]{64}$/;

export function resolvePaperBundleDir(bundleDirOverride?: string): string {
  if (bundleDirOverride) return path.resolve(bundleDirOverride);
  return path.join(resolveRepoRoot(), "papers", "opentex-2026-12-13");
}

function sha256Buffer(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function isSafeBundleRelativePath(relPath: string): boolean {
  if (
    !relPath ||
    relPath.includes("\0") ||
    relPath.includes("\\") ||
    relPath.startsWith("/") ||
    relPath.endsWith("/")
  ) {
    return false;
  }
  const segments = relPath.split("/");
  return segments.every(
    (seg) =>
      seg.length > 0 &&
      seg !== "." &&
      seg !== ".." &&
      !seg.startsWith(".")
  );
}

function bundleHref(relPath: string, inline = false): string {
  const encoded = relPath
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return inline
    ? `/api/paper-bundle/${encoded}?inline=1`
    : `/api/paper-bundle/${encoded}`;
}

export function readVerifiedBundleManifest(
  bundleDirOverride?: string
): { manifest: BundleManifest; signature: string } | null {
  const bundleDir = resolvePaperBundleDir(bundleDirOverride);
  const loaded = memoizeRegularFile<BundleManifest | null>(
    bundleDir,
    "bundle-manifest.json",
    "paper-bundle-manifest",
    (absPath) => {
      try {
        const parsed = JSON.parse(
          fs.readFileSync(absPath, "utf8")
        ) as Partial<BundleManifest>;
        if (
          parsed?.schema_version !== 1 ||
          parsed.status !== "unsubmitted" ||
          typeof parsed.author !== "string" ||
          !parsed.author.trim() ||
          typeof parsed.affiliation !== "string" ||
          !parsed.affiliation.trim() ||
          !parsed.files ||
          typeof parsed.files !== "object" ||
          Array.isArray(parsed.files)
        ) {
          return null;
        }
        const entries = Object.entries(parsed.files);
        if (entries.length === 0) return null;
        for (const [rel, hash] of entries) {
          if (
            typeof rel !== "string" ||
            !rel ||
            rel.includes("..") ||
            rel.includes("\\") ||
            rel.startsWith("/") ||
            typeof hash !== "string" ||
            !SHA256_RE.test(hash)
          ) {
            return null;
          }
        }
        return parsed as BundleManifest;
      } catch (error) {
        if (error instanceof SyntaxError) return null;
        if (error instanceof Error && "code" in error) return null;
        throw error;
      }
    }
  );
  if (!loaded.ok || !loaded.value) return null;
  return { manifest: loaded.value, signature: loaded.signature };
}

export type PaperBundleAssetResult =
  | {
      ok: true;
      relPath: string;
      filename: string;
      bytes: Buffer;
      byteSize: number;
      sha256: string;
      contentType: string;
      isSvg: boolean;
    }
  | {
      ok: false;
      status: 400 | 404 | 500;
      error: string;
    };

/**
 * Fail-closed reader for any file inside papers/opentex-2026-12-13/.
 * Blocks traversal, dotfiles, symlinks, unknown extensions, unlisted paths,
 * and SHA-256 mismatches against bundle-manifest.json.
 */
export function resolvePaperBundleAsset(
  relPath: string,
  bundleDirOverride?: string
): PaperBundleAssetResult {
  if (!isSafeBundleRelativePath(relPath)) {
    return {
      ok: false,
      status: 400,
      error: "Invalid paper bundle path.",
    };
  }

  const ext = path.posix.extname(relPath).toLowerCase();
  const contentType = CONTENT_TYPES[ext];
  if (!contentType) {
    return {
      ok: false,
      status: 404,
      error: "Requested paper bundle file type is not served.",
    };
  }

  const bundleDir = resolvePaperBundleDir(bundleDirOverride);
  const manifestResult = readVerifiedBundleManifest(bundleDir);
  if (!manifestResult) {
    return {
      ok: false,
      status: 404,
      error: "Paper bundle manifest is missing or failed validation.",
    };
  }

  const { manifest } = manifestResult;
  if (!Object.prototype.hasOwnProperty.call(manifest.files, relPath)) {
    return {
      ok: false,
      status: 404,
      error: "Requested file is not listed in the sealed paper bundle.",
    };
  }

  const expectedSha = manifest.files[relPath];
  const checked = validateRegularFileInDir(bundleDir, relPath);
  if (!checked.ok) {
    return checked.error === "missing"
      ? { ok: false, status: 404, error: "Paper bundle file not found." }
      : {
          ok: false,
          status: 400,
          error: "Paper bundle path failed regular-file verification.",
        };
  }

  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(checked.absPath);
  } catch {
    return {
      ok: false,
      status: 500,
      error: "Paper bundle file could not be read.",
    };
  }

  const actualSha = sha256Buffer(bytes);
  if (actualSha !== expectedSha) {
    return {
      ok: false,
      status: 500,
      error: "Paper bundle file failed SHA-256 integrity verification.",
    };
  }

  return {
    ok: true,
    relPath,
    filename: path.posix.basename(relPath),
    bytes,
    byteSize: bytes.byteLength,
    sha256: expectedSha,
    contentType,
    isSvg: ext === ".svg",
  };
}

function parseOpentexToml(raw: string): CompanionOpentexConfig {
  let section = "";
  const values: Record<string, string> = {};
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const secMatch = line.match(/^\[([A-Za-z0-9_.-]+)\]$/);
    if (secMatch) {
      section = secMatch[1];
      continue;
    }
    const kvMatch = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.+)$/);
    if (!kvMatch) continue;
    const key = section ? `${section}.${kvMatch[1]}` : kvMatch[1];
    let val = kvMatch[2].trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    values[key] = val;
  }

  const parsedSize = values["typography.font_size"]
    ? Number(values["typography.font_size"])
    : Number.NaN;

  return {
    documentClass: values["document.class"] ?? null,
    paper: values["layout.paper"] ?? null,
    font: values["typography.font"] ?? null,
    fontSize: Number.isFinite(parsedSize) ? parsedSize : null,
    bibliographyStyle: values["bibliography.style"] ?? null,
    bibliographyEngine: values["bibliography.engine"] ?? null,
    title: values["metadata.title"] ?? null,
    author: values["metadata.author"] ?? null,
    subject: values["metadata.subject"] ?? null,
  };
}

function extractBalancedGroup(
  input: string,
  command: string,
  startAt = 0
): { value: string; end: number } | null {
  const token = `${command}{`;
  const idx = input.indexOf(token, startAt);
  if (idx === -1) return null;
  let i = idx + token.length;
  let depth = 1;
  while (i < input.length && depth > 0) {
    const ch = input[i];
    if (ch === "\\" && i + 1 < input.length) {
      i += 2;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
    i += 1;
  }
  if (depth !== 0) return null;
  return { value: input.slice(idx + token.length, i - 1), end: i };
}

function cleanMathExpr(math: string): string {
  return math
    .replace(/\\mathrm\{([^}]+)\}/g, "$1")
    .replace(/\\text\{([^}]+)\}/g, "$1")
    .replace(/\\mathbf\{([^}]+)\}/g, "$1")
    .replace(/\\left\b|\\right\b|\\!/g, "")
    .replace(/\\lvert/g, "|")
    .replace(/\\rvert/g, "|")
    .replace(/\\cup/g, "∪")
    .replace(/\\in/g, "∈")
    .replace(/\\times/g, "×")
    .replace(/\\cdot/g, "·")
    .replace(/\\pm/g, "±")
    .replace(/\\Delta/g, "Δ")
    .replace(/\\delta/g, "δ")
    .replace(/\\sigma/g, "σ")
    .replace(/\\psi/g, "ψ")
    .replace(/\\varpi/g, "ϖ")
    .replace(/\\ge/g, "≥")
    .replace(/\\le/g, "≤")
    .replace(/\\odot/g, "☉")
    .replace(/\\sum_\{([^}]+)\}/g, "Σ_$1")
    .replace(/\\sum/g, "Σ")
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "($1)/($2)")
    .replace(/\\cos/g, "cos")
    .replace(/\\sin/g, "sin")
    .replace(/\\log/g, "log")
    .replace(/\^\{?\\circ\}?/g, "°")
    .replace(/\^\{-1\}/g, "⁻¹")
    .replace(/\^\{([^}]+)\}/g, "^$1")
    .replace(/_\{([^}]+)\}/g, "_$1")
    .replace(/\\rm\s+/g, "")
    .replace(/\\,/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanCompanionLatex(raw: string): string {
  return raw
    .replace(/(^|\n)\s*%[^\n]*/g, "")
    .replace(/\\label\{[^}]*\}/g, "")
    .replace(/\\begin\{equation\*?\}([\s\S]*?)\\end\{equation\*?\}/g, (_, eq: string) =>
      `\n\n${cleanMathExpr(eq)}\n\n`
    )
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, eq: string) => `\n\n${cleanMathExpr(eq)}\n\n`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, eq: string) => cleanMathExpr(eq))
    .replace(/\$([^$]+)\$/g, (_, eq: string) => cleanMathExpr(eq))
    .replace(/\\href\{[^}]+\}\{([^}]+)\}/g, "$1")
    .replace(/\\source\{([^}]+)\}/g, "$1")
    .replace(/\\path\{([^}]+)\}/g, "$1")
    .replace(/\\url\{([^}]+)\}/g, "$1")
    .replace(/\\texttt\{([^}]+)\}/g, "$1")
    .replace(/\\textbf\{([^}]+)\}/g, "$1")
    .replace(/\\emph\{([^}]+)\}/g, "$1")
    .replace(/\\mathrm\{([^}]+)\}/g, "$1")
    .replace(/\\mas\\?(?=\s|[.,;:)]|$)/g, "mas")
    .replace(/\\citep(?:\[([^\]]*)\])?\{([^}]+)\}/g, (_, opt: string | undefined, keys: string) =>
      opt ? `(${keys}, ${opt})` : `(${keys})`
    )
    .replace(/\\citet(?:\[([^\]]*)\])?\{([^}]+)\}/g, (_, opt: string | undefined, keys: string) =>
      opt ? `${keys} (${opt})` : keys
    )
    .replace(/(Figure|Table)~\\ref\{[^}]+\}/g, "$1")
    .replace(/\\ref\{[^}]+\}/g, "")
    .replace(/\\par\b/g, "\n\n")
    .replace(/\\,/g, " ")
    .replace(/~/g, " ")
    .replace(/\\_/g, "_")
    .replace(/\\&/g, "&")
    .replace(/\\%/g, "%")
    .replace(/---/g, " — ")
    .replace(/--/g, "–")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseBooktabsTables(tex: string): CompanionReportTable[] {
  const tables: CompanionReportTable[] = [];
  const tableRe = /\\begin\{table\*?\}([\s\S]*?)\\end\{table\*?\}/g;
  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = tableRe.exec(tex)) !== null) {
    index += 1;
    const body = match[1];
    const captionGroup = extractBalancedGroup(body, "\\caption");
    const caption = captionGroup
      ? cleanCompanionLatex(captionGroup.value)
      : `Table ${index}`;

    const labelMatch = body.match(/\\label\{([^}]+)\}/);
    const id = labelMatch
      ? slugifyHeading(labelMatch[1].replace(/^tab:/, "")) || `table-${index}`
      : `table-${index}`;

    const tabularMatch = body.match(
      /\\begin\{tabular\}\{[^}]*\}([\s\S]*?)\\end\{tabular\}/
    );
    if (!tabularMatch) continue;

    const tabularBody = tabularMatch[1];
    const topMid = tabularBody.split(/\\midrule/);
    const headerPart = (topMid[0] ?? "").replace(/\\toprule/g, "");
    const bodyParts = topMid
      .slice(1)
      .join("\n")
      .replace(/\\bottomrule[\s\S]*$/, "");

    const parseRowLines = (block: string): string[][] => {
      const out: string[][] = [];
      for (const rawLine of block.split(/\\\\/)) {
        const cleanedLine = rawLine
          .replace(/(^|\n)\s*%[^\n]*/g, "")
          .replace(/\\(toprule|midrule|bottomrule|hline|cline\{[^}]*\})/g, "")
          .trim();
        if (!cleanedLine) continue;
        const cells = cleanedLine.split("&").map((c) => cleanCompanionLatex(c));
        if (cells.length > 0 && cells.some(Boolean)) {
          out.push(cells);
        }
      }
      return out;
    };

    const headerRows = parseRowLines(headerPart);
    const columns = headerRows[0] ?? [];
    const rows = parseRowLines(bodyParts);
    if (columns.length > 0 || rows.length > 0) {
      tables.push({ id, caption, columns, rows });
    }
  }

  return tables;
}

function parseCompanionLatex(tex: string): {
  title: string;
  subtitle: string | null;
  abstract: string;
  sections: CompanionReportSection[];
  tables: CompanionReportTable[];
  figureIds: string[];
} {
  const titleGroup = extractBalancedGroup(tex, "\\title");
  let title = "Untitled technical report";
  let subtitle: string | null = null;
  if (titleGroup) {
    const parts = titleGroup.value
      .split(/\\\\(?:\[[^\]]*\])?/)
      .map((part) =>
        cleanCompanionLatex(
          part.replace(/\\(?:large|Large|small|normalsize)\b/g, "")
        )
      )
      .filter(Boolean);
    if (parts.length > 0) {
      title = parts[0];
      if (parts.length > 1) {
        subtitle = parts.slice(1).join(" — ");
      }
    }
  }

  const abstractMatch = tex.match(
    /\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/
  );
  const abstract = abstractMatch ? cleanCompanionLatex(abstractMatch[1]) : "";

  const tables = parseBooktabsTables(tex);

  const figureIds: string[] = [];
  for (const figMatch of tex.matchAll(
    /\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g
  )) {
    const normalized = figMatch[1]
      .trim()
      .replace(/^figures\//, "")
      .replace(/\.(pdf|svg|png)$/i, "");
    if (normalized && !figureIds.includes(normalized)) {
      figureIds.push(normalized);
    }
  }

  const docStartMatch = tex.match(/\\begin\{document\}([\s\S]*?)(?:\\end\{document\}|$)/);
  const docBody = (docStartMatch ? docStartMatch[1] : tex)
    .replace(/\\begin\{abstract\}[\s\S]*?\\end\{abstract\}/g, "")
    .replace(/\\begin\{table\*?\}[\s\S]*?\\end\{table\*?\}/g, "")
    .replace(/\\begin\{figure\*?\}[\s\S]*?\\end\{figure\*?\}/g, "")
    .replace(/\\maketitle\b/g, "")
    .replace(/\\bibliographystyle\{[^}]*\}/g, "")
    .replace(/\\bibliography\{[^}]*\}/g, "");

  const headingRe = /\\(section|subsection)(\*?)\{([^}]+)\}/g;
  const headingMatches: Array<{
    level: 2 | 3;
    starred: boolean;
    heading: string;
    start: number;
    end: number;
  }> = [];

  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(docBody)) !== null) {
    headingMatches.push({
      level: hm[1] === "subsection" ? 3 : 2,
      starred: hm[2] === "*",
      heading: cleanCompanionLatex(hm[3]),
      start: hm.index,
      end: hm.index + hm[0].length,
    });
  }

  const sections: CompanionReportSection[] = [];
  const seenIds = new Map<string, number>();

  for (let i = 0; i < headingMatches.length; i += 1) {
    const current = headingMatches[i];
    const nextStart =
      i + 1 < headingMatches.length ? headingMatches[i + 1].start : docBody.length;
    const rawBody = docBody.slice(current.end, nextStart);
    const cleanedBody = cleanCompanionLatex(rawBody);
    const paragraphs = cleanedBody
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\s+/g, " ").trim())
      .filter(Boolean);

    const base = slugifyHeading(current.heading) || "section";
    const count = seenIds.get(base) ?? 0;
    seenIds.set(base, count + 1);
    const id = count === 0 ? base : `${base}-${count}`;

    sections.push({
      id,
      heading: current.heading,
      level: current.level,
      starred: current.starred,
      paragraphs,
    });
  }

  return { title, subtitle, abstract, sections, tables, figureIds };
}

function summarizeClaimsLedger(rawJson: string): CompanionClaimLedgerSummary | null {
  let parsed: RawClaimsLedger;
  try {
    parsed = JSON.parse(rawJson) as RawClaimsLedger;
  } catch {
    return null;
  }
  if (
    parsed?.schema_version !== 1 ||
    typeof parsed.commit !== "string" ||
    !Array.isArray(parsed.claims) ||
    parsed.claims.length === 0
  ) {
    return null;
  }

  let evidenceValueCount = 0;
  const sourceFileMap = new Map<
    string,
    { file: string; sha256: string; pointerCount: number }
  >();
  const claims: CompanionClaimSummary[] = [];

  for (const claim of parsed.claims) {
    if (
      typeof claim?.id !== "string" ||
      !claim.id.trim() ||
      typeof claim.statement !== "string" ||
      !claim.statement.trim() ||
      !Array.isArray(claim.evidence) ||
      claim.evidence.length === 0
    ) {
      return null;
    }

    const claimFiles = new Set<string>();
    const samplePointers: string[] = [];

    for (const ev of claim.evidence) {
      if (
        typeof ev?.file !== "string" ||
        !ev.file.trim() ||
        typeof ev.sha256 !== "string" ||
        !SHA256_RE.test(ev.sha256) ||
        typeof ev.pointer !== "string" ||
        !ev.pointer.startsWith("/")
      ) {
        return null;
      }
      evidenceValueCount += 1;
      claimFiles.add(ev.file);
      if (samplePointers.length < 3) {
        samplePointers.push(`${ev.file}#${ev.pointer}`);
      }
      const existing = sourceFileMap.get(ev.file);
      if (existing) {
        existing.pointerCount += 1;
      } else {
        sourceFileMap.set(ev.file, {
          file: ev.file,
          sha256: ev.sha256,
          pointerCount: 1,
        });
      }
    }

    claims.push({
      id: claim.id,
      statement: claim.statement,
      evidenceCount: claim.evidence.length,
      sourceFiles: Array.from(claimFiles).sort(),
      samplePointers,
    });
  }

  return {
    schemaVersion: parsed.schema_version,
    commit: parsed.commit,
    claimCount: claims.length,
    evidenceValueCount,
    sourceFiles: Array.from(sourceFileMap.values()).sort(
      (a, b) => b.pointerCount - a.pointerCount || a.file.localeCompare(b.file)
    ),
    claims,
  };
}

function countBibEntries(bib: string): number {
  return (bib.match(/^@[A-Za-z]+\s*\{/gm) ?? []).length;
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function formatBibtexAuthor(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return name.trim();
  const family = parts[parts.length - 1];
  const given = parts.slice(0, -1).join(" ");
  return `${family}, ${given}`;
}

function buildCompositeSignature(
  bundleDir: string,
  manifestSig: string,
  relPaths: string[]
): string | null {
  const parts = [`manifest:${manifestSig}`];
  for (const rel of relPaths) {
    const checked = validateRegularFileInDir(bundleDir, rel);
    if (!checked.ok) return null;
    parts.push(`${rel}:${checked.signature}`);
  }
  return parts.join("|");
}

function toFileRef(asset: Extract<PaperBundleAssetResult, { ok: true }>): CompanionBundleFileRef {
  return {
    relPath: asset.relPath,
    filename: asset.filename,
    byteSize: asset.byteSize,
    sha256: asset.sha256,
    contentType: asset.contentType,
    inlineHref: bundleHref(asset.relPath, true),
    downloadHref: bundleHref(asset.relPath, false),
  };
}

/**
 * Load and SHA-256 verify the three checked unsubmitted companion reports and
 * seven reproducible vector figures from papers/opentex-2026-12-13/.
 * Returns null (fail-closed) if any manifest or artifact fails verification.
 */
export function loadCompanionPaperBundle(
  bundleDirOverride?: string
): CompanionPaperBundle | null {
  const bundleDir = resolvePaperBundleDir(bundleDirOverride);
  const manifestResult = readVerifiedBundleManifest(bundleDir);
  if (!manifestResult) return null;

  const requiredPaths: string[] = [
    "pdfs/manifest.json",
    "figures/manifest.json",
  ];
  for (const spec of REPORT_SPECS) {
    requiredPaths.push(
      `${spec.id}/opentex.toml`,
      `${spec.id}/main.tex`,
      `${spec.id}/references.bib`,
      `${spec.id}/claims.json`,
      spec.pdfRelPath,
      spec.zipRelPath
    );
  }
  for (const figId of FIGURE_ORDER) {
    requiredPaths.push(
      `figures/${figId}.svg`,
      `figures/${figId}.pdf`,
      `figures/${figId}.png`,
      `figures/${figId}.json`
    );
  }

  const compositeSig = buildCompositeSignature(
    bundleDir,
    manifestResult.signature,
    requiredPaths
  );
  if (!compositeSig) return null;

  return memoizeBySignature<CompanionPaperBundle | null>(
    `companion-paper-bundle:${bundleDir}`,
    compositeSig,
    () => {
      const { manifest } = manifestResult;

      const loadChecked = (relPath: string) => {
        const res = resolvePaperBundleAsset(relPath, bundleDir);
        return res.ok ? res : null;
      };

      const pdfsManifestAsset = loadChecked("pdfs/manifest.json");
      const figuresManifestAsset = loadChecked("figures/manifest.json");
      if (!pdfsManifestAsset || !figuresManifestAsset) return null;

      let pdfsManifest: PdfsManifest;
      let figuresManifest: FiguresManifest;
      try {
        pdfsManifest = JSON.parse(
          pdfsManifestAsset.bytes.toString("utf8")
        ) as PdfsManifest;
        figuresManifest = JSON.parse(
          figuresManifestAsset.bytes.toString("utf8")
        ) as FiguresManifest;
      } catch {
        return null;
      }

      if (
        pdfsManifest?.status !== "unsubmitted" ||
        !pdfsManifest.papers ||
        !figuresManifest?.figures
      ) {
        return null;
      }

      const figureMap = new Map<string, CompanionFigure>();
      const figures: CompanionFigure[] = [];

      for (const figId of FIGURE_ORDER) {
        const entry = figuresManifest.figures[figId];
        if (!entry || typeof entry.caption !== "string" || typeof entry.cohort !== "string") {
          return null;
        }
        const svgAsset = loadChecked(`figures/${figId}.svg`);
        const pdfAsset = loadChecked(`figures/${figId}.pdf`);
        const pngAsset = loadChecked(`figures/${figId}.png`);
        const jsonAsset = loadChecked(`figures/${figId}.json`);
        if (!svgAsset || !pdfAsset || !pngAsset || !jsonAsset) return null;

        if (
          entry.files?.[`${figId}.svg`] !== svgAsset.sha256 ||
          entry.files?.[`${figId}.pdf`] !== pdfAsset.sha256 ||
          entry.files?.[`${figId}.png`] !== pngAsset.sha256 ||
          entry.files?.[`${figId}.json`] !== jsonAsset.sha256
        ) {
          return null;
        }

        const inputs = Object.entries(entry.inputs ?? {})
          .filter(([, sha]) => typeof sha === "string" && SHA256_RE.test(sha))
          .map(([file, sha256]) => ({ file, sha256 }));

        const fig: CompanionFigure = {
          id: figId,
          title: FIGURE_TITLES[figId] ?? figId,
          cohort: entry.cohort,
          caption: entry.caption,
          widthInches: Number(entry.width_inches ?? 7),
          heightInches: Number(entry.height_inches ?? 3),
          usedInReportSlugs: [],
          inputs,
          formats: {
            svg: toFileRef(svgAsset),
            pdf: toFileRef(pdfAsset),
            png: toFileRef(pngAsset),
            json: toFileRef(jsonAsset),
          },
        };
        figureMap.set(figId, fig);
        figures.push(fig);
      }

      const author: CompanionAuthor = {
        name: manifest.author,
        affiliation: manifest.affiliation,
      };
      const reports: CompanionReportPublication[] = [];
      let totalClaims = 0;
      let totalEvidenceValues = 0;

      for (const spec of REPORT_SPECS) {
        const pdfMeta = pdfsManifest.papers[spec.id];
        if (!pdfMeta) return null;

        const tomlAsset = loadChecked(`${spec.id}/opentex.toml`);
        const texAsset = loadChecked(`${spec.id}/main.tex`);
        const bibAsset = loadChecked(`${spec.id}/references.bib`);
        const claimsAsset = loadChecked(`${spec.id}/claims.json`);
        const pdfAsset = loadChecked(spec.pdfRelPath);
        const zipAsset = loadChecked(spec.zipRelPath);
        if (
          !tomlAsset ||
          !texAsset ||
          !bibAsset ||
          !claimsAsset ||
          !pdfAsset ||
          !zipAsset
        ) {
          return null;
        }

        if (pdfMeta.pdf_sha256 !== pdfAsset.sha256) {
          return null;
        }

        const opentexConfig = parseOpentexToml(tomlAsset.bytes.toString("utf8"));
        const latexContent = texAsset.bytes.toString("utf8");
        const referencesBibtex = bibAsset.bytes.toString("utf8");
        const claimLedgerSummary = summarizeClaimsLedger(
          claimsAsset.bytes.toString("utf8")
        );
        if (!claimLedgerSummary) return null;

        const parsedTex = parseCompanionLatex(latexContent);
        const title = parsedTex.title || opentexConfig.title || spec.shortTitle;

        const reportFigures: CompanionFigure[] = [];
        for (const figId of parsedTex.figureIds) {
          const fig = figureMap.get(figId);
          if (fig) {
            if (!fig.usedInReportSlugs.includes(spec.slug)) {
              fig.usedInReportSlugs.push(spec.slug);
            }
            reportFigures.push(fig);
          }
        }

        const prose = [
          parsedTex.abstract,
          ...parsedTex.sections.flatMap((s) => s.paragraphs),
        ].join(" ");
        const wordCount = countWords(prose);
        const readMinutes = Math.max(1, Math.round(wordCount / 220));
        const headings: DocumentHeading[] = parsedTex.sections.map((sec) => ({
          level: sec.level,
          text: sec.heading,
          id: sec.id,
        }));

        const pdfRef = toFileRef(pdfAsset);
        const zipRef = toFileRef(zipAsset);
        const texRef = toFileRef(texAsset);
        const bibRef = toFileRef(bibAsset);
        const tomlRef = toFileRef(tomlAsset);
        const claimsRef = toFileRef(claimsAsset);

        const artifacts: CompanionBundleArtifact[] = [
          {
            id: `${spec.id}-pdf`,
            label: `Checked PDF (${spec.pageCount} pages)`,
            format: "PDF (vector figures)",
            description:
              "Typeset with OpenTeX export, BibTeX, and two pdfLaTeX passes; zero unresolved references or overfull boxes.",
            relPath: pdfRef.relPath,
            filename: pdfRef.filename,
            byteSize: pdfRef.byteSize,
            sha256: pdfRef.sha256,
            inlineHref: pdfRef.inlineHref,
            downloadHref: pdfRef.downloadHref,
          },
          {
            id: `${spec.id}-source-zip`,
            label: "Complete LaTeX source bundle",
            format: "ZIP archive",
            description:
              "Standalone source archive with main.tex, references.bib, and vector figures ready for local pdfLaTeX + BibTeX builds.",
            relPath: zipRef.relPath,
            filename: zipRef.filename,
            byteSize: zipRef.byteSize,
            sha256: zipRef.sha256,
            inlineHref: null,
            downloadHref: zipRef.downloadHref,
          },
          {
            id: `${spec.id}-tex`,
            label: "Manuscript source (main.tex)",
            format: "LaTeX (.tex)",
            description: "Editable LaTeX manuscript source verified by SHA-256.",
            relPath: texRef.relPath,
            filename: texRef.filename,
            byteSize: texRef.byteSize,
            sha256: texRef.sha256,
            inlineHref: texRef.inlineHref,
            downloadHref: texRef.downloadHref,
          },
          {
            id: `${spec.id}-bib`,
            label: "Bibliography (references.bib)",
            format: "BibTeX (.bib)",
            description: "Reference entries cited by this companion report.",
            relPath: bibRef.relPath,
            filename: bibRef.filename,
            byteSize: bibRef.byteSize,
            sha256: bibRef.sha256,
            inlineHref: bibRef.inlineHref,
            downloadHref: bibRef.downloadHref,
          },
          {
            id: `${spec.id}-claims`,
            label: "Machine-checked claim ledger (claims.json)",
            format: "JSON",
            description: `${claimLedgerSummary.claimCount} claims bound to ${claimLedgerSummary.evidenceValueCount.toLocaleString()} exact evidence values via SHA-256 and JSON pointers.`,
            relPath: claimsRef.relPath,
            filename: claimsRef.filename,
            byteSize: claimsRef.byteSize,
            sha256: claimsRef.sha256,
            inlineHref: claimsRef.inlineHref,
            downloadHref: claimsRef.downloadHref,
          },
          {
            id: `${spec.id}-opentex`,
            label: "OpenTeX project config (opentex.toml)",
            format: "TOML",
            description: "Document class, typography, and bibliography configuration.",
            relPath: tomlRef.relPath,
            filename: tomlRef.filename,
            byteSize: tomlRef.byteSize,
            sha256: tomlRef.sha256,
            inlineHref: tomlRef.inlineHref,
            downloadHref: tomlRef.downloadHref,
          },
        ];

        const fullCitationTitle = parsedTex.subtitle
          ? `${title}: ${parsedTex.subtitle}`
          : title;

        const bibtexCitation = [
          `@techreport{${spec.bibKey},`,
          `  author = {${formatBibtexAuthor(author.name)}},`,
          `  title = {{${fullCitationTitle}}},`,
          `  institution = {${author.affiliation}},`,
          `  year = {2026},`,
          `  month = dec,`,
          `  note = {Unsubmitted companion technical report (${spec.pageCount} pp., ${claimLedgerSummary.claimCount} claims, ${claimLedgerSummary.evidenceValueCount} checked evidence values); PDF SHA-256 ${pdfRef.sha256.slice(0, 12)}},`,
          `}`,
        ].join("\n");

        totalClaims += claimLedgerSummary.claimCount;
        totalEvidenceValues += claimLedgerSummary.evidenceValueCount;

        reports.push({
          track: "companion-report",
          id: spec.id,
          slug: spec.slug,
          href: `/publications/${spec.slug}`,
          title,
          shortTitle: spec.shortTitle,
          subtitle: parsedTex.subtitle,
          date: "2026-12-13",
          authors: [author],
          status: "unsubmitted",
          statusLabel: "Checked report — unsubmitted",
          isUnsubmitted: true,
          pageCount: spec.pageCount,
          opentexUrl: spec.opentexUrl,
          opentexProjectId: spec.opentexProjectId,
          opentexConfig,
          buildVerification: {
            completedWith: pdfMeta.completed_with,
            unresolvedCitationsOrReferences:
              pdfMeta.unresolved_citations_or_references,
            overfullBoxes: pdfMeta.overfull_boxes,
            pdfSha256: pdfMeta.pdf_sha256,
          },
          pdf: pdfRef,
          sourceZip: zipRef,
          texRelPath: `papers/opentex-2026-12-13/${texRef.relPath}`,
          texHref: texRef.inlineHref,
          bibRelPath: `papers/opentex-2026-12-13/${bibRef.relPath}`,
          bibHref: bibRef.inlineHref,
          claimsRelPath: `papers/opentex-2026-12-13/${claimsRef.relPath}`,
          claimsHref: claimsRef.downloadHref,
          abstractText: parsedTex.abstract,
          sections: parsedTex.sections,
          tables: parsedTex.tables,
          headings,
          figureIds: parsedTex.figureIds,
          figures: reportFigures,
          latexContent,
          referencesBibtex,
          referenceCount: countBibEntries(referencesBibtex),
          bibtexCitation,
          claimLedgerSummary,
          artifacts,
          wordCount,
          readMinutes,
        });
      }

      const dogfoodAsset = loadChecked("dogfood/REPORT.md");
      const dogfoodReport = dogfoodAsset
        ? {
            relPath: "papers/opentex-2026-12-13/dogfood/REPORT.md",
            title: "OpenTeX product field-test report",
            opentexUrl: "https://opentex.org/app/doc/proj-66991f9e-2",
            inlineHref: bundleHref("dogfood/REPORT.md", true),
            downloadHref: bundleHref("dogfood/REPORT.md", false),
          }
        : null;

      return {
        schemaVersion: 1,
        bundleRelDir: "papers/opentex-2026-12-13",
        date: "2026-12-13",
        status: "unsubmitted",
        statusLabel: "Checked companion reports — unsubmitted",
        isUnsubmitted: true,
        author,
        framing: {
          status: "unsubmitted",
          cohortScreened: 167,
          primaryPasses: 48,
          confirmedNewDiscoveries: 0,
          qualifiedDrafts: 0,
          readyForAuthorReview: 0,
          sharedEvidenceNote:
            "These three unsubmitted companion reports share evidence and software. They do not establish three independent discoveries. The audited screen contains 167 sources, 48 primary passes, zero confirmed new discoveries, and zero qualified drafts.",
          auditScopeNote:
            "Each report binds numerical claims to exact file SHA-256 digests and JSON pointers. The ledgers support an audit of recorded values; they do not establish independent observational confirmation or peer review.",
        },
        sourceSnapshotCommit: figuresManifest.source_snapshot ?? null,
        totals: {
          reports: reports.length,
          figures: figures.length,
          claims: totalClaims,
          evidenceValues: totalEvidenceValues,
          sealedFiles: Object.keys(manifest.files).length,
        },
        reports,
        figures,
        dogfoodReport,
      };
    }
  );
}

export function getCompanionReportBySlug(
  slug: string,
  bundleDirOverride?: string
): CompanionReportPublication | null {
  const bundle = loadCompanionPaperBundle(bundleDirOverride);
  if (!bundle) return null;
  return bundle.reports.find((r) => r.slug === slug) ?? null;
}
