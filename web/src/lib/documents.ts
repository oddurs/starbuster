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
    /^results\/[^/]+\/drafts\/(\d+)\/([0-9a-f]+)\/manuscript\.md$/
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

export function listResearchDocuments(): ResearchDocumentMeta[] {
  const repoRoot = resolveRepoRoot();
  const relPaths: string[] = [];
  walkMarkdownFiles(path.join(repoRoot, "results"), repoRoot, relPaths);
  walkMarkdownFiles(path.join(repoRoot, "docs"), repoRoot, relPaths);

  const docs: ResearchDocumentMeta[] = [];
  for (const relPath of relPaths) {
    const absPath = path.join(repoRoot, relPath);
    let content: string;
    try {
      content = fs.readFileSync(absPath, "utf8");
    } catch {
      continue;
    }
    const info = classifyPath(relPath);
    const words = content
      .replace(/```[\s\S]*?```/g, " ")
      .split(/\s+/)
      .filter(Boolean).length;
    const fallbackTitle = info.slug.at(-1)?.replace(/[-_]/g, " ") ?? relPath;

    docs.push({
      slug: info.slug,
      href: `/papers/${info.slug.join("/")}`,
      relPath,
      title: extractTitle(content, fallbackTitle),
      excerpt: extractExcerpt(content),
      category: info.category,
      categoryLabel: info.categoryLabel,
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
}

export function getResearchDocumentBySlug(
  slug: string[]
): ResearchDocument | null {
  const targetKey = slug.join("/");
  const all = listResearchDocuments();
  const meta = all.find((doc) => doc.slug.join("/") === targetKey);
  if (!meta) return null;

  const repoRoot = resolveRepoRoot();
  const absPath = path.resolve(repoRoot, meta.relPath);
  if (!absPath.startsWith(repoRoot + path.sep) || !fs.existsSync(absPath)) {
    return null;
  }

  const content = fs.readFileSync(absPath, "utf8");
  const headings = extractHeadings(content);

  let claimLedger: ClaimLedger | null = null;
  let references: DraftReference[] = [];
  if (meta.category === "draft") {
    const draftDir = path.dirname(absPath);
    const ledgerPath = path.join(draftDir, "claim-ledger.json");
    if (fs.existsSync(ledgerPath)) {
      try {
        claimLedger = JSON.parse(
          fs.readFileSync(ledgerPath, "utf8")
        ) as ClaimLedger;
      } catch {
        claimLedger = null;
      }
    }
    const refsPath = path.join(draftDir, "references.json");
    if (fs.existsSync(refsPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(refsPath, "utf8"));
        if (Array.isArray(parsed)) {
          references = parsed as DraftReference[];
        } else if (parsed && Array.isArray(parsed.sources)) {
          references = parsed.sources as DraftReference[];
        }
      } catch {
        references = [];
      }
    }
  }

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
      (doc) => doc.category === "draft" && doc.sourceId === sourceId
    ) ?? null
  );
}
