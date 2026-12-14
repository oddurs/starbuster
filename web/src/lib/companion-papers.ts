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
import {
  buildBibtexIndex,
  parseBibtex,
  resolveCitation,
  type CitationCommand,
  type ParsedBibEntry,
} from "./bibtex";

export type { CitationCommand, ParsedBibEntry } from "./bibtex";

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

export type LatexMathNode =
  | { type: "text"; text: string }
  | { type: "sup"; children: LatexMathNode[] }
  | { type: "sub"; children: LatexMathNode[] }
  | { type: "frac"; num: LatexMathNode[]; den: LatexMathNode[] }
  | { type: "roman"; text: string }
  | { type: "bold"; text: string };

export type LatexInlineNode =
  | { type: "text"; text: string }
  | { type: "em"; text: string }
  | { type: "strong"; text: string }
  | { type: "code"; text: string }
  | { type: "math"; text: string; nodes: LatexMathNode[] }
  | {
      type: "citation";
      command: CitationCommand;
      prefix: string;
      suffix: string;
      items: Array<{
        key: string;
        label: string;
        href: string;
      }>;
      text: string;
    }
  | {
      type: "crossref";
      kind: "figure" | "table" | "equation";
      number: number;
      label: string;
      text: string;
      href: string;
    }
  | {
      type: "link";
      href: string;
      text: string;
    };

export type CompanionSectionBlock =
  | {
      type: "paragraph";
      nodes: LatexInlineNode[];
    }
  | {
      type: "equation";
      number: number | null;
      label: string | null;
      domId: string | null;
      text: string;
      nodes: LatexMathNode[];
    };

export interface CompanionCrossRef {
  kind: "figure" | "table" | "equation";
  number: number;
  label: string;
  domId: string;
}

export interface CompanionReportSection {
  id: string;
  heading: string;
  level: 2 | 3;
  starred: boolean;
  blocks: CompanionSectionBlock[];
  /** Plain-text view of section blocks (non-enumerable on loaded sections to avoid duplicating prose in JSON payloads). */
  paragraphs: string[];
}

export interface CompanionReportTable {
  id: string;
  number: number;
  label: string | null;
  domId: string;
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
  crossRefs: CompanionCrossRef[];
  headings: DocumentHeading[];
  figureIds: string[];
  figures: CompanionFigure[];
  latexContent: string;
  referencesBibtex: string;
  references: ParsedBibEntry[];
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

function readBalancedBracesAt(
  input: string,
  openIndex: number
): { value: string; end: number } | null {
  if (input[openIndex] !== "{") return null;
  let i = openIndex + 1;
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
  return { value: input.slice(openIndex + 1, i - 1), end: i };
}

function readBracketGroupAt(
  input: string,
  openIndex: number
): { value: string; end: number } | null {
  if (input[openIndex] !== "[") return null;
  let i = openIndex + 1;
  let braceDepth = 0;
  let bracketDepth = 1;
  while (i < input.length && bracketDepth > 0) {
    const ch = input[i];
    if (ch === "\\" && i + 1 < input.length) {
      i += 2;
      continue;
    }
    if (ch === "{") braceDepth += 1;
    else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
    else if (braceDepth === 0) {
      if (ch === "[") bracketDepth += 1;
      else if (ch === "]") bracketDepth -= 1;
    }
    i += 1;
  }
  if (bracketDepth !== 0) return null;
  return { value: input.slice(openIndex + 1, i - 1), end: i };
}

function extractBalancedGroup(
  input: string,
  command: string,
  startAt = 0
): { value: string; end: number } | null {
  const token = `${command}{`;
  const idx = input.indexOf(token, startAt);
  if (idx === -1) return null;
  return readBalancedBracesAt(input, idx + command.length);
}

function stripLatexComments(raw: string): string {
  const lines = raw.split(/\r?\n/);
  const out: string[] = [];
  for (const line of lines) {
    let i = 0;
    let cut = line.length;
    while (i < line.length) {
      const ch = line[i];
      if (ch === "\\" && i + 1 < line.length) {
        i += 2;
        continue;
      }
      if (ch === "%") {
        cut = i;
        break;
      }
      i += 1;
    }
    out.push(line.slice(0, cut));
  }
  return out.join("\n");
}

function sanitizeSafeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return null;
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

const MATH_SYMBOLS: Record<string, string> = {
  pi: "π",
  varpi: "ϖ",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  neq: "≠",
  ne: "≠",
  approx: "≈",
  sim: "∼",
  pm: "±",
  mp: "∓",
  times: "×",
  cdot: "·",
  infty: "∞",
  odot: "☉",
  Delta: "Δ",
  Sigma: "Σ",
  sum: "Σ",
  prod: "Π",
  sigma: "σ",
  mu: "μ",
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  varepsilon: "ε",
  theta: "θ",
  lambda: "λ",
  nu: "ν",
  rho: "ρ",
  tau: "τ",
  phi: "φ",
  varphi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Omega: "Ω",
  in: "∈",
  notin: "∉",
  cup: "∪",
  cap: "∩",
  subset: "⊂",
  subseteq: "⊆",
  lvert: "|",
  rvert: "|",
  vert: "|",
  mid: "|",
  lVert: "‖",
  rVert: "‖",
  to: "→",
  rightarrow: "→",
  leftarrow: "←",
  circ: "∘",
  mas: "mas",
};

const MATH_OPERATORS = new Set([
  "cos",
  "sin",
  "tan",
  "log",
  "ln",
  "exp",
  "min",
  "max",
  "lim",
  "det",
  "arg",
  "Pr",
]);

const MATH_SIZING_COMMANDS = new Set([
  "left",
  "right",
  "big",
  "Big",
  "bigg",
  "Bigg",
  "bigl",
  "bigr",
  "Bigl",
  "Bigr",
  "biggl",
  "biggr",
  "Biggl",
  "Biggr",
]);

const MATH_IGNORE_COMMANDS = new Set([
  "displaystyle",
  "textstyle",
  "scriptstyle",
  "scriptscriptstyle",
  "limits",
  "nolimits",
]);

const SUPERSCRIPT_CHAR_MAP: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "+": "⁺",
  "-": "⁻",
  "−": "⁻",
};

function mergeAdjacentMathNodes(nodes: LatexMathNode[]): LatexMathNode[] {
  const merged: LatexMathNode[] = [];
  for (const node of nodes) {
    if (node.type === "text" && node.text === "") continue;
    const prev = merged[merged.length - 1];
    if (node.type === "text" && prev?.type === "text") {
      prev.text += node.text;
    } else if (node.type === "roman" && prev?.type === "roman") {
      prev.text += node.text;
    } else {
      merged.push(node);
    }
  }
  return merged;
}

function normalizeMathNodesSpacing(nodes: LatexMathNode[]): LatexMathNode[] {
  const merged = mergeAdjacentMathNodes(nodes).map((node) => {
    if (node.type === "text") {
      return {
        ...node,
        text: node.text.replace(/[ \t\r\n]+/g, " "),
      };
    }
    return node;
  });

  if (merged.length > 0 && merged[0].type === "text") {
    merged[0] = { ...merged[0], text: merged[0].text.replace(/^\s+/, "") };
  }
  if (merged.length > 0) {
    const last = merged[merged.length - 1];
    if (last.type === "text") {
      merged[merged.length - 1] = {
        ...last,
        text: last.text.replace(/\s+$/, ""),
      };
    }
  }
  return merged.filter((n) => !(n.type === "text" && n.text === ""));
}

function parseLatexMathNodes(
  raw: string,
  style: "normal" | "roman" | "bold" = "normal"
): LatexMathNode[] {
  const nodes: LatexMathNode[] = [];
  let i = 0;

  const pushStyledText = (text: string) => {
    if (!text) return;
    if (style === "roman") {
      nodes.push({ type: "roman", text });
    } else if (style === "bold") {
      nodes.push({ type: "bold", text });
    } else {
      nodes.push({ type: "text", text });
    }
  };

  const readSingleMathArg = (): { nodes: LatexMathNode[]; isCirc: boolean } => {
    while (i < raw.length && /\s/.test(raw[i])) i += 1;
    if (i >= raw.length) return { nodes: [], isCirc: false };
    if (raw[i] === "{") {
      const grp = readBalancedBracesAt(raw, i);
      if (grp) {
        i = grp.end;
        const trimmed = grp.value.trim();
        if (trimmed === "\\circ") {
          return { nodes: [{ type: "text", text: "°" }], isCirc: true };
        }
        return { nodes: parseLatexMathNodes(grp.value, style), isCirc: false };
      }
    }
    if (raw[i] === "\\") {
      const cmdMatch = raw.slice(i + 1).match(/^([A-Za-z]+|.)/);
      if (cmdMatch) {
        const cmd = cmdMatch[1];
        i += 1 + cmd.length;
        if (cmd === "circ") {
          return { nodes: [{ type: "text", text: "°" }], isCirc: true };
        }
        if (MATH_SYMBOLS[cmd]) {
          return { nodes: [{ type: "text", text: MATH_SYMBOLS[cmd] }], isCirc: false };
        }
        if (cmd === "{" || cmd === "}") {
          return { nodes: [{ type: "text", text: cmd }], isCirc: false };
        }
        return { nodes: [{ type: "text", text: cmd }], isCirc: false };
      }
    }
    const ch = raw[i];
    i += 1;
    return {
      nodes: [{ type: style === "roman" ? "roman" : style === "bold" ? "bold" : "text", text: ch === "-" ? "−" : ch }],
      isCirc: false,
    };
  };

  while (i < raw.length) {
    const ch = raw[i];

    if (/\s/.test(ch)) {
      while (i < raw.length && /\s/.test(raw[i])) i += 1;
      const prev = nodes[nodes.length - 1];
      const next = raw[i];
      if (
        prev &&
        next &&
        next !== "^" &&
        next !== "_" &&
        next !== ")" &&
        next !== "]" &&
        next !== "," &&
        next !== "." &&
        next !== ";"
      ) {
        const prevEndsOpen =
          prev.type === "text" && /[\s(\[{]$/.test(prev.text);
        if (!prevEndsOpen) {
          pushStyledText(" ");
        }
      }
      continue;
    }

    if (ch === "{") {
      const grp = readBalancedBracesAt(raw, i);
      if (grp) {
        i = grp.end;
        const trimmed = grp.value.trimStart();
        if (/^\\rm\b/.test(trimmed)) {
          const rest = trimmed.replace(/^\\rm\b\s*/, "");
          nodes.push(...parseLatexMathNodes(rest, "roman"));
        } else if (/^\\bf\b/.test(trimmed)) {
          const rest = trimmed.replace(/^\\bf\b\s*/, "");
          nodes.push(...parseLatexMathNodes(rest, "bold"));
        } else {
          nodes.push(...parseLatexMathNodes(grp.value, style));
        }
        continue;
      }
    }

    if (ch === "^" || ch === "_") {
      const kind = ch === "^" ? "sup" : "sub";
      i += 1;
      const arg = readSingleMathArg();
      if (kind === "sup" && arg.isCirc) {
        nodes.push({ type: "text", text: "°" });
      } else if (arg.nodes.length > 0) {
        nodes.push({ type: kind, children: arg.nodes });
      }
      continue;
    }

    if (ch === "\\") {
      const rest = raw.slice(i + 1);
      const letterMatch = rest.match(/^[A-Za-z]+/);
      if (letterMatch) {
        const cmd = letterMatch[0];
        i += 1 + cmd.length;

        if (cmd === "rm") {
          style = "roman";
          continue;
        }
        if (cmd === "bf") {
          style = "bold";
          continue;
        }
        if (MATH_IGNORE_COMMANDS.has(cmd)) {
          continue;
        }
        if (MATH_SIZING_COMMANDS.has(cmd)) {
          while (i < raw.length && /\s/.test(raw[i])) i += 1;
          if (raw[i] === ".") {
            i += 1;
          } else if (raw[i] === "\\" && (raw[i + 1] === "{" || raw[i + 1] === "}")) {
            nodes.push({ type: "text", text: raw[i + 1] });
            i += 2;
          } else if (raw[i] === "\\" && /^([A-Za-z]+)/.test(raw.slice(i + 1))) {
            // Let the next iteration parse \lvert / \rvert / \vert.
          } else if (i < raw.length) {
            nodes.push({ type: "text", text: raw[i] });
            i += 1;
          }
          continue;
        }

        if (cmd === "quad" || cmd === "qquad") {
          pushStyledText(" ");
          continue;
        }

        if (
          cmd === "mathrm" ||
          cmd === "text" ||
          cmd === "textrm" ||
          cmd === "operatorname"
        ) {
          while (i < raw.length && /\s/.test(raw[i])) i += 1;
          const grp = readBalancedBracesAt(raw, i);
          if (grp) {
            i = grp.end;
            nodes.push(...parseLatexMathNodes(grp.value, "roman"));
            continue;
          }
        }

        if (cmd === "mathbf" || cmd === "boldsymbol" || cmd === "textbf") {
          while (i < raw.length && /\s/.test(raw[i])) i += 1;
          const grp = readBalancedBracesAt(raw, i);
          if (grp) {
            i = grp.end;
            nodes.push(...parseLatexMathNodes(grp.value, "bold"));
            continue;
          }
        }

        if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
          while (i < raw.length && /\s/.test(raw[i])) i += 1;
          const numArg = readSingleMathArg();
          while (i < raw.length && /\s/.test(raw[i])) i += 1;
          const denArg = readSingleMathArg();
          nodes.push({ type: "frac", num: numArg.nodes, den: denArg.nodes });
          continue;
        }

        if (cmd === "sqrt") {
          while (i < raw.length && /\s/.test(raw[i])) i += 1;
          const radArg = readSingleMathArg();
          nodes.push({ type: "text", text: "√(" });
          nodes.push(...radArg.nodes);
          nodes.push({ type: "text", text: ")" });
          continue;
        }

        if (MATH_OPERATORS.has(cmd)) {
          while (i < raw.length && /\s/.test(raw[i])) i += 1;
          const prev = nodes[nodes.length - 1];
          if (prev && prev.type === "text" && /[0-9A-Za-z)\]]$/.test(prev.text)) {
            nodes.push({ type: "text", text: " " });
          }
          nodes.push({ type: "roman", text: cmd });
          const nextSlice = raw.slice(i);
          const followedByParen =
            nextSlice.startsWith("(") ||
            nextSlice.startsWith("[") ||
            nextSlice.startsWith("\\!(") ||
            nextSlice.startsWith("\\!\\left(") ||
            nextSlice.startsWith("\\left(");
          if (i < raw.length && !followedByParen && /[A-Za-z0-9\\]/.test(raw[i])) {
            nodes.push({ type: "text", text: " " });
          }
          continue;
        }

        if (MATH_SYMBOLS[cmd]) {
          while (i < raw.length && /\s/.test(raw[i])) i += 1;
          const sym = MATH_SYMBOLS[cmd];
          const isSpacedOp =
            sym === "×" ||
            sym === "±" ||
            sym === "∓" ||
            sym === "∈" ||
            sym === "∉" ||
            sym === "∪" ||
            sym === "∩" ||
            sym === "≤" ||
            sym === "≥" ||
            sym === "≠" ||
            sym === "≈" ||
            sym === "∼" ||
            sym === "→" ||
            sym === "←";
          if (isSpacedOp) {
            const prev = nodes[nodes.length - 1];
            const needsLeading =
              prev && !(prev.type === "text" && /\s$/.test(prev.text));
            nodes.push({
              type: "text",
              text: `${needsLeading ? " " : ""}${sym} `,
            });
          } else {
            nodes.push({ type: "text", text: sym });
          }
          continue;
        }

        // Unknown command: drop leading backslash cleanly.
        pushStyledText(cmd);
        continue;
      }

      // Single-character backslash escape inside math.
      const esc = raw[i + 1] ?? "";
      i += esc ? 2 : 1;
      if (esc === "!") {
        continue;
      }
      if (esc === "," || esc === ";" || esc === ":" || esc === " ") {
        pushStyledText(" ");
        continue;
      }
      if (esc === "{" || esc === "}" || esc === "%" || esc === "&" || esc === "_" || esc === "#") {
        nodes.push({ type: "text", text: esc });
        continue;
      }
      if (esc === "\\") {
        nodes.push({ type: "text", text: "; " });
        continue;
      }
      if (esc) {
        pushStyledText(esc);
      }
      continue;
    }

    if (ch === "&") {
      // Strip alignment tabs in align environments.
      i += 1;
      continue;
    }

    if (ch === "=") {
      const prev = nodes[nodes.length - 1];
      const needsLeading =
        prev && !(prev.type === "text" && /\s$/.test(prev.text));
      nodes.push({ type: "text", text: `${needsLeading ? " " : ""}= ` });
      i += 1;
      continue;
    }

    if (ch === "<" || ch === ">") {
      const prev = nodes[nodes.length - 1];
      const needsLeading =
        prev && !(prev.type === "text" && /\s$/.test(prev.text));
      nodes.push({ type: "text", text: `${needsLeading ? " " : ""}${ch} ` });
      i += 1;
      continue;
    }

    if (ch === "+" || ch === "-") {
      const glyph = ch === "-" ? "−" : "+";
      const prev = nodes[nodes.length - 1];
      const prevText =
        prev?.type === "text"
          ? prev.text
          : prev?.type === "roman" || prev?.type === "bold"
            ? prev.text
            : "";
      const isUnary =
        !prev ||
        (prev.type === "text" &&
          /[=(\[{,+\-−<>/\s]$/.test(prevText.trimEnd()) &&
          prevText.trim() !== "" &&
          !/[A-Za-z0-9)\]]$/.test(prevText.trimEnd()));
      if (!prev || isUnary) {
        nodes.push({ type: "text", text: glyph });
      } else {
        const needsLeading = !(prev.type === "text" && /\s$/.test(prev.text));
        nodes.push({
          type: "text",
          text: `${needsLeading ? " " : ""}${glyph} `,
        });
      }
      i += 1;
      continue;
    }

    if (ch === ",") {
      pushStyledText(", ");
      i += 1;
      continue;
    }

    pushStyledText(ch);
    i += 1;
  }

  return normalizeMathNodesSpacing(nodes);
}

function toUnicodeSuperscript(text: string): string | null {
  let out = "";
  for (const ch of text) {
    const mapped = SUPERSCRIPT_CHAR_MAP[ch];
    if (!mapped) return null;
    out += mapped;
  }
  return out;
}

export function mathNodesToPlainText(nodes: readonly LatexMathNode[]): string {
  const parts: string[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case "text":
      case "roman":
      case "bold":
        parts.push(node.text);
        break;
      case "sup": {
        const inner = mathNodesToPlainText(node.children);
        const unicodeSup = toUnicodeSuperscript(inner);
        if (unicodeSup) {
          parts.push(unicodeSup);
        } else if (inner.length === 1) {
          parts.push(`^${inner}`);
        } else {
          parts.push(`^(${inner})`);
        }
        break;
      }
      case "sub": {
        const inner = mathNodesToPlainText(node.children);
        if (inner.length === 1 || /^[A-Za-z0-9]+$/.test(inner)) {
          parts.push(`_${inner}`);
        } else {
          parts.push(`_{${inner}}`);
        }
        break;
      }
      case "frac": {
        const num = mathNodesToPlainText(node.num);
        const den = mathNodesToPlainText(node.den);
        const wrapIfNeeded = (s: string) =>
          /[+\-−\s/]/.test(s) &&
          !/^\([^()]+\)[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]*$/.test(s)
            ? `(${s})`
            : s;
        parts.push(`${wrapIfNeeded(num)}/${wrapIfNeeded(den)}`);
        break;
      }
    }
  }
  return parts
    .join("")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:)\]])/g, "$1")
    .replace(/([(\[])\s+/g, "$1")
    .trim();
}

export function parseLatexMath(rawMath: string): {
  nodes: LatexMathNode[];
  text: string;
} {
  const nodes = parseLatexMathNodes(rawMath);
  const text = mathNodesToPlainText(nodes);
  return { nodes, text };
}

export interface LatexParseContext {
  bibIndex?: ReadonlyMap<string, ParsedBibEntry>;
  crossRefs?: ReadonlyMap<string, CompanionCrossRef>;
}

function mergeAdjacentInlineNodes(nodes: LatexInlineNode[]): LatexInlineNode[] {
  const merged: LatexInlineNode[] = [];
  for (const node of nodes) {
    if (node.type === "text" && node.text === "") continue;
    const prev = merged[merged.length - 1];
    if (node.type === "text" && prev?.type === "text") {
      prev.text += node.text;
    } else {
      merged.push(node);
    }
  }

  for (let i = 0; i < merged.length; i += 1) {
    const node = merged[i];
    if (node.type === "text") {
      let cleaned = node.text.replace(/[ \t\r\n]+/g, " ");
      if (i === 0) cleaned = cleaned.replace(/^\s+/, "");
      if (i === merged.length - 1) cleaned = cleaned.replace(/\s+$/, "");
      merged[i] = { type: "text", text: cleaned };
    }
  }

  return merged.filter((n) => !(n.type === "text" && n.text === ""));
}

export function inlineNodesToText(nodes: readonly LatexInlineNode[]): string {
  return nodes
    .map((node) => node.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

export function blockToPlainText(block: CompanionSectionBlock): string {
  return block.type === "equation" ? block.text : inlineNodesToText(block.nodes);
}

function cleanCodeArgument(raw: string): string {
  return raw
    .replace(/\\_/g, "_")
    .replace(/\\&/g, "&")
    .replace(/\\%/g, "%")
    .replace(/\\#/g, "#")
    .replace(/\\\$/g, "$")
    .replace(/\\\{/g, "{")
    .replace(/\\\}/g, "}")
    .replace(/~/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseLatexInlines(
  raw: string,
  ctx: LatexParseContext = {}
): LatexInlineNode[] {
  const input = stripLatexComments(raw);
  const nodes: LatexInlineNode[] = [];
  const bibIndex = ctx.bibIndex ?? new Map<string, ParsedBibEntry>();
  const crossRefs = ctx.crossRefs ?? new Map<string, CompanionCrossRef>();

  let i = 0;
  const pushText = (text: string) => {
    if (text) nodes.push({ type: "text", text });
  };

  while (i < input.length) {
    // 1. Named cross-references: Figure~\ref{...}, Table~\ref{...}, Equation~\ref{...}
    const namedRefMatch = input
      .slice(i)
      .match(/^(Figure|Figures|Table|Tables|Equation|Equations|Section)(?:~|\s+)\\ref\{([^}]+)\}/);
    if (namedRefMatch) {
      const prefix = namedRefMatch[1];
      const label = namedRefMatch[2].trim();
      const target = crossRefs.get(label);
      if (target) {
        nodes.push({
          type: "crossref",
          kind: target.kind,
          number: target.number,
          label,
          text: `${prefix} ${target.number}`,
          href: `#${target.domId}`,
        });
      } else {
        pushText(`${prefix} ${label}`);
      }
      i += namedRefMatch[0].length;
      continue;
    }

    const ch = input[i];

    // 2. Inline math: $...$
    if (ch === "$") {
      // Find closing unescaped $
      let j = i + 1;
      while (j < input.length) {
        if (input[j] === "\\" && j + 1 < input.length) {
          j += 2;
          continue;
        }
        if (input[j] === "$") break;
        j += 1;
      }
      if (j < input.length && input[j] === "$") {
        const mathRaw = input.slice(i + 1, j);
        const parsed = parseLatexMath(mathRaw);
        nodes.push({ type: "math", text: parsed.text, nodes: parsed.nodes });
        i = j + 1;
        continue;
      }
    }

    // 3. Inline math: \(...\)
    if (ch === "\\" && input[i + 1] === "(") {
      const closeIdx = input.indexOf("\\)", i + 2);
      if (closeIdx !== -1) {
        const mathRaw = input.slice(i + 2, closeIdx);
        const parsed = parseLatexMath(mathRaw);
        nodes.push({ type: "math", text: parsed.text, nodes: parsed.nodes });
        i = closeIdx + 2;
        continue;
      }
    }

    // 4. LaTeX macros starting with backslash
    if (ch === "\\") {
      const rest = input.slice(i + 1);
      const cmdMatch = rest.match(/^[A-Za-z]+/);
      if (cmdMatch) {
        const cmd = cmdMatch[0];
        const afterCmd = i + 1 + cmd.length;

        if (cmd === "citep" || cmd === "citet" || cmd === "cite") {
          let cursor = afterCmd;
          let opt1: string | undefined;
          let opt2: string | undefined;
          while (cursor < input.length && /\s/.test(input[cursor])) cursor += 1;
          if (input[cursor] === "[") {
            const b1 = readBracketGroupAt(input, cursor);
            if (b1) {
              opt1 = inlineNodesToText(parseLatexInlines(b1.value, ctx));
              cursor = b1.end;
              while (cursor < input.length && /\s/.test(input[cursor])) cursor += 1;
              if (input[cursor] === "[") {
                const b2 = readBracketGroupAt(input, cursor);
                if (b2) {
                  opt2 = inlineNodesToText(parseLatexInlines(b2.value, ctx));
                  cursor = b2.end;
                }
              }
            }
          }
          while (cursor < input.length && /\s/.test(input[cursor])) cursor += 1;
          const keysGrp = readBalancedBracesAt(input, cursor);
          if (keysGrp) {
            const resolved = resolveCitation(
              cmd,
              keysGrp.value,
              bibIndex,
              opt1,
              opt2
            );
            nodes.push({
              type: "citation",
              command: resolved.command,
              prefix: resolved.prefix,
              suffix: resolved.suffix,
              items: resolved.items.map((item) => ({
                key: item.key,
                label: item.label,
                href: item.href,
              })),
              text: resolved.plainText,
            });
            i = keysGrp.end;
            continue;
          }
        }

        if (cmd === "ref" || cmd === "eqref") {
          const grp = readBalancedBracesAt(input, afterCmd);
          if (grp) {
            const label = grp.value.trim();
            const target = crossRefs.get(label);
            if (target) {
              nodes.push({
                type: "crossref",
                kind: target.kind,
                number: target.number,
                label,
                text: cmd === "eqref" ? `(${target.number})` : String(target.number),
                href: `#${target.domId}`,
              });
            }
            i = grp.end;
            continue;
          }
        }

        if (cmd === "label") {
          const grp = readBalancedBracesAt(input, afterCmd);
          if (grp) {
            i = grp.end;
            continue;
          }
        }

        if (cmd === "href") {
          const urlGrp = readBalancedBracesAt(input, afterCmd);
          if (urlGrp) {
            const labelGrp = readBalancedBracesAt(input, urlGrp.end);
            if (labelGrp) {
              const labelText = inlineNodesToText(
                parseLatexInlines(labelGrp.value, ctx)
              );
              const safeUrl = sanitizeSafeExternalUrl(urlGrp.value);
              if (safeUrl) {
                nodes.push({
                  type: "link",
                  href: safeUrl,
                  text: labelText || safeUrl,
                });
              } else {
                pushText(labelText);
              }
              i = labelGrp.end;
              continue;
            }
          }
        }

        if (cmd === "url") {
          const urlGrp = readBalancedBracesAt(input, afterCmd);
          if (urlGrp) {
            const safeUrl = sanitizeSafeExternalUrl(urlGrp.value);
            if (safeUrl) {
              nodes.push({ type: "link", href: safeUrl, text: safeUrl });
            } else {
              pushText(cleanCodeArgument(urlGrp.value));
            }
            i = urlGrp.end;
            continue;
          }
        }

        if (cmd === "texttt" || cmd === "path" || cmd === "source") {
          const grp = readBalancedBracesAt(input, afterCmd);
          if (grp) {
            nodes.push({ type: "code", text: cleanCodeArgument(grp.value) });
            i = grp.end;
            continue;
          }
        }

        if (cmd === "emph" || cmd === "textit") {
          const grp = readBalancedBracesAt(input, afterCmd);
          if (grp) {
            const emText = inlineNodesToText(parseLatexInlines(grp.value, ctx));
            nodes.push({ type: "em", text: emText });
            i = grp.end;
            continue;
          }
        }

        if (cmd === "textbf") {
          const grp = readBalancedBracesAt(input, afterCmd);
          if (grp) {
            const strongText = inlineNodesToText(
              parseLatexInlines(grp.value, ctx)
            );
            nodes.push({ type: "strong", text: strongText });
            i = grp.end;
            continue;
          }
        }

        if (cmd === "mathrm" || cmd === "text" || cmd === "textrm" || cmd === "ensuremath") {
          const grp = readBalancedBracesAt(input, afterCmd);
          if (grp) {
            if (cmd === "ensuremath") {
              const parsed = parseLatexMath(grp.value);
              nodes.push({ type: "math", text: parsed.text, nodes: parsed.nodes });
            } else {
              nodes.push(...parseLatexInlines(grp.value, ctx));
            }
            i = grp.end;
            continue;
          }
        }

        if (cmd === "mas") {
          pushText("mas");
          let next = afterCmd;
          if (input[next] === "\\" && /\s/.test(input[next + 1] ?? "")) {
            pushText(" ");
            next += 2;
          } else if (input.slice(next, next + 2) === "{}") {
            next += 2;
          }
          i = next;
          continue;
        }

        if (cmd === "nodata") {
          pushText("—");
          i = afterCmd;
          continue;
        }

        if (cmd === "arcsec") {
          pushText('"');
          let next = afterCmd;
          if (input[next] === "\\" && /\s/.test(input[next + 1] ?? "")) {
            pushText(" ");
            next += 2;
          }
          i = next;
          continue;
        }

        if (
          cmd === "small" ||
          cmd === "normalsize" ||
          cmd === "large" ||
          cmd === "Large" ||
          cmd === "scriptsize" ||
          cmd === "centering"
        ) {
          i = afterCmd;
          continue;
        }

        if (cmd === "quad" || cmd === "qquad") {
          pushText(" ");
          i = afterCmd;
          continue;
        }

        if (MATH_SYMBOLS[cmd]) {
          pushText(MATH_SYMBOLS[cmd]);
          i = afterCmd;
          continue;
        }

        // Fallback: unwrap unknown single-argument formatting command or skip bare macro.
        const maybeGrp = readBalancedBracesAt(input, afterCmd);
        if (maybeGrp) {
          nodes.push(...parseLatexInlines(maybeGrp.value, ctx));
          i = maybeGrp.end;
          continue;
        }
        i = afterCmd;
        continue;
      }

      // Single-character backslash escapes in text mode.
      const esc = input[i + 1] ?? "";
      i += esc ? 2 : 1;
      if (esc === "," || esc === ";" || esc === ":" || esc === " ") {
        pushText(" ");
      } else if (esc === "!") {
        // Negative thin space: omit.
      } else if (
        esc === "_" ||
        esc === "&" ||
        esc === "%" ||
        esc === "$" ||
        esc === "#" ||
        esc === "{" ||
        esc === "}"
      ) {
        pushText(esc);
      } else if (esc === "\\") {
        // Line break \\ with optional spacing \\[5pt]
        if (input[i] === "[") {
          const br = readBracketGroupAt(input, i);
          if (br) i = br.end;
        }
        pushText(" ");
      } else if (esc) {
        pushText(esc);
      }
      continue;
    }

    // 5. Non-breaking space ~
    if (ch === "~") {
      pushText(" ");
      i += 1;
      continue;
    }

    // 6. Dashes: --- before --
    if (input.startsWith("---", i)) {
      const prevChar = input[i - 1] ?? "";
      const nextChar = input[i + 3] ?? "";
      const flankedByWords = /[A-Za-z0-9]/.test(prevChar) && /[A-Za-z0-9]/.test(nextChar);
      pushText(flankedByWords ? " — " : "—");
      i += 3;
      continue;
    }
    if (input.startsWith("--", i)) {
      pushText("–");
      i += 2;
      continue;
    }

    // 7. Curly TeX quotes
    if (input.startsWith("``", i)) {
      pushText("“");
      i += 2;
      continue;
    }
    if (input.startsWith("''", i)) {
      pushText("”");
      i += 2;
      continue;
    }

    // 8. Bare protective braces in prose
    if (ch === "{" || ch === "}") {
      i += 1;
      continue;
    }

    // 9. Plain character run
    const start = i;
    i += 1;
    while (
      i < input.length &&
      !"$\\~{}-`'".includes(input[i]) &&
      !input
        .slice(i)
        .startsWith("Figure~\\ref{") &&
      !input
        .slice(i)
        .startsWith("Table~\\ref{") &&
      !input
        .slice(i)
        .startsWith("Equation~\\ref{") &&
      !input
        .slice(i)
        .startsWith("Section~\\ref{")
    ) {
      i += 1;
    }
    pushText(input.slice(start, i));
  }

  return mergeAdjacentInlineNodes(nodes);
}

export function cleanCompanionLatex(
  raw: string,
  ctx: LatexParseContext = {}
): string {
  const withoutDisplay = stripLatexComments(raw)
    .replace(
      /\\begin\{(equation|align)(\*?)\}([\s\S]*?)\\end\{\1\2\}/g,
      (_, _env: string, _star: string, eq: string) =>
        `\n\n${parseLatexMath(eq.replace(/\\label\{[^}]*\}/g, "")).text}\n\n`
    )
    .replace(
      /\\\[([\s\S]*?)\\\]/g,
      (_, eq: string) => `\n\n${parseLatexMath(eq).text}\n\n`
    );

  return inlineNodesToText(parseLatexInlines(withoutDisplay, ctx));
}

export function parseLatexBlocks(
  rawBody: string,
  ctx: LatexParseContext = {},
  equationCounter: { count: number } = { count: 0 }
): CompanionSectionBlock[] {
  const stripped = stripLatexComments(rawBody);
  const displayRe =
    /\\begin\{(equation|align)(\*?)\}([\s\S]*?)\\end\{\1\2\}|\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$/g;

  const blocks: CompanionSectionBlock[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  const pushProseSegment = (segment: string) => {
    const chunks = segment
      .replace(/\\par\b/g, "\n\n")
      .split(/\n\s*\n/)
      .map((chunk) => chunk.trim())
      .filter(Boolean);

    for (const chunk of chunks) {
      const nodes = parseLatexInlines(chunk, ctx);
      if (nodes.length > 0 && inlineNodesToText(nodes).length > 0) {
        blocks.push({ type: "paragraph", nodes });
      }
    }
  };

  while ((match = displayRe.exec(stripped)) !== null) {
    if (match.index > cursor) {
      pushProseSegment(stripped.slice(cursor, match.index));
    }

    const envName = match[1];
    const isStarred = match[2] === "*";
    const envBody = match[3] ?? match[4] ?? match[5] ?? "";
    const labelMatch = envBody.match(/\\label\{([^}]+)\}/);
    const label = labelMatch ? labelMatch[1].trim() : null;
    const eqRaw = envBody.replace(/\\label\{[^}]*\}/g, "").trim();

    let number: number | null = null;
    let domId: string | null = null;
    if (envName && !isStarred) {
      equationCounter.count += 1;
      number = equationCounter.count;
      domId = `equation-${number}`;
    }

    const parsed = parseLatexMath(eqRaw);
    if (parsed.text) {
      blocks.push({
        type: "equation",
        number,
        label,
        domId,
        text: parsed.text,
        nodes: parsed.nodes,
      });
    }

    cursor = match.index + match[0].length;
  }

  if (cursor < stripped.length) {
    pushProseSegment(stripped.slice(cursor));
  }

  return blocks;
}

function splitTabularCells(line: string): string[] {
  const cells: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\\" && i + 1 < line.length) {
      i += 1;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "&" && depth === 0) {
      cells.push(line.slice(start, i));
      start = i + 1;
    }
  }
  cells.push(line.slice(start));
  return cells;
}

function expandMulticolumnCell(
  rawCell: string,
  ctx: LatexParseContext
): string[] {
  const trimmed = rawCell.trim();
  if (!trimmed.startsWith("\\multicolumn")) {
    return [cleanCompanionLatex(trimmed, ctx)];
  }
  let cursor = "\\multicolumn".length;
  while (cursor < trimmed.length && /\s/.test(trimmed[cursor])) cursor += 1;
  const spanGrp = readBalancedBracesAt(trimmed, cursor);
  if (!spanGrp) return [cleanCompanionLatex(trimmed, ctx)];
  cursor = spanGrp.end;
  while (cursor < trimmed.length && /\s/.test(trimmed[cursor])) cursor += 1;
  const alignGrp = readBalancedBracesAt(trimmed, cursor);
  if (!alignGrp) return [cleanCompanionLatex(trimmed, ctx)];
  cursor = alignGrp.end;
  while (cursor < trimmed.length && /\s/.test(trimmed[cursor])) cursor += 1;
  const contentGrp = readBalancedBracesAt(trimmed, cursor);
  if (!contentGrp) return [cleanCompanionLatex(trimmed, ctx)];

  const span = Math.max(1, Number.parseInt(spanGrp.value.trim(), 10) || 1);
  const cleaned = cleanCompanionLatex(contentGrp.value, ctx);
  return [cleaned, ...Array(Math.max(0, span - 1)).fill("")];
}

function extractTabularBody(tableBody: string): string | null {
  const startToken = "\\begin{tabular}";
  const startIdx = tableBody.indexOf(startToken);
  if (startIdx === -1) return null;

  let cursor = startIdx + startToken.length;
  while (cursor < tableBody.length && /\s/.test(tableBody[cursor])) {
    cursor += 1;
  }
  // Optional vertical alignment argument: \begin{tabular}[t]{...}
  if (tableBody[cursor] === "[") {
    const posGrp = readBracketGroupAt(tableBody, cursor);
    if (!posGrp) return null;
    cursor = posGrp.end;
    while (cursor < tableBody.length && /\s/.test(tableBody[cursor])) {
      cursor += 1;
    }
  }

  // Parse balanced column specification such as {@{}lrrrrr@{}} without stopping at inner braces.
  const colSpec = readBalancedBracesAt(tableBody, cursor);
  if (!colSpec) return null;

  const endIdx = tableBody.indexOf("\\end{tabular}", colSpec.end);
  if (endIdx === -1) return null;
  return tableBody.slice(colSpec.end, endIdx);
}

export function parseBooktabsTables(
  tex: string,
  ctx: LatexParseContext = {}
): { tables: CompanionReportTable[]; tableRefs: CompanionCrossRef[] } {
  const tables: CompanionReportTable[] = [];
  const tableRefs: CompanionCrossRef[] = [];
  const tableRe = /\\begin\{table\*?\}([\s\S]*?)\\end\{table\*?\}/g;
  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = tableRe.exec(tex)) !== null) {
    index += 1;
    const body = match[1];
    const captionGroup = extractBalancedGroup(body, "\\caption");
    const caption = captionGroup
      ? cleanCompanionLatex(captionGroup.value, ctx)
      : `Table ${index}`;

    const labelMatch = body.match(/\\label\{([^}]+)\}/);
    const label = labelMatch ? labelMatch[1].trim() : null;
    const domId = `table-${index}`;
    const id = label
      ? slugifyHeading(label.replace(/^tab:/, "")) || domId
      : domId;

    if (label) {
      tableRefs.push({
        kind: "table",
        number: index,
        label,
        domId,
      });
    }

    const tabularBody = extractTabularBody(body);
    if (tabularBody === null) continue;

    const topMid = tabularBody.split(/\\midrule/);
    const headerPart = (topMid[0] ?? "").replace(/\\toprule/g, "");
    const bodyParts = topMid
      .slice(1)
      .join("\n")
      .replace(/\\bottomrule[\s\S]*$/, "");

    const parseRowLines = (block: string): string[][] => {
      const out: string[][] = [];
      const uncommented = stripLatexComments(block);
      for (const rawLine of uncommented.split(/\\\\(?:\s*\[[^\]]*\])?/)) {
        const cleanedLine = rawLine
          .replace(/\\cmidrule(?:\([^)]*\))?\{[^}]*\}/g, "")
          .replace(/\\addlinespace(?:\[[^\]]*\])?/g, "")
          .replace(/\\(toprule|midrule|bottomrule|hline|cline\{[^}]*\})/g, "")
          .trim();
        if (!cleanedLine) continue;
        const rawCells = splitTabularCells(cleanedLine);
        const cells = rawCells.flatMap((c) => expandMulticolumnCell(c, ctx));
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
      tables.push({ id, number: index, label, domId, caption, columns, rows });
    }
  }

  return { tables, tableRefs };
}

function collectFigureMetadata(tex: string): {
  figureIds: string[];
  figureRefs: CompanionCrossRef[];
} {
  const figureIds: string[] = [];
  const figureRefs: CompanionCrossRef[] = [];
  const figEnvRe = /\\begin\{figure\*?\}([\s\S]*?)\\end\{figure\*?\}/g;
  let match: RegExpExecArray | null;
  let figNum = 0;

  while ((match = figEnvRe.exec(tex)) !== null) {
    const body = match[1];
    const incMatch = body.match(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/);
    const labelMatch = body.match(/\\label\{([^}]+)\}/);
    figNum += 1;

    const normalized = incMatch
      ? incMatch[1]
          .trim()
          .replace(/^figures\//, "")
          .replace(/\.(pdf|svg|png)$/i, "")
      : "";
    if (normalized && !figureIds.includes(normalized)) {
      figureIds.push(normalized);
    }

    if (labelMatch) {
      const label = labelMatch[1].trim();
      const domId = normalized
        ? `figure-${normalized}`
        : `figure-${slugifyHeading(label.replace(/^fig:/, "")) || figNum}`;
      figureRefs.push({
        kind: "figure",
        number: figNum,
        label,
        domId,
      });
    }
  }

  // Fallback for any \includegraphics outside a figure environment.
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

  return { figureIds, figureRefs };
}

function collectEquationRefs(docBody: string): CompanionCrossRef[] {
  const eqRefs: CompanionCrossRef[] = [];
  const eqRe = /\\begin\{(equation|align)(\*?)\}([\s\S]*?)\\end\{\1\2\}/g;
  let match: RegExpExecArray | null;
  let eqNum = 0;

  while ((match = eqRe.exec(docBody)) !== null) {
    const isStarred = match[2] === "*";
    if (isStarred) continue;
    eqNum += 1;
    const labelMatch = match[3].match(/\\label\{([^}]+)\}/);
    if (labelMatch) {
      eqRefs.push({
        kind: "equation",
        number: eqNum,
        label: labelMatch[1].trim(),
        domId: `equation-${eqNum}`,
      });
    }
  }
  return eqRefs;
}

function parseCompanionLatex(
  tex: string,
  bibIndex: ReadonlyMap<string, ParsedBibEntry> = new Map()
): {
  title: string;
  subtitle: string | null;
  abstract: string;
  sections: CompanionReportSection[];
  tables: CompanionReportTable[];
  figureIds: string[];
  crossRefs: CompanionCrossRef[];
} {
  const docStartMatch = tex.match(
    /\\begin\{document\}([\s\S]*?)(?:\\end\{document\}|$)/
  );
  const rawDocBody = docStartMatch ? docStartMatch[1] : tex;

  const { figureIds, figureRefs } = collectFigureMetadata(tex);
  const { tables: prelimTables, tableRefs } = parseBooktabsTables(tex, {
    bibIndex,
  });
  const equationRefs = collectEquationRefs(rawDocBody);

  const crossRefs: CompanionCrossRef[] = [
    ...figureRefs,
    ...tableRefs,
    ...equationRefs,
  ];
  const crossRefMap = new Map<string, CompanionCrossRef>();
  for (const ref of crossRefs) {
    crossRefMap.set(ref.label, ref);
  }
  const ctx: LatexParseContext = { bibIndex, crossRefs: crossRefMap };

  // Re-parse tables with full crossRefMap in case any caption references another table/figure.
  const { tables } =
    prelimTables.length > 0
      ? parseBooktabsTables(tex, ctx)
      : { tables: prelimTables };

  const titleGroup = extractBalancedGroup(tex, "\\title");
  let title = "Untitled technical report";
  let subtitle: string | null = null;
  if (titleGroup) {
    const parts = titleGroup.value
      .split(/\\\\(?:\[[^\]]*\])?/)
      .map((part) =>
        cleanCompanionLatex(
          part.replace(/\\(?:large|Large|small|normalsize)\b/g, ""),
          ctx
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
  const abstract = abstractMatch
    ? cleanCompanionLatex(abstractMatch[1], ctx).replace(/\s+/g, " ").trim()
    : "";

  const docBody = rawDocBody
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
      heading: cleanCompanionLatex(hm[3], ctx),
      start: hm.index,
      end: hm.index + hm[0].length,
    });
  }

  const sections: CompanionReportSection[] = [];
  const seenIds = new Map<string, number>();
  const equationCounter = { count: 0 };

  for (let i = 0; i < headingMatches.length; i += 1) {
    const current = headingMatches[i];
    const nextStart =
      i + 1 < headingMatches.length ? headingMatches[i + 1].start : docBody.length;
    const rawBody = docBody.slice(current.end, nextStart);
    const blocks = parseLatexBlocks(rawBody, ctx, equationCounter);
    const paragraphs = blocks.map(blockToPlainText).filter(Boolean);

    const base = slugifyHeading(current.heading) || "section";
    const count = seenIds.get(base) ?? 0;
    seenIds.set(base, count + 1);
    const id = count === 0 ? base : `${base}-${count}`;

    const section = {
      id,
      heading: current.heading,
      level: current.level,
      starred: current.starred,
      blocks,
    } as CompanionReportSection;
    // Keep `paragraphs` available for Server Component / Markdown / plain-text consumers
    // without duplicating every prose byte alongside `blocks` in serialized JSON.
    Object.defineProperty(section, "paragraphs", {
      value: paragraphs,
      enumerable: false,
      configurable: true,
    });

    sections.push(section);
  }

  return { title, subtitle, abstract, sections, tables, figureIds, crossRefs };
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
        const references = parseBibtex(referencesBibtex);
        const bibIndex = buildBibtexIndex(references);
        const claimLedgerSummary = summarizeClaimsLedger(
          claimsAsset.bytes.toString("utf8")
        );
        if (!claimLedgerSummary) return null;

        const parsedTex = parseCompanionLatex(latexContent, bibIndex);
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
          crossRefs: parsedTex.crossRefs,
          headings,
          figureIds: parsedTex.figureIds,
          figures: reportFigures,
          latexContent,
          referencesBibtex,
          references,
          referenceCount: references.length,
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
