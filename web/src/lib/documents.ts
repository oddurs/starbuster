import { memoizeBySignature, statSignature, validateRegularFileInDir } from "./cache";
import { readDraft } from "./integrity";
import { currentDraftHashes, readVerification } from "./verification";
import fs from "node:fs";
import path from "node:path";

export type DocumentCategory = "draft" | "run" | "strategy";

export interface DocumentHeading {
  level: 2 | 3;
  text: string;
  id: string;
}

export interface ClaimLedgerFact {
  pointer: string;
  value: unknown;
  unit?: string;
}

export interface ClaimLedger {
  source_id: string;
  dossier_sha256: string;
  claim_scope: string;
  allowed_claims: string[];
  prohibited_claims: string[];
  submission_blockers: string[];
  facts: ClaimLedgerFact[];
}

export interface DraftReference {
  id?: string;
  title?: string;
  url?: string;
  note?: string;
}

export interface ResearchDocumentMeta {
  slug: string[];
  href: string;
  relPath: string;
  title: string;
  excerpt: string;
  category: DocumentCategory;
  categoryLabel: string;
  date: string | null;
  wordCount: number;
  readMinutes: number;
  parentSlug: string | null;
  sourceId: string | null;
  dossierHash: string | null;
  currentDraft: boolean;
  order: number;
}

export interface ResearchDocument extends ResearchDocumentMeta {
  content: string;
  headings: DocumentHeading[];
  claimLedger: ClaimLedger | null;
  references: DraftReference[];
  siblings: ResearchDocumentMeta[];
  children: ResearchDocumentMeta[];
  parent: ResearchDocumentMeta | null;
}

export function resolveRepoRoot(): string {
  const candidates = [
    path.resolve(process.cwd(), ".."),
    path.resolve(process.cwd()),
  ];
  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, "starnoodle")) &&
      fs.existsSync(path.join(dir, "results"))
    ) {
      return dir;
    }
  }
  return candidates[0];
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~\\]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 64);
}

function unescapeMarkdownText(text: string): string {
  return text
    .replace(/\\([_*()[\]])/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTitle(md: string, fallback: string): string {
  for (const rawLine of md.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("# ")) {
      return unescapeMarkdownText(line.slice(2));
    }
  }
  return fallback;
}

function extractExcerpt(md: string): string {
  const lines = md.split(/\r?\n/);
  const para: string[] = [];
  let inCode = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith("```")) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    if (!line) {
      if (para.length > 0) break;
      continue;
    }
    if (
      line.startsWith("#") ||
      line.startsWith("|") ||
      line.startsWith("- ") ||
      line.startsWith("* ") ||
      line.startsWith(">") ||
      /^\*\*Research draft/i.test(line)
    ) {
      if (para.length > 0) break;
      continue;
    }
    // Skip short author/affiliation lines right under a draft title.
    if (para.length === 0 && line.length < 36 && !line.includes(".")) {
      continue;
    }
    para.push(line);
    if (para.join(" ").length > 220) break;
  }

  const clean = unescapeMarkdownText(para.join(" "));
  if (clean.length <= 210) return clean;
  return `${clean.slice(0, 207).trimEnd()}…`;
}

function extractHeadings(md: string): DocumentHeading[] {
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

function extractDate(relPath: string): string | null {
  const m = relPath.match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function walkMarkdownFiles(dir: string, repoRoot: string, out: string[]): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkMarkdownFiles(full, repoRoot, out);
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      const rel = path.relative(repoRoot, full).split(path.sep).join("/");
      if (rel === "results/discoveries.md") continue;
      out.push(rel);
    }
  }
}

const RUN_PRIORITY: Record<string, number> = {
  "results/triple-stars-2026-12-27/README.md": -3.5,
  "results/drip-finds-2026-12-27/README.md": -3,
  "results/eclipse-calendar-2026-12-27/README.md": -2.5,
  "results/predicted-eclipses-2026-12-27/README.md": -2,
  "results/deep-timing-2026-12-27/README.md": -1.5,
  "results/multi-clock-2026-12-27/README.md": -1,
  "results/pair-clock-2026-12-25/README.md": 0,
  "results/orbit-census-2026-12-25/README.md": 1,
  "results/sb1-light-2026-12-25/README.md": 2,
  "results/dilution-2026-12-25/README.md": 3,
  "results/academic-2026-12-13/README.md": 5,
  "results/scholarly-2026-12-13/README.md": 7,
  "results/broadening-2026-12-12/README.md": 10,
  "results/verification-2026-12-12/README.md": 15,
  "results/rv-modes-2026-12-12/README.md": 20,
  "results/release-2026-12-12/README.md": 30,
  "results/engine-2026-12-12/README.md": 40,
  "results/deep-2026-12-12/README.md": 50,
  "results/creative-2026-12-12/README.md": 60,
  "results/run-2026-12-12/README.md": 70,
  "results/search-2026-12-11.md": 80,
  "results/paper/methods_summary.md": 85,
  "results/harvest-validation.md": 90,
  "results/audit/README.md": 95,
  "results/screening-2026-12-11/README.md": 98,
};

function classifyPath(relPath: string): {
  slug: string[];
  category: DocumentCategory;
  categoryLabel: string;
  parentSlug: string | null;
  sourceId: string | null;
  dossierHash: string | null;
  order: number;
} {
  const draftMatch = relPath.match(
    /^results\/(?:[^/]+\/drafts|writer)\/(\d+)\/([0-9a-f]{64})\/manuscript\.md$/
  );
  if (draftMatch) {
    const [, sourceId, hash] = draftMatch;
    return {
      slug: ["drafts", sourceId, hash.slice(0, 12)],
      category: "draft",
      categoryLabel: "Research draft",
      parentSlug: null,
      sourceId,
      dossierHash: hash,
      order: 1,
    };
  }

  if (relPath.startsWith("docs/")) {
    const trimmed = relPath
      .replace(/^docs\//, "")
      .replace(/\/README\.md$/, "")
      .replace(/\.md$/, "");
    const parts = trimmed.split("/");
    const parentSlug = parts.length > 1 ? ["docs", parts[0]].join("/") : null;
    const isIndex = relPath.endsWith("/README.md");
    return {
      slug: ["docs", ...parts],
      category: "strategy",
      categoryLabel: "Strategy and standards",
      parentSlug,
      sourceId: null,
      dossierHash: null,
      order: isIndex ? 10 : 20,
    };
  }

  const trimmed = relPath
    .replace(/^results\//, "")
    .replace(/\/README\.md$/, "")
    .replace(/\.md$/, "");
  const parts = trimmed.split("/");
  const parentSlug =
    parts.length > 1 ? ["reports", parts[0]].join("/") : null;
  const baseOrder = RUN_PRIORITY[relPath] ?? 100;

  return {
    slug: ["reports", ...parts],
    category: "run",
    categoryLabel: "Search and engine report",
    parentSlug,
    sourceId: null,
    dossierHash: null,
    order: parentSlug ? baseOrder + 5 : baseOrder,
  };
}

function buildDocumentsSignature(repoRoot: string, relPaths: string[]): string {
  const parts: string[] = [];
  const verCheck = validateRegularFileInDir(
    path.join(repoRoot, "results"),
    "verification-pipeline.json"
  );
  parts.push(`ver:${verCheck.ok ? verCheck.signature : verCheck.error}`);

  for (const relPath of relPaths) {
    const absPath = path.join(repoRoot, relPath);
    try {
      const st = fs.lstatSync(absPath);
      parts.push(`${relPath}:${statSignature(st)}`);
      if (relPath.endsWith("/manuscript.md")) {
        const manifestPath = path.join(path.dirname(absPath), "manifest.json");
        try {
          parts.push(`manifest:${statSignature(fs.lstatSync(manifestPath))}`);
        } catch {
          parts.push("manifest:missing");
        }
      }
    } catch {
      parts.push(`${relPath}:missing`);
    }
  }
  return parts.join("|");
}

export function listResearchDocuments(): ResearchDocumentMeta[] {
  const repoRoot = resolveRepoRoot();
  const relPaths: string[] = [];
  walkMarkdownFiles(path.join(repoRoot, "results"), repoRoot, relPaths);
  walkMarkdownFiles(path.join(repoRoot, "docs"), repoRoot, relPaths);
  relPaths.sort();

  const signature = buildDocumentsSignature(repoRoot, relPaths);
  return memoizeBySignature(`research-docs:${repoRoot}`, signature, () => {
    const report = readVerification();
    const current = currentDraftHashes(report);
    const docs: ResearchDocumentMeta[] = [];
    for (const relPath of relPaths) {
      const absPath = path.join(repoRoot, relPath);
      const info = classifyPath(relPath);
      const draft = info.sourceId && info.dossierHash
        ? readDraft(path.dirname(absPath), info.sourceId, info.dossierHash)
        : null;
      if (!draft && (info.category === "draft" || relPath.includes("/drafts/") || relPath.startsWith("results/writer/"))) continue;
      const currentDraft = Boolean(draft && typeof report !== "string" &&
        draft.policy === report.policy_sha256 && current.get(info.sourceId!) === info.dossierHash);
      const content = draft?.content ?? fs.readFileSync(absPath, "utf8");
      const words = content
        .replace(/```[\s\S]*?```/g, " ")
        .split(/\s+/)
        .filter(Boolean).length;
      const fallbackTitle = info.slug.at(-1)?.replace(/[-_]/g, " ") ?? relPath;

      if (info.dossierHash && docs.some((d) => d.dossierHash === info.dossierHash)) continue;
      docs.push({
        slug: info.slug,
        href: `/papers/${info.slug.join("/")}`,
        relPath,
        title: extractTitle(content, fallbackTitle),
        excerpt: extractExcerpt(content),
        category: info.category,
        categoryLabel: info.category !== "draft" ? info.categoryLabel :
          currentDraft ? "Unsubmitted draft" : "Archived draft",
        currentDraft,
        date: extractDate(relPath),
        wordCount: words,
        readMinutes: Math.max(1, Math.round(words / 220)),
        parentSlug: info.parentSlug,
        sourceId: info.sourceId,
        dossierHash: info.dossierHash,
        order: info.order,
      });
    }

    const categoryRank: Record<DocumentCategory, number> = {
      draft: 0,
      run: 1,
      strategy: 2,
    };

    docs.sort((a, b) => {
      const catDiff = categoryRank[a.category] - categoryRank[b.category];
      if (catDiff !== 0) return catDiff;
      if (a.order !== b.order) return a.order - b.order;
      return a.relPath.localeCompare(b.relPath);
    });

    return docs;
  });
}

export function getResearchDocumentBySlug(
  slug: string[]
): ResearchDocument | null {
  const targetKey = slug.join("/");
  const all = listResearchDocuments();
  const matches = all.filter((doc) => doc.slug.join("/") === targetKey);
  if (matches.length !== 1) return null;
  const meta = matches[0];

  const repoRoot = resolveRepoRoot();
  const absPath = path.resolve(repoRoot, meta.relPath);
  if (!absPath.startsWith(repoRoot + path.sep) || !fs.existsSync(absPath)) {
    return null;
  }

  const draft = meta.sourceId && meta.dossierHash
    ? readDraft(path.dirname(absPath), meta.sourceId, meta.dossierHash)
    : null;
  if (meta.category === "draft" && !draft) return null;
  const content = draft?.content ?? fs.readFileSync(absPath, "utf8");
  const headings = extractHeadings(content);
  const claimLedger: ClaimLedger | null = draft?.ledger ?? null;
  const references: DraftReference[] = draft?.references ?? [];

  const parent = meta.parentSlug
    ? all.find((doc) => doc.slug.join("/") === meta.parentSlug) ?? null
    : null;
  const children = all.filter((doc) => doc.parentSlug === targetKey);
  const siblings = meta.parentSlug
    ? all.filter(
        (doc) =>
          doc.parentSlug === meta.parentSlug &&
          doc.slug.join("/") !== targetKey
      )
    : [];

  return {
    ...meta,
    content,
    headings,
    claimLedger,
    references,
    parent,
    children,
    siblings,
  };
}

export function buildRelPathToHrefMap(
  docs: ResearchDocumentMeta[]
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const doc of docs) {
    map[doc.relPath] = doc.href;
  }
  return map;
}

export function findDraftForSourceId(
  sourceId: string
): ResearchDocumentMeta | null {
  const all = listResearchDocuments();
  return (
    all.find(
      (doc) => doc.currentDraft && doc.sourceId === sourceId
    ) ?? null
  );
}
