import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  buildRelPathToHrefMap,
  listResearchDocuments,
  resolveRepoRoot,
  slugifyHeading,
  type ClaimLedger,
  type DocumentHeading,
  type DraftReference,
} from "./documents";
import {
  loadExcludedSystemsJson,
  loadProvenanceJson,
  loadZenodoJson,
  readPaperArtifact,
  type ExportFormat,
} from "./paper";
import { loadLiveCatalog } from "./results";
import { readDraft, regularText } from "./integrity";
import { currentDraftHashes, readVerification } from "./verification";
import {
  blockToPlainText,
  cleanCompanionLatex,
  loadCompanionPaperBundle,
  parseLatexBlocks,
  type CompanionCrossRef,
  type CompanionFigure,
  type CompanionPaperBundle,
  type CompanionReportPublication,
  type CompanionSectionBlock,
  type LatexInlineNode,
  type LatexMathNode,
} from "./companion-papers";
import {
  buildBibtexIndex,
  parseBibtex,
  type ParsedBibEntry,
} from "./bibtex";
import type { Discovery } from "./types";

export type {
  CompanionCrossRef,
  CompanionFigure,
  CompanionPaperBundle,
  CompanionReportPublication,
  CompanionSectionBlock,
  LatexInlineNode,
  LatexMathNode,
} from "./companion-papers";
export type { ParsedBibEntry } from "./bibtex";

export type PublicationTrack =
  | "companion-report"
  | "catalog-preprint"
  | "candidate-draft"
  | "technical-report";

export interface PublicationAuthor {
  name: string;
  affiliation: string;
}

export interface PublicationArtifact {
  id: string;
  label: string;
  filename: string;
  relPath: string;
  format: string;
  description: string;
  byteSize: number;
  sha256: string;
  downloadHref: string | null;
  exportFormat: ExportFormat | null;
}

export interface StructuredLatexTable {
  caption: string;
  columns: string[];
  rows: string[][];
  comments: string | null;
}

export interface StructuredLatexSection {
  id: string;
  heading: string;
  paragraphs: string[];
  blocks: CompanionSectionBlock[];
}

export interface StructuredLatexPreview {
  documentClass: string | null;
  title: string;
  authors: PublicationAuthor[];
  abstract: string;
  keywords: string[];
  sections: StructuredLatexSection[];
  tables: StructuredLatexTable[];
}

export interface CatalogPreprintPublication {
  track: "catalog-preprint";
  slug: string;
  href: string;
  title: string;
  manuscriptTitle: string;
  version: string;
  license: string;
  uploadType: string;
  date: string;
  generatedAtUtc: string | null;
  authors: PublicationAuthor[];
  status: "DRAFT_UNSUBMITTED";
  statusLabel: string;
  isUnsubmitted: boolean;
  description: string;
  abstractText: string;
  keywords: string[];
  notes: string;
  counts: {
    publishable: number;
    excluded: number;
    totalVetted: number;
  };
  exclusionReasonSummary: Array<{ reason: string; count: number }>;
  relPath: string;
  discoveriesTableRelPath: string | null;
  artifacts: PublicationArtifact[];
  bibtexCitation: string;
  referencesBibtex: string;
  references: ParsedBibEntry[];
  referenceCount: number;
  latexContent: string;
  discoveriesTableTex: string | null;
  latexPreview: StructuredLatexPreview;
  wordCount: number;
  readMinutes: number;
}

export interface CandidateDraftValidationMetrics {
  nBlocks: number | null;
  nTransits: number | null;
  orbitRmsMas: number | null;
  nullRmsMas: number | null;
  deltaLogScore: number | null;
  worstBlockDeltaLogScore: number | null;
}

export interface CandidateDraftCatalogJoin {
  designation: string | null;
  simbadId: string | null;
  tier: string;
  mode: string;
  classification: string;
  period: number;
  periodError: number;
  eccentricity: number;
  eccentricityError: number;
  semiMajorAxis: number;
  semiMajorAxisError: number;
  inclination: number;
  massFunction: number;
  m2: number | null;
  dbicVsJerk: number;
  nTransits: number;
  verificationStatus: string | null;
  starHref: string;
}

export interface CandidateDraftPublication {
  track: "candidate-draft";
  slug: string;
  href: string;
  libraryHref: string;
  sourceId: string;
  dossierSha256: string;
  policySha256: string | null;
  title: string;
  date: string;
  authors: PublicationAuthor[];
  status: string;
  statusLabel: string;
  isUnsubmitted: boolean;
  abstractExcerpt: string;
  claimScope: string;
  allowedClaims: string[];
  prohibitedClaims: string[];
  submissionBlockers: string[];
  claimLedger: ClaimLedger | null;
  references: DraftReference[];
  fileChecksums: Record<string, string>;
  heldOutValidation: CandidateDraftValidationMetrics;
  catalogEntry: CandidateDraftCatalogJoin | null;
  relPath: string;
  texRelPath: string | null;
  markdownContent: string;
  latexContent: string | null;
  latexPreview: StructuredLatexPreview | null;
  bibtexCitation: string;
  headings: DocumentHeading[];
  wordCount: number;
  readMinutes: number;
}

export type TechnicalReportType =
  | "Methods summary"
  | "Research strategy"
  | "Verification standard"
  | "Release report";

export interface TechnicalReportPublication {
  track: "technical-report";
  slug: string;
  href: string;
  libraryHref: string;
  researchHref: string | null;
  title: string;
  documentType: TechnicalReportType;
  date: string;
  authors: PublicationAuthor[];
  statusLabel: string;
  isUnsubmitted: boolean;
  summary: string;
  excerpt: string;
  relPath: string;
  bibtexCitation: string;
  markdownContent: string;
  headings: DocumentHeading[];
  wordCount: number;
  readMinutes: number;
}

export interface PublicationsCatalog {
  companionBundle: CompanionPaperBundle | null;
  companionReports: CompanionReportPublication[];
  companionFigures: CompanionFigure[];
  catalogPreprint: CatalogPreprintPublication | null;
  candidateDrafts: CandidateDraftPublication[];
  technicalReports: TechnicalReportPublication[];
  counts: {
    companionReports: number;
    companionFigures: number;
    preprints: number;
    candidateDrafts: number;
    technicalReports: number;
    total: number;
    publishableCatalogSystems: number;
    excludedCatalogSystems: number;
    totalVettedSystems: number;
  };
}

export type PublicationDetail =
  | {
      track: "companion-report";
      slug: string;
      href: string;
      title: string;
      date: string;
      authors: PublicationAuthor[];
      statusLabel: string;
      isUnsubmitted: boolean;
      abstractText: string;
      bibtexCitation: string;
      relPath: string;
      format: "latex";
      markdownContent: string;
      latexContent: string;
      latexPreview: null;
      headings: DocumentHeading[];
      pathToHref: Record<string, string>;
      wordCount: number;
      readMinutes: number;
      companionReport: CompanionReportPublication;
      report: TechnicalReportPublication;
    }
  | {
      track: "catalog-preprint";
      slug: string;
      href: string;
      title: string;
      date: string;
      authors: PublicationAuthor[];
      statusLabel: string;
      isUnsubmitted: boolean;
      abstractText: string;
      bibtexCitation: string;
      relPath: string;
      format: "latex";
      markdownContent: null;
      latexContent: string;
      latexPreview: StructuredLatexPreview;
      headings: DocumentHeading[];
      pathToHref: Record<string, string>;
      wordCount: number;
      readMinutes: number;
      preprint: CatalogPreprintPublication;
    }
  | {
      track: "candidate-draft";
      slug: string;
      href: string;
      title: string;
      date: string;
      authors: PublicationAuthor[];
      statusLabel: string;
      isUnsubmitted: boolean;
      abstractText: string;
      bibtexCitation: string;
      relPath: string;
      format: "markdown+latex";
      markdownContent: string;
      latexContent: string | null;
      latexPreview: StructuredLatexPreview | null;
      headings: DocumentHeading[];
      pathToHref: Record<string, string>;
      wordCount: number;
      readMinutes: number;
      draft: CandidateDraftPublication;
    }
  | {
      track: "technical-report";
      slug: string;
      href: string;
      title: string;
      date: string;
      authors: PublicationAuthor[];
      statusLabel: string;
      isUnsubmitted: boolean;
      abstractText: string;
      bibtexCitation: string;
      relPath: string;
      format: "markdown";
      markdownContent: string;
      latexContent: null;
      latexPreview: null;
      headings: DocumentHeading[];
      pathToHref: Record<string, string>;
      wordCount: number;
      readMinutes: number;
      report: TechnicalReportPublication;
    };

interface DraftManifest {
  author?: { name?: string; affiliation?: string };
  dossier_sha256?: string;
  policy_sha256?: string;
  files?: Record<string, string>;
  source_id?: string;
  status?: string;
}

interface TechnicalReportSpec {
  slug: string;
  relPath: string;
  documentType: TechnicalReportType;
  statusLabel: string;
  researchSlug: string | null;
  summary: string;
  fallbackDate: string;
}

const PREPRINT_SLUG = "gaia-dr4-orbit-candidates-rnaas";

const TECHNICAL_REPORT_SPECS: readonly TechnicalReportSpec[] = [
  {
    slug: "academic-evidence-audit-2026-12-13",
    relPath: "results/academic-2026-12-13/README.md",
    documentType: "Release report",
    statusLabel: "Tracked audit snapshot",
    researchSlug: "academic-scholarly-papers-2026-12-13",
    summary:
      "Sealed 13 December 2026 replay covering 167 screened sources, 48 primary passes, 12 explicit fit errors, zero qualified drafts, unresolved joint-chain autocorrelation tails, and 100-trial null calibration bounds.",
    fallbackDate: "2026-12-13",
  },
  {
    slug: "scholarly-review-2026-12-13",
    relPath: "results/scholarly-2026-12-13/README.md",
    documentType: "Release report",
    statusLabel: "Tracked scholarly snapshot",
    researchSlug: "academic-scholarly-papers-2026-12-13",
    summary:
      "Sealed prior-work and release-readiness audit of 48 primary screening passes across three Gaia orbit tables (33 reported orbits, 15 without in-scope matches), Crossref and arXiv query receipts, and five curated case comparisons.",
    fallbackDate: "2026-12-13",
  },
  {
    slug: "critical-academic-audit-2026-12-13",
    relPath: "docs/academic-audit-2026-12-13/README.md",
    documentType: "Verification standard",
    statusLabel: "Project audit standard",
    researchSlug: "academic-scholarly-papers-2026-12-13",
    summary:
      "Module-by-module academic audit covering solver convergence gates, exact observation masks, autocorrelation diagnostics, content-bound caching, read-only web boundaries, and acceptance tests.",
    fallbackDate: "2026-12-13",
  },
  {
    slug: "scholarly-review-standard-2026-12-13",
    relPath: "docs/scholarly-review-2026-12-13/README.md",
    documentType: "Verification standard",
    statusLabel: "Project review standard",
    researchSlug: "academic-scholarly-papers-2026-12-13",
    summary:
      "Five-question scholarly review standard separating source identity, PRISMA-S literature logging, claim-specific prior comparison, reproducibility checks, and non-peer-reviewed RNAAS format rules.",
    fallbackDate: "2026-12-13",
  },
  {
    slug: "methods-summary",
    relPath: "results/paper/methods_summary.md",
    documentType: "Methods summary",
    statusLabel: "Tracked methods report",
    researchSlug: null,
    summary:
      "Concise specification of the Gaia DR4 transit-collapse pipeline, 12p/13p/14p variable-projection orbit solvers, posterior sampling, parallax zero-point and perspective-acceleration systematics budget, and ten-pillar verification checks.",
    fallbackDate: "2026-12-13",
  },
  {
    slug: "research-strategy-2026-12-12",
    relPath: "docs/research-2026-12-12/README.md",
    documentType: "Research strategy",
    statusLabel: "Tracked strategy review",
    researchSlug: "research-2026-12-12",
    summary:
      "Comparative evaluation of orbitize!, orvara, The Joker, PHOEBE, ellc, and Gaia VIMO defining work packages R1-R7 and falsifiable calibration gates before expanding search volume.",
    fallbackDate: "2026-12-12",
  },
  {
    slug: "verification-standards-2026-12-12",
    relPath: "docs/verification-standards-2026-12-12/README.md",
    documentType: "Verification standard",
    statusLabel: "Project policy standard",
    researchSlug: "verification-standards-2026-12-12",
    summary:
      "Policy specification built from 17 primary astronomical, statistical, and AAS publication sources governing READY vs BLOCKED draft qualification, chronological holdout tests, and IVOA/FAIR provenance.",
    fallbackDate: "2026-12-12",
  },
  {
    slug: "triple-stars-run-2026-12-27",
    relPath: "results/triple-stars-2026-12-27/README.md",
    documentType: "Release report",
    statusLabel: "Tracked discovery report",
    researchSlug: "triple-stars-2026-12-27",
    summary:
      "A search for three stars that all eclipse: two known triples found again and a second new candidate.",
    fallbackDate: "2026-12-27",
  },
  {
    slug: "drip-finds-run-2026-12-27",
    relPath: "results/drip-finds-2026-12-27/README.md",
    documentType: "Release report",
    statusLabel: "Tracked discovery report",
    researchSlug: "drip-finds-2026-12-27",
    summary:
      "A triple star candidate with an event near 22 January 2027, and 35 more eclipsing stars from the drip engine.",
    fallbackDate: "2026-12-27",
  },
  {
    slug: "eclipse-calendar-run-2026-12-27",
    relPath: "results/eclipse-calendar-2026-12-27/README.md",
    documentType: "Release report",
    statusLabel: "Tracked discovery report",
    researchSlug: "eclipse-calendar-2026-12-27",
    summary:
      "Pixel test, eclipse times and a 2027 calendar for the 163 eclipsing stars without an earlier record in our search.",
    fallbackDate: "2026-12-27",
  },
  {
    slug: "predicted-eclipses-run-2026-12-27",
    relPath: "results/predicted-eclipses-2026-12-27/README.md",
    documentType: "Release report",
    statusLabel: "Tracked discovery report",
    researchSlug: "predicted-eclipses-2026-12-27",
    summary:
      "Eclipse dates calculated from Gaia DR4 orbits and found in TESS light curves: 922 stars, 163 of them without an earlier record in our search.",
    fallbackDate: "2026-12-27",
  },
  {
    slug: "deep-timing-run-2026-12-27",
    relPath: "results/deep-timing-2026-12-27/README.md",
    documentType: "Release report",
    statusLabel: "Tracked discovery report",
    researchSlug: "deep-timing-2026-12-27",
    summary:
      "TESS timing of 31,643 stars with lighter companions, with 15 companion signals that fit the Gaia DR4 orbit at the measured phase.",
    fallbackDate: "2026-12-27",
  },
  {
    slug: "multi-clock-run-2026-12-27",
    relPath: "results/multi-clock-2026-12-27/README.md",
    documentType: "Release report",
    statusLabel: "Tracked discovery report",
    researchSlug: "multi-clock-2026-12-27",
    summary:
      "TESS timing of up to six signals per star against Gaia DR4 orbits, with 18 companions weighed by several signals and 31 new companion signals.",
    fallbackDate: "2026-12-27",
  },
  {
    slug: "pair-clock-run-2026-12-25",
    relPath: "results/pair-clock-2026-12-25/README.md",
    documentType: "Release report",
    statusLabel: "Tracked discovery report",
    researchSlug: "pair-clock-2026-12-25",
    summary:
      "TESS timing of 11,108 heavy companions against their Gaia DR4 orbits, with 101 confirmed companion signals and their arrival times.",
    fallbackDate: "2026-12-25",
  },
  {
    slug: "orbit-census-run-2026-12-25",
    relPath: "results/orbit-census-2026-12-25/README.md",
    documentType: "Release report",
    statusLabel: "Tracked discovery report",
    researchSlug: "orbit-census-2026-12-25",
    summary:
      "Companion light in 334,802 Gaia DR4 orbits, with 863 hidden close-pair candidates, 19 dark companions and an eclipse check.",
    fallbackDate: "2026-12-25",
  },
  {
    slug: "sb1-light-run-2026-12-25",
    relPath: "results/sb1-light-2026-12-25/README.md",
    documentType: "Release report",
    statusLabel: "Tracked discovery report",
    researchSlug: "sb1-light-2026-12-25",
    summary:
      "Companion light in 151 published Gaia compact-object candidates, with a dark control sample and new inclinations for published white dwarf binaries.",
    fallbackDate: "2026-12-25",
  },
  {
    slug: "dilution-run-2026-12-25",
    relPath: "results/dilution-2026-12-25/README.md",
    documentType: "Release report",
    statusLabel: "Tracked discovery report",
    researchSlug: "dilution-2026-12-25",
    summary:
      "Companion light for 104 Gaia DR4 stars, the inclination and light limit of the white dwarf binary J1111+5515, and the white dwarf candidate HD 54621.",
    fallbackDate: "2026-12-25",
  },
  {
    slug: "broadening-run-2026-12-12",
    relPath: "results/broadening-2026-12-12/README.md",
    documentType: "Release report",
    statusLabel: "Tracked discovery report",
    researchSlug: "broadening-2026-12-12",
    summary:
      "End-to-end record of the broadened 66-target Gaia DR4 CDN VOParquet run, 12 passing orbits (BH-039 through BH-050), white-dwarf and M-dwarf null yields, prior-catalog audits, and submission exclusion accounting.",
    fallbackDate: "2026-12-12",
  },
  {
    slug: "engine-release-2026-12-12",
    relPath: "results/release-2026-12-12/README.md",
    documentType: "Release report",
    statusLabel: "Tracked validation report",
    researchSlug: "release-2026-12-12",
    summary:
      "Validation report covering exact CCD/RV observation masks, Gaia BH3 forward-model parity with orbitize!, 728-trial primary-plus-residual calibration, and chronological VIMO eclipse-motion benchmarks.",
    fallbackDate: "2026-12-12",
  },
];

function sha256File(absPath: string): string {
  const buf = fs.readFileSync(absPath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function unescapeMarkdownText(text: string): string {
  return text
    .replace(/\\([_*()[\]])/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTitleFromMarkdown(md: string, fallback: string): string {
  for (const rawLine of md.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("# ")) {
      return unescapeMarkdownText(line.slice(2));
    }
  }
  return fallback;
}

function extractSectionTextFromMarkdown(md: string, headingName: string): string | null {
  const lines = md.split(/\r?\n/);
  const target = headingName.trim().toLowerCase();
  let capturing = false;
  const collected: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith("## ")) {
      if (capturing) break;
      const heading = unescapeMarkdownText(line.slice(3)).toLowerCase();
      if (heading === target) {
        capturing = true;
      }
      continue;
    }
    if (capturing) {
      if (line.startsWith("#")) break;
      collected.push(line);
    }
  }

  const joined = unescapeMarkdownText(collected.filter(Boolean).join(" "));
  return joined || null;
}

function extractHeadingsFromMarkdown(md: string): DocumentHeading[] {
  const headings: DocumentHeading[] = [];
  const seen = new Map<string, number>();
  let inCode = false;

  for (const rawLine of md.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("```")) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;

    let level: 2 | 3 | null = null;
    let rawText = "";
    if (line.startsWith("## ")) {
      level = 2;
      rawText = line.slice(3);
    } else if (line.startsWith("### ")) {
      level = 3;
      rawText = line.slice(4);
    }
    if (level !== null) {
      const text = unescapeMarkdownText(rawText);
      const base = slugifyHeading(text) || "section";
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      const id = count === 0 ? base : `${base}-${count}`;
      headings.push({ level, text, id });
    }
  }

  return headings;
}

function countWords(text: string): number {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;
}

function formatBibtexAuthor(name: string): string {
  const cleaned = name.trim();
  if (!cleaned || cleaned.includes(",")) return cleaned;
  const parts = cleaned.split(/\s+/);
  if (parts.length < 2) return cleaned;
  const family = parts[parts.length - 1];
  const given = parts.slice(0, -1).join(" ");
  return `${family}, ${given}`;
}

function extractBibtexSurname(name: string): string {
  const parts = name.trim().split(/\s+/);
  const raw = parts.length > 0 ? parts[parts.length - 1] : "starbuster";
  return raw.toLowerCase().replace(/[^a-z0-9]/g, "") || "starbuster";
}

function extractBalancedArgs(input: string, command: string): string[] {
  const results: string[] = [];
  const token = `${command}{`;
  let cursor = 0;

  while (cursor < input.length) {
    const start = input.indexOf(token, cursor);
    if (start === -1) break;
    let i = start + token.length;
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
    if (depth === 0) {
      results.push(input.slice(start + token.length, i - 1));
    }
    cursor = i;
  }

  return results;
}

function cleanLatexText(
  raw: string,
  bibIndex: ReadonlyMap<string, ParsedBibEntry> = new Map()
): string {
  // Normalize AASTeX asymmetric error intervals before passing through the shared LaTeX parser.
  const preNormalized = raw.replace(
    /\$([^$]+)\$/g,
    (full, math: string) => {
      if (!/\^\{\+[^}]+\}_\{-[^}]+\}/.test(math)) return full;
      const converted = math.replace(
        /\^\{\+([^}]+)\}_\{-([^}]+)\}/g,
        (_m, hi: string, lo: string) =>
          hi === lo ? ` \\pm ${hi}` : ` (+${hi}/-${lo})`
      );
      return `$${converted}$`;
    }
  );
  return cleanCompanionLatex(preNormalized, { bibIndex });
}

function parseDeluxeTables(
  tex: string,
  bibIndex: ReadonlyMap<string, ParsedBibEntry> = new Map()
): StructuredLatexTable[] {
  const tables: StructuredLatexTable[] = [];
  const tableRe = /\\begin\{deluxetable\*?\}([\s\S]*?)\\end\{deluxetable\*?\}/g;
  let match: RegExpExecArray | null;

  while ((match = tableRe.exec(tex)) !== null) {
    const body = match[1];
    const captions = extractBalancedArgs(body, "\\tablecaption");
    const caption = captions[0] ? cleanLatexText(captions[0], bibIndex) : "Table";

    const heads = extractBalancedArgs(body, "\\tablehead");
    const colHeadMatches = heads[0]
      ? extractBalancedArgs(heads[0], "\\colhead").map((c) =>
          cleanLatexText(c, bibIndex)
        )
      : [];

    // Merge optional second unit row in \tablehead into column labels when paired.
    let columns: string[] = colHeadMatches;
    if (colHeadMatches.length > 0 && colHeadMatches.length % 2 === 0) {
      const half = colHeadMatches.length / 2;
      const firstHalf = colHeadMatches.slice(0, half);
      const secondHalf = colHeadMatches.slice(half);
      const looksLikeUnits = secondHalf.every(
        (u) => u === "" || /^\([^)]+\)$/.test(u)
      );
      if (looksLikeUnits) {
        columns = firstHalf.map((name, idx) =>
          secondHalf[idx] ? `${name} ${secondHalf[idx]}` : name
        );
      }
    }

    const dataMatch = body.match(/\\startdata([\s\S]*?)\\enddata/);
    const rows: string[][] = [];
    if (dataMatch) {
      for (const rawLine of dataMatch[1].split(/\r?\n/)) {
        const trimmed = rawLine.trim();
        if (!trimmed || trimmed.startsWith("%")) continue;
        const withoutBreak = trimmed.replace(/\\\\\s*$/, "");
        const cells = withoutBreak
          .split("&")
          .map((cell) => cleanLatexText(cell, bibIndex));
        if (cells.length > 0 && cells.some(Boolean)) {
          rows.push(cells);
        }
      }
    }

    const commentArgs = extractBalancedArgs(body, "\\tablecomments");
    const comments = commentArgs[0]
      ? cleanLatexText(commentArgs[0], bibIndex)
      : null;

    tables.push({ caption, columns, rows, comments });
  }

  return tables;
}

export function parseLatexManuscript(
  tex: string,
  bibIndex: ReadonlyMap<string, ParsedBibEntry> = new Map()
): StructuredLatexPreview {
  const docClassMatch = tex.match(/\\documentclass(?:\[([^\]]*)\])?\{([^}]+)\}/);
  const documentClass = docClassMatch
    ? docClassMatch[1]
      ? `${docClassMatch[2]} [${docClassMatch[1]}]`
      : docClassMatch[2]
    : null;

  const titleMatch = tex.match(/\\title\{([\s\S]*?)\}/);
  const title = titleMatch
    ? cleanLatexText(titleMatch[1], bibIndex)
    : "Untitled manuscript";

  const authorNames = Array.from(tex.matchAll(/\\author\{([^}]+)\}/g)).map((m) =>
    cleanLatexText(m[1], bibIndex)
  );
  const affiliations = Array.from(tex.matchAll(/\\affiliation\{([^}]+)\}/g)).map(
    (m) => cleanLatexText(m[1], bibIndex)
  );
  const authors: PublicationAuthor[] = authorNames.map((name, idx) => ({
    name,
    affiliation: affiliations[idx] ?? affiliations[0] ?? "",
  }));

  const abstractMatch = tex.match(/\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/);
  const abstract = abstractMatch
    ? cleanLatexText(abstractMatch[1], bibIndex).replace(/\s+/g, " ").trim()
    : "";

  const keywordsMatch = tex.match(/\\keywords\{([\s\S]*?)\}/);
  const keywords = keywordsMatch
    ? cleanLatexText(keywordsMatch[1], bibIndex)
        .split(/\s*—\s*/)
        .map((k) => k.trim())
        .filter(Boolean)
    : [];

  const tables = parseDeluxeTables(tex, bibIndex);

  const tableCrossRefs = new Map<string, CompanionCrossRef>();
  let tableIdx = 0;
  for (const tblMatch of tex.matchAll(
    /\\begin\{deluxetable\*?\}([\s\S]*?)\\end\{deluxetable\*?\}/g
  )) {
    tableIdx += 1;
    const lbl = tblMatch[1].match(/\\label\{([^}]+)\}/);
    if (lbl) {
      tableCrossRefs.set(lbl[1].trim(), {
        kind: "table",
        number: tableIdx,
        label: lbl[1].trim(),
        domId: `table-${tableIdx}`,
      });
    }
  }
  const ctx = { bibIndex, crossRefs: tableCrossRefs };
  const equationCounter = { count: 0 };

  // Strip tables and bibliography commands before splitting sections.
  const withoutTables = tex
    .replace(/\\begin\{deluxetable\*?\}[\s\S]*?\\end\{deluxetable\*?\}/g, "")
    .replace(/\\bibliography\{[^}]*\}/g, "")
    .replace(/\\bibliographystyle\{[^}]*\}/g, "")
    .replace(/\\end\{document\}[\s\S]*$/, "");

  const sections: StructuredLatexSection[] = [];
  const seen = new Map<string, number>();
  const sectionRe = /\\section\{([^}]+)\}([\s\S]*?)(?=\\section\{|$)/g;
  let secMatch: RegExpExecArray | null;

  while ((secMatch = sectionRe.exec(withoutTables)) !== null) {
    const heading = cleanLatexText(secMatch[1], bibIndex);
    const body = secMatch[2];
    const base = slugifyHeading(heading) || "section";
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    const id = count === 0 ? base : `${base}-${count}`;

    const blocks = parseLatexBlocks(body, ctx, equationCounter);
    const paragraphs = blocks.map(blockToPlainText).filter(Boolean);

    sections.push({ id, heading, paragraphs, blocks });
  }

  if (sections.length === 0) {
    const afterAbstractMatch = withoutTables.match(/\\end\{abstract\}([\s\S]*)$/);
    const afterBeginMatch = withoutTables.match(/\\begin\{document\}([\s\S]*)$/);
    const rawBody = afterAbstractMatch
      ? afterAbstractMatch[1]
      : (afterBeginMatch ? afterBeginMatch[1] : withoutTables)
          .replace(/\\title\{[\s\S]*?\}/g, "")
          .replace(/\\author\{[^}]*\}/g, "")
          .replace(/\\affiliation\{[^}]*\}/g, "")
          .replace(/\\keywords\{[\s\S]*?\}/g, "");
    const blocks = parseLatexBlocks(rawBody, ctx, equationCounter);
    const paragraphs = blocks.map(blockToPlainText).filter(Boolean);
    if (paragraphs.length > 0) {
      sections.push({
        id: "manuscript-text",
        heading: "Manuscript text",
        paragraphs,
        blocks,
      });
    }
  }

  return {
    documentClass,
    title,
    authors,
    abstract,
    keywords,
    sections,
    tables,
  };
}

function parseSha256Sums(content: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^([0-9a-f]{64})\s+(.+)$/i);
    if (match) {
      map[match[2].trim()] = match[1].toLowerCase();
    }
  }
  return map;
}

function loadCatalogPreprint(repoRoot: string): CatalogPreprintPublication | null {
  const rnaas = readPaperArtifact("rnaas");
  const excludedPayload = loadExcludedSystemsJson();
  if (!rnaas || !excludedPayload) return null;

  const zenodo = loadZenodoJson();
  const provenance = loadProvenanceJson();
  const submissionBib = readPaperArtifact("submission-bibtex");
  const referencesBib = submissionBib ?? readPaperArtifact("bibtex");
  const referencesBibtex = referencesBib?.content ?? "";
  const references = parseBibtex(referencesBibtex);
  const bibIndex = buildBibtexIndex(references);
  const checksumsArtifact = readPaperArtifact("checksums");
  const discoveriesTable = readPaperArtifact("latex");

  const shaMap = checksumsArtifact ? parseSha256Sums(checksumsArtifact.content) : {};
  const latexPreview = parseLatexManuscript(rnaas.content, bibIndex);

  const zenodoCreators = Array.isArray(zenodo?.creators)
    ? (zenodo.creators as Array<{ name?: string; affiliation?: string }>)
        .filter((c) => typeof c?.name === "string" && c.name.trim().length > 0)
        .map((c) => ({
          name: String(c.name).trim(),
          affiliation: typeof c.affiliation === "string" ? c.affiliation.trim() : "",
        }))
    : [];
  const authors =
    zenodoCreators.length > 0 ? zenodoCreators : latexPreview.authors;

  const title =
    typeof zenodo?.title === "string" && zenodo.title.trim()
      ? zenodo.title.trim()
      : latexPreview.title;
  const version =
    typeof zenodo?.version === "string" && zenodo.version.trim()
      ? zenodo.version.trim()
      : "0.1.0";
  const license =
    typeof zenodo?.license === "string" && zenodo.license.trim()
      ? zenodo.license.trim()
      : "CC-BY-4.0";
  const uploadType =
    typeof zenodo?.upload_type === "string" && zenodo.upload_type.trim()
      ? zenodo.upload_type.trim()
      : "dataset";
  const description =
    typeof zenodo?.description === "string" && zenodo.description.trim()
      ? zenodo.description.trim()
      : latexPreview.abstract;
  const notes =
    typeof zenodo?.notes === "string" && zenodo.notes.trim()
      ? zenodo.notes.trim()
      : "";
  const zenodoKeywords = Array.isArray(zenodo?.keywords)
    ? (zenodo.keywords as unknown[])
        .filter((k): k is string => typeof k === "string" && k.trim().length > 0)
        .map((k) => k.trim())
    : [];
  const keywords =
    zenodoKeywords.length > 0 ? zenodoKeywords : latexPreview.keywords;

  const generatedAtUtc =
    typeof excludedPayload?.generated_at_utc === "string"
      ? excludedPayload.generated_at_utc
      : typeof provenance?.generated_utc === "string"
        ? provenance.generated_utc
        : null;
  const date = generatedAtUtc ? generatedAtUtc.slice(0, 10) : "2026-12-13";
  const year = date.slice(0, 4);

  const publishable = Number(excludedPayload?.n_publishable ?? 0);
  const excluded = Number(excludedPayload?.n_excluded ?? 0);
  const totalVetted = Number(excludedPayload?.n_total_vetted ?? publishable + excluded);

  const reasonCounts = new Map<string, number>();
  if (Array.isArray(excludedPayload?.excluded)) {
    for (const row of excludedPayload.excluded as Array<{
      exclusion_reasons?: unknown;
    }>) {
      if (!Array.isArray(row.exclusion_reasons)) continue;
      for (const reason of row.exclusion_reasons) {
        if (typeof reason === "string" && reason.trim()) {
          reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
        }
      }
    }
  }
  const exclusionReasonSummary = Array.from(reasonCounts.entries())
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));

  const artifactSpecs: Array<{
    id: string;
    label: string;
    relPath: string;
    format: string;
    description: string;
    exportFormat: ExportFormat | null;
  }> = [
    {
      id: "rnaas-manuscript",
      label: "RNAAS manuscript draft",
      relPath: "results/submission/manuscript_rnaas.tex",
      format: latexPreview.documentClass
        ? `AASTeX (${latexPreview.documentClass}, .tex)`
        : "LaTeX (.tex)",
      description:
        "Unsubmitted Research Note manuscript source. Review the candidate selection and author requirements before use.",
      exportFormat: "rnaas",
    },
    {
      id: "publishable-ecsv",
      label: "Draft catalog (ECSV)",
      relPath: "results/submission/catalog_publishable.ecsv",
      format: "Astropy ECSV 1.0",
      description:
        "Machine-readable table of candidates included in this draft.",
      exportFormat: "publishable-ecsv",
    },
    {
      id: "publishable-votable",
      label: "Draft catalog (VOTable)",
      relPath: "results/submission/catalog_publishable.vot",
      format: "IVOA VOTable 1.4",
      description:
        "Standards-compliant XML table for TOPCAT, Aladin, and Virtual Observatory workflows.",
      exportFormat: "publishable-votable",
    },
    {
      id: "discoveries-table-tex",
      label: "Full vetted catalog table",
      relPath: "results/paper/discoveries_table.tex",
      format: "AASTeX deluxetable (.tex)",
      description:
        "Complete AASTeX deluxetable spanning all vetted primary candidates exported in results/paper/.",
      exportFormat: "latex",
    },
    {
      id: "excluded-systems",
      label: "Excluded systems manifest",
      relPath: "results/submission/excluded_systems.json",
      format: "JSON",
      description:
        "Transparent record of every vetted system held out of the strict submission subset with machine-readable reasons.",
      exportFormat: "excluded",
    },
    {
      id: "references-bib",
      label: "BibTeX bibliography",
      relPath: "results/submission/references.bib",
      format: "BibTeX (.bib)",
      description:
        "Citation entries for Gaia Mission, Gaia DR4, Gaia NSS, SIMBAD, Lindegren et al. (2021), Golub & Pereyra (1973), Goodman & Weare (2010), and Astropy.",
      exportFormat: "submission-bibtex",
    },
    {
      id: "zenodo-metadata",
      label: "Zenodo deposit metadata",
      relPath: "results/submission/.zenodo.json",
      format: "JSON",
      description:
        "Dataset authorship, license, keywords, and archive provenance metadata prepared for Zenodo deposit.",
      exportFormat: "zenodo",
    },
    {
      id: "sha256sums",
      label: "SHA-256 integrity manifest",
      relPath: "results/submission/SHA256SUMS.txt",
      format: "SHA-256 text",
      description:
        "Cryptographic digests verifying every file in the submission bundle.",
      exportFormat: "checksums",
    },
  ];

  const artifacts: PublicationArtifact[] = [];
  for (const spec of artifactSpecs) {
    const absPath = path.resolve(repoRoot, spec.relPath);
    if (!absPath.startsWith(repoRoot + path.sep) || !fs.existsSync(absPath)) {
      continue;
    }
    const stat = fs.statSync(absPath);
    const filename = path.basename(absPath);
    const sha256 =
      spec.relPath.startsWith("results/submission/") && shaMap[filename]
        ? shaMap[filename]
        : sha256File(absPath);
    artifacts.push({
      id: spec.id,
      label: spec.label,
      filename,
      relPath: spec.relPath,
      format: spec.format,
      description: spec.description,
      byteSize: stat.size,
      sha256,
      downloadHref: spec.exportFormat ? `/api/export/${spec.exportFormat}` : null,
      exportFormat: spec.exportFormat,
    });
  }

  const primaryAuthor = authors[0]?.name ?? "Oddur Sigurdsson";
  const primaryAffiliation = authors[0]?.affiliation ?? "Serre AI";
  const bibAuthors = authors.map((a) => formatBibtexAuthor(a.name)).join(" and ");
  const bibKey = `${extractBibtexSurname(primaryAuthor)}${year}_starbuster_dr4_catalog`;

  const bibtexCitation = [
    `@misc{${bibKey},`,
    `  author = {${bibAuthors}},`,
    `  title = {{${title}}},`,
    `  year = {${year}},`,
    `  version = {${version}},`,
    `  note = {Unsubmitted RNAAS manuscript draft and Gaia DR4 orbit catalog bundle (${publishable} included, ${excluded} excluded of ${totalVetted} screening passes); ${primaryAffiliation}; license ${license}},`,
    `}`,
  ].join("\n");

  const plainProse = [
    latexPreview.abstract,
    ...latexPreview.sections.flatMap((s) => s.paragraphs),
  ].join(" ");
  const wordCount = countWords(plainProse);
  const readMinutes = Math.max(1, Math.round(wordCount / 220));

  return {
    track: "catalog-preprint",
    slug: PREPRINT_SLUG,
    href: `/publications/${PREPRINT_SLUG}`,
    title,
    manuscriptTitle: latexPreview.title,
    version,
    license,
    uploadType,
    date,
    generatedAtUtc,
    authors,
    status: "DRAFT_UNSUBMITTED",
    statusLabel: "Draft — unsubmitted",
    isUnsubmitted: true,
    description,
    abstractText: latexPreview.abstract,
    keywords,
    notes,
    counts: {
      publishable,
      excluded,
      totalVetted,
    },
    exclusionReasonSummary,
    relPath: "results/submission/manuscript_rnaas.tex",
    discoveriesTableRelPath: discoveriesTable
      ? "results/paper/discoveries_table.tex"
      : null,
    artifacts,
    bibtexCitation,
    referencesBibtex,
    references,
    referenceCount: references.length,
    latexContent: rnaas.content,
    discoveriesTableTex: discoveriesTable?.content ?? null,
    latexPreview,
    wordCount,
    readMinutes,
  };
}

function getFactNumber(ledger: ClaimLedger | null, pointer: string): number | null {
  if (!ledger) return null;
  const entry = ledger.facts.find((f) => f.pointer === pointer);
  if (!entry) return null;
  return typeof entry.value === "number" && Number.isFinite(entry.value)
    ? entry.value
    : null;
}

function loadCandidateDrafts(
  repoRoot: string,
  discoveriesById: Map<string, Discovery>
): CandidateDraftPublication[] {
  const resultsDir = path.join(repoRoot, "results");
  if (!fs.existsSync(resultsDir)) return [];

  const report = readVerification();
  if (typeof report === "string") return [];
  const currentHashes = currentDraftHashes(report);
  if (currentHashes.size === 0) return [];

  const draftRoots: Array<{ dir: string; runDate: string }> = [];
  const writerDir = path.join(resultsDir, "writer");
  if (fs.existsSync(writerDir)) {
    draftRoots.push({
      dir: writerDir,
      runDate: report.generated_at ? report.generated_at.slice(0, 10) : "2026-12-12",
    });
  }

  const verificationDirs = fs
    .readdirSync(resultsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("verification-"))
    .map((entry) => entry.name)
    .sort()
    .reverse();

  for (const runDirName of verificationDirs) {
    const draftsRoot = path.join(resultsDir, runDirName, "drafts");
    if (!fs.existsSync(draftsRoot)) continue;
    const dateMatch = runDirName.match(/(\d{4}-\d{2}-\d{2})/);
    draftRoots.push({
      dir: draftsRoot,
      runDate: dateMatch ? dateMatch[1] : "2026-12-12",
    });
  }

  const seenHashes = new Set<string>();
  const drafts: CandidateDraftPublication[] = [];

  for (const { dir: draftsRoot, runDate } of draftRoots) {
    const year = runDate.slice(0, 4);

    for (const sourceEntry of fs.readdirSync(draftsRoot, { withFileTypes: true })) {
      if (!sourceEntry.isDirectory() || !/^\d+$/.test(sourceEntry.name)) continue;
      const sourceId = sourceEntry.name;
      const expectedHash = currentHashes.get(sourceId);
      if (!expectedHash) continue;
      const sourceDir = path.join(draftsRoot, sourceId);

      for (const hashEntry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
        if (!hashEntry.isDirectory() || hashEntry.name !== expectedHash) {
          continue;
        }
        if (seenHashes.has(hashEntry.name)) continue;

        const dossierDir = path.join(sourceDir, hashEntry.name);
        const verifiedDraft = readDraft(dossierDir, sourceId, hashEntry.name);
        if (!verifiedDraft || verifiedDraft.policy !== report.policy_sha256) {
          continue;
        }
        seenHashes.add(hashEntry.name);

        const mdPath = path.join(dossierDir, "manuscript.md");
        const texPath = path.join(dossierDir, "manuscript.tex");
        const markdownContent = verifiedDraft.content;
        const latexContent = regularText(dossierDir, "manuscript.tex");
        const latexPreview = latexContent
          ? parseLatexManuscript(latexContent)
          : null;
        const claimLedger: ClaimLedger | null = verifiedDraft.ledger ?? null;
        const references: DraftReference[] = verifiedDraft.references ?? [];

        let manifest: DraftManifest | null = null;
        const rawManifest = regularText(dossierDir, "manifest.json");
        if (rawManifest) {
          try {
            manifest = JSON.parse(rawManifest) as DraftManifest;
          } catch {
            manifest = null;
          }
        }

        const dossierSha256 =
          manifest?.dossier_sha256 ??
          claimLedger?.dossier_sha256 ??
          hashEntry.name;
        const slug = `draft-${sourceId}-${dossierSha256.slice(0, 8)}`;
        const title = extractTitleFromMarkdown(
          markdownContent,
          `Candidate orbital solution for Gaia DR4 source ${sourceId}`
        );
        const abstractExcerpt =
          extractSectionTextFromMarkdown(markdownContent, "Abstract") ??
          latexPreview?.abstract ??
          "";

        const authorName = manifest?.author?.name?.trim() || "Oddur Sigurdsson";
        const authorAffiliation =
          manifest?.author?.affiliation?.trim() || "Serre AI";
        const authors: PublicationAuthor[] = [
          { name: authorName, affiliation: authorAffiliation },
        ];

        const status = manifest?.status ?? "DRAFT_UNSUBMITTED";
        const isUnsubmitted = status !== "PUBLISHED";
        const statusLabel =
          status === "DRAFT_UNSUBMITTED"
            ? "Research draft — unsubmitted"
            : status.replace(/_/g, " ");

        const disc = discoveriesById.get(sourceId) ?? null;
        const catalogEntry: CandidateDraftCatalogJoin | null = disc
          ? {
              designation: disc.designation ?? null,
              simbadId: disc.simbad_id
                ? disc.simbad_id.replace(/\s+/g, " ").trim()
                : null,
              tier: disc.tier,
              mode: disc.mode,
              classification: disc.classification,
              period: disc.period,
              periodError: disc.period_error,
              eccentricity: disc.eccentricity,
              eccentricityError: disc.eccentricity_error,
              semiMajorAxis: disc.semi_major_axis,
              semiMajorAxisError: disc.semi_major_axis_error,
              inclination: disc.inclination,
              massFunction: disc.mass_function,
              m2: typeof disc.m2 === "number" && Number.isFinite(disc.m2) ? disc.m2 : null,
              dbicVsJerk: disc.dbic_vs_jerk,
              nTransits: disc.n_transits,
              verificationStatus: disc.verification?.overall_status ?? null,
              starHref: `/star/${sourceId}`,
            }
          : null;

        const heldOutValidation: CandidateDraftValidationMetrics = {
          nBlocks: getFactNumber(claimLedger, "/validation/n_completed"),
          nTransits: getFactNumber(claimLedger, "/validation/n_transits"),
          orbitRmsMas: getFactNumber(claimLedger, "/validation/pooled/orbit_rms_mas"),
          nullRmsMas: getFactNumber(claimLedger, "/validation/pooled/null_rms_mas"),
          deltaLogScore: getFactNumber(
            claimLedger,
            "/validation/pooled/delta_log_score"
          ),
          worstBlockDeltaLogScore: getFactNumber(
            claimLedger,
            "/validation/pooled/worst_block_delta_log_score"
          ),
        };

        const relPath = path.relative(repoRoot, mdPath).split(path.sep).join("/");
        const texRelPath = latexContent
          ? path.relative(repoRoot, texPath).split(path.sep).join("/")
          : null;
        const wordCount = countWords(markdownContent);
        const readMinutes = Math.max(1, Math.round(wordCount / 220));

        const bibKey = `${extractBibtexSurname(authorName)}${year}_gaia_${sourceId}`;
        const bibtexCitation = [
          `@unpublished{${bibKey},`,
          `  author = {${formatBibtexAuthor(authorName)}},`,
          `  title = {{${title}}},`,
          `  year = {${year}},`,
          `  note = {Unsubmitted local research draft (${status}); Gaia DR4 source ${sourceId}; dossier SHA-256 ${dossierSha256.slice(0, 12)}; ${authorAffiliation}},`,
          `}`,
        ].join("\n");

        drafts.push({
          track: "candidate-draft",
          slug,
          href: `/publications/${slug}`,
          libraryHref: `/papers/drafts/${sourceId}/${dossierSha256.slice(0, 12)}`,
          sourceId,
          dossierSha256,
          policySha256: manifest?.policy_sha256 ?? null,
          title,
          date: runDate,
          authors,
          status,
          statusLabel,
          isUnsubmitted,
          abstractExcerpt,
          claimScope:
            claimLedger?.claim_scope ??
            "Exploratory orbital-candidate research draft; not independent confirmation",
          allowedClaims: claimLedger?.allowed_claims ?? [],
          prohibitedClaims: claimLedger?.prohibited_claims ?? [],
          submissionBlockers: claimLedger?.submission_blockers ?? [],
          claimLedger,
          references,
          fileChecksums: manifest?.files ?? {},
          heldOutValidation,
          catalogEntry,
          relPath,
          texRelPath,
          markdownContent,
          latexContent,
          latexPreview,
          bibtexCitation,
          headings: extractHeadingsFromMarkdown(markdownContent),
          wordCount,
          readMinutes,
        });
      }
    }
  }

  drafts.sort((a, b) => a.sourceId.localeCompare(b.sourceId));
  return drafts;
}

function loadTechnicalReports(
  repoRoot: string,
  defaultAuthors: PublicationAuthor[]
): TechnicalReportPublication[] {
  const allDocs = listResearchDocuments();
  const reports: TechnicalReportPublication[] = [];

  for (const spec of TECHNICAL_REPORT_SPECS) {
    const absPath = path.resolve(repoRoot, spec.relPath);
    if (!absPath.startsWith(repoRoot + path.sep) || !fs.existsSync(absPath)) {
      continue;
    }
    const markdownContent = fs.readFileSync(absPath, "utf8");
    const docMeta = allDocs.find((d) => d.relPath === spec.relPath) ?? null;
    const title = docMeta?.title ?? extractTitleFromMarkdown(markdownContent, spec.slug);
    const wordCount = docMeta?.wordCount ?? countWords(markdownContent);
    const readMinutes = docMeta?.readMinutes ?? Math.max(1, Math.round(wordCount / 220));
    const date = docMeta?.date ?? spec.fallbackDate;
    const year = date.slice(0, 4);

    const primaryAuthor = defaultAuthors[0]?.name ?? "Oddur Sigurdsson";
    const primaryAffiliation = defaultAuthors[0]?.affiliation ?? "Serre AI";
    const bibAuthors = defaultAuthors
      .map((a) => formatBibtexAuthor(a.name))
      .join(" and ");
    const safeKey = spec.slug.replace(/[^a-z0-9]+/gi, "_").toLowerCase();
    const bibKey = `${extractBibtexSurname(primaryAuthor)}${year}_${safeKey}`;

    const bibtexCitation = [
      `@techreport{${bibKey},`,
      `  author = {${bibAuthors}},`,
      `  title = {{${title}}},`,
      `  institution = {${primaryAffiliation}},`,
      `  year = {${year}},`,
      `  note = {Starbuster ${spec.documentType.toLowerCase()} (${spec.relPath})},`,
      `}`,
    ].join("\n");

    reports.push({
      track: "technical-report",
      slug: spec.slug,
      href: `/publications/${spec.slug}`,
      libraryHref: docMeta?.href ?? `/papers/reports/${spec.slug}`,
      researchHref: spec.researchSlug ? `/research/${spec.researchSlug}` : null,
      title,
      documentType: spec.documentType,
      date,
      authors: defaultAuthors,
      statusLabel: spec.statusLabel,
      isUnsubmitted: true,
      summary: spec.summary,
      excerpt: docMeta?.excerpt ?? spec.summary,
      relPath: spec.relPath,
      bibtexCitation,
      markdownContent,
      headings: extractHeadingsFromMarkdown(markdownContent),
      wordCount,
      readMinutes,
    });
  }

  return reports;
}

function loadDiscoveriesMap(): Map<string, Discovery> {
  const map = new Map<string, Discovery>();
  try {
    const catalog = loadLiveCatalog();
    for (const d of catalog.discoveries) {
      map.set(d.source_id, d);
    }
  } catch {
    // Allow graceful fallback when catalog JSON is absent.
  }
  return map;
}

function companionToFallbackMarkdown(
  companion: CompanionReportPublication
): string {
  const lines: string[] = [
    `# ${companion.title}`,
    "",
    companion.subtitle ? `_${companion.subtitle}_` : "",
    "",
    `**Status:** ${companion.statusLabel} (${companion.pageCount} pages, ${companion.claimLedgerSummary.claimCount} claims, ${companion.claimLedgerSummary.evidenceValueCount.toLocaleString()} exact evidence values).`,
    "",
    `[Download checked PDF](${companion.pdf.downloadHref}) · [Download source ZIP](${companion.sourceZip.downloadHref}) · [OpenTeX project](${companion.opentexUrl})`,
    "",
    "## Abstract",
    "",
    companion.abstractText,
    "",
  ];

  for (const section of companion.sections) {
    lines.push(`${section.level === 3 ? "###" : "##"} ${section.heading}`, "");
    for (const para of section.paragraphs) {
      lines.push(para, "");
    }
  }

  for (const table of companion.tables) {
    lines.push(`## Table ${table.number}: ${table.caption}`, "");
    if (table.columns.length > 0) {
      lines.push(`| ${table.columns.join(" | ")} |`);
      lines.push(`| ${table.columns.map(() => "---").join(" | ")} |`);
      for (const row of table.rows) {
        lines.push(`| ${row.join(" | ")} |`);
      }
      lines.push("");
    }
  }

  if (companion.references.length > 0) {
    lines.push("## References", "");
    for (const ref of companion.references) {
      const link = ref.resolvedUrl ? ` (${ref.resolvedUrl})` : "";
      lines.push(`- ${ref.formattedReference}${link}`);
    }
    lines.push("");
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function companionToFallbackReport(
  companion: CompanionReportPublication,
  markdownContent: string
): TechnicalReportPublication {
  return {
    track: "technical-report",
    slug: companion.slug,
    href: companion.href,
    libraryHref: "/publications",
    researchHref: "/research/academic-scholarly-papers-2026-12-13",
    title: companion.title,
    documentType: "Release report",
    date: companion.date,
    authors: companion.authors,
    statusLabel: companion.statusLabel,
    isUnsubmitted: true,
    summary: companion.abstractText,
    excerpt: companion.abstractText,
    relPath: companion.texRelPath,
    bibtexCitation: companion.bibtexCitation,
    markdownContent,
    headings: companion.headings,
    wordCount: companion.wordCount,
    readMinutes: companion.readMinutes,
  };
}

export function loadPublicationsCatalog(): PublicationsCatalog {
  const repoRoot = resolveRepoRoot();
  const discoveriesById = loadDiscoveriesMap();

  const companionBundle = loadCompanionPaperBundle();
  const companionReports = companionBundle?.reports ?? [];
  const companionFigures = companionBundle?.figures ?? [];

  const catalogPreprint = loadCatalogPreprint(repoRoot);
  const defaultAuthors: PublicationAuthor[] =
    catalogPreprint && catalogPreprint.authors.length > 0
      ? catalogPreprint.authors
      : [{ name: "Oddur Sigurdsson", affiliation: "Serre AI" }];

  const candidateDrafts = loadCandidateDrafts(repoRoot, discoveriesById);
  const technicalReports = loadTechnicalReports(repoRoot, defaultAuthors);

  const preprints = catalogPreprint ? 1 : 0;

  return {
    companionBundle,
    companionReports,
    companionFigures,
    catalogPreprint,
    candidateDrafts,
    technicalReports,
    counts: {
      companionReports: companionReports.length,
      companionFigures: companionFigures.length,
      preprints,
      candidateDrafts: candidateDrafts.length,
      technicalReports: technicalReports.length,
      total:
        companionReports.length +
        preprints +
        candidateDrafts.length +
        technicalReports.length,
      publishableCatalogSystems: catalogPreprint?.counts.publishable ?? 0,
      excludedCatalogSystems: catalogPreprint?.counts.excluded ?? 0,
      totalVettedSystems: catalogPreprint?.counts.totalVetted ?? 0,
    },
  };
}

export function getPublicationBySlug(slug: string): PublicationDetail | null {
  const catalog = loadPublicationsCatalog();
  const allDocs = listResearchDocuments();
  const pathToHref = buildRelPathToHrefMap(allDocs);
  for (const report of catalog.technicalReports) {
    pathToHref[report.relPath] = report.href;
  }

  const matchedCompanion = catalog.companionReports.find(
    (c) => c.slug === slug
  );
  if (matchedCompanion) {
    const markdownContent = companionToFallbackMarkdown(matchedCompanion);
    const fallbackReport = companionToFallbackReport(
      matchedCompanion,
      markdownContent
    );
    return {
      track: "companion-report",
      slug: matchedCompanion.slug,
      href: matchedCompanion.href,
      title: matchedCompanion.title,
      date: matchedCompanion.date,
      authors: matchedCompanion.authors,
      statusLabel: matchedCompanion.statusLabel,
      isUnsubmitted: matchedCompanion.isUnsubmitted,
      abstractText: matchedCompanion.abstractText,
      bibtexCitation: matchedCompanion.bibtexCitation,
      relPath: matchedCompanion.texRelPath,
      format: "latex",
      markdownContent,
      latexContent: matchedCompanion.latexContent,
      latexPreview: null,
      headings: matchedCompanion.headings,
      pathToHref,
      wordCount: matchedCompanion.wordCount,
      readMinutes: matchedCompanion.readMinutes,
      companionReport: matchedCompanion,
      report: fallbackReport,
    };
  }

  if (catalog.catalogPreprint && catalog.catalogPreprint.slug === slug) {
    const preprint = catalog.catalogPreprint;
    const headings: DocumentHeading[] = preprint.latexPreview.sections.map((s) => ({
      level: 2,
      text: s.heading,
      id: s.id,
    }));
    return {
      track: "catalog-preprint",
      slug: preprint.slug,
      href: preprint.href,
      title: preprint.manuscriptTitle,
      date: preprint.date,
      authors: preprint.authors,
      statusLabel: preprint.statusLabel,
      isUnsubmitted: preprint.isUnsubmitted,
      abstractText: preprint.abstractText,
      bibtexCitation: preprint.bibtexCitation,
      relPath: preprint.relPath,
      format: "latex",
      markdownContent: null,
      latexContent: preprint.latexContent,
      latexPreview: preprint.latexPreview,
      headings,
      pathToHref,
      wordCount: preprint.wordCount,
      readMinutes: preprint.readMinutes,
      preprint,
    };
  }

  const matchedDraft = catalog.candidateDrafts.find(
    (d) => d.slug === slug || `draft-${d.sourceId}` === slug
  );
  if (matchedDraft) {
    return {
      track: "candidate-draft",
      slug: matchedDraft.slug,
      href: matchedDraft.href,
      title: matchedDraft.title,
      date: matchedDraft.date,
      authors: matchedDraft.authors,
      statusLabel: matchedDraft.statusLabel,
      isUnsubmitted: matchedDraft.isUnsubmitted,
      abstractText: matchedDraft.abstractExcerpt,
      bibtexCitation: matchedDraft.bibtexCitation,
      relPath: matchedDraft.relPath,
      format: "markdown+latex",
      markdownContent: matchedDraft.markdownContent,
      latexContent: matchedDraft.latexContent,
      latexPreview: matchedDraft.latexPreview,
      headings: matchedDraft.headings,
      pathToHref,
      wordCount: matchedDraft.wordCount,
      readMinutes: matchedDraft.readMinutes,
      draft: matchedDraft,
    };
  }

  const matchedReport = catalog.technicalReports.find((r) => r.slug === slug);
  if (matchedReport) {
    return {
      track: "technical-report",
      slug: matchedReport.slug,
      href: matchedReport.href,
      title: matchedReport.title,
      date: matchedReport.date,
      authors: matchedReport.authors,
      statusLabel: matchedReport.statusLabel,
      isUnsubmitted: matchedReport.isUnsubmitted,
      abstractText: matchedReport.summary,
      bibtexCitation: matchedReport.bibtexCitation,
      relPath: matchedReport.relPath,
      format: "markdown",
      markdownContent: matchedReport.markdownContent,
      latexContent: null,
      latexPreview: null,
      headings: matchedReport.headings,
      pathToHref,
      wordCount: matchedReport.wordCount,
      readMinutes: matchedReport.readMinutes,
      report: matchedReport,
    };
  }

  return null;
}
