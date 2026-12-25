import { listResearchDocuments } from "./documents";
import { loadPublicationsCatalog } from "./publications";
import { listResearchPosts } from "./research";
import { loadLiveCatalog } from "./results";

export const SITE_URL = "https://starbuster.oddurs.com";

export type SitemapChangeFrequency =
  | "always"
  | "hourly"
  | "daily"
  | "weekly"
  | "monthly"
  | "yearly"
  | "never";

export interface SitemapEntry {
  url: string;
  lastModified?: Date;
  changeFrequency?: SitemapChangeFrequency;
  priority?: number;
}

const STATIC_SITEMAP_SPECS: ReadonlyArray<{
  path: string;
  changeFrequency: SitemapChangeFrequency;
  priority: number;
}> = [
  { path: "/", changeFrequency: "weekly", priority: 1.0 },
  { path: "/publications", changeFrequency: "weekly", priority: 0.95 },
  { path: "/research", changeFrequency: "weekly", priority: 0.95 },
  { path: "/catalog", changeFrequency: "weekly", priority: 0.9 },
  { path: "/catalog/compare", changeFrequency: "weekly", priority: 0.8 },
  { path: "/planner", changeFrequency: "weekly", priority: 0.85 },
  { path: "/verification", changeFrequency: "weekly", priority: 0.85 },
  { path: "/scholarly", changeFrequency: "weekly", priority: 0.85 },
  { path: "/velocities", changeFrequency: "weekly", priority: 0.8 },
  { path: "/methods", changeFrequency: "monthly", priority: 0.8 },
  { path: "/paper", changeFrequency: "monthly", priority: 0.8 },
  { path: "/papers", changeFrequency: "weekly", priority: 0.75 },
  { path: "/submission", changeFrequency: "monthly", priority: 0.75 },
  { path: "/architecture", changeFrequency: "monthly", priority: 0.7 },
  { path: "/workbench", changeFrequency: "weekly", priority: 0.65 },
  { path: "/design", changeFrequency: "monthly", priority: 0.5 },
];

export function canonicalUrl(pathname: string): string {
  const normalized = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${SITE_URL}${normalized}`;
}

/**
 * Escape text or attribute values for strict XML 1.0 compliance while stripping
 * disallowed control characters.
 */
export function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function parseIsoDate(raw: string | null | undefined): Date | undefined {
  if (!raw) return undefined;
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())
    ? `${raw.trim()}T12:00:00Z`
    : raw.trim();
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? new Date(ms) : undefined;
}

/**
 * Dynamically enumerate all public routes, publications, research releases,
 * candidate star dossiers, and repository paper documents for sitemap.xml.
 */
export function buildSitemapEntries(): SitemapEntry[] {
  const seen = new Set<string>();
  const entries: SitemapEntry[] = [];

  const push = (
    pathname: string,
    opts: Omit<SitemapEntry, "url"> = {}
  ): void => {
    const url = canonicalUrl(pathname);
    if (seen.has(url)) return;
    seen.add(url);
    entries.push({ url, ...opts });
  };

  let catalogLastMod: Date | undefined;
  let discoveries: Array<{ source_id: string; fitted_at?: string }> = [];
  try {
    const catalog = loadLiveCatalog();
    catalogLastMod = parseIsoDate(catalog.latestFittedAt);
    discoveries = catalog.discoveries;
  } catch {
    // Allow build-time generation if catalog JSON is absent.
  }

  for (const spec of STATIC_SITEMAP_SPECS) {
    push(spec.path, {
      lastModified: catalogLastMod,
      changeFrequency: spec.changeFrequency,
      priority: spec.priority,
    });
  }

  try {
    const publications = loadPublicationsCatalog();
    for (const report of publications.companionReports) {
      push(report.href, {
        lastModified: parseIsoDate(report.date),
        changeFrequency: "monthly",
        priority: 0.95,
      });
    }
    if (publications.catalogPreprint) {
      push(publications.catalogPreprint.href, {
        lastModified: parseIsoDate(publications.catalogPreprint.date),
        changeFrequency: "monthly",
        priority: 0.9,
      });
    }
    for (const draft of publications.candidateDrafts) {
      push(draft.href, {
        lastModified: parseIsoDate(draft.date),
        changeFrequency: "monthly",
        priority: 0.85,
      });
    }
    for (const tech of publications.technicalReports) {
      push(tech.href, {
        lastModified: parseIsoDate(tech.date),
        changeFrequency: "monthly",
        priority: 0.8,
      });
    }
  } catch {
    // Fallback cleanly if publication sources are absent.
  }

  try {
    for (const post of listResearchPosts()) {
      push(post.href, {
        lastModified: parseIsoDate(post.date),
        changeFrequency: "monthly",
        priority: 0.9,
      });
    }
  } catch {
    // Fallback cleanly if research posts are absent.
  }

  for (const star of discoveries) {
    push(`/star/${encodeURIComponent(star.source_id)}`, {
      lastModified: parseIsoDate(star.fitted_at) ?? catalogLastMod,
      changeFrequency: "monthly",
      priority: 0.75,
    });
  }

  try {
    for (const doc of listResearchDocuments()) {
      push(doc.href, {
        lastModified: parseIsoDate(doc.date),
        changeFrequency: "monthly",
        priority: 0.65,
      });
    }
  } catch {
    // Fallback cleanly if repository documents are absent.
  }

  return entries;
}

interface FeedItemSpec {
  title: string;
  link: string;
  guid: string;
  description: string;
  pubDate: Date;
  categories: string[];
  author: string;
}

/**
 * Generate a valid RSS 2.0 XML feed publishing Starbuster research releases and
 * checked unsubmitted companion reports with canonical URLs.
 */
export function buildResearchFeedXml(): string {
  const items: FeedItemSpec[] = [];

  try {
    for (const post of listResearchPosts()) {
      const url = canonicalUrl(post.href);
      items.push({
        title: post.title,
        link: url,
        guid: url,
        description: post.summary || post.excerpt,
        pubDate: parseIsoDate(post.date) ?? new Date("2026-12-13T12:00:00Z"),
        categories: [post.kind, ...post.tags.slice(0, 4)],
        author: "Oddur Sigurdsson (Serre AI)",
      });
    }
  } catch {
    // Allow graceful fallback if research posts are unavailable.
  }

  try {
    const publications = loadPublicationsCatalog();
    for (const report of publications.companionReports) {
      const url = canonicalUrl(report.href);
      const subtitlePrefix = report.subtitle ? `${report.subtitle}. ` : "";
      const authorStr = report.authors
        .map((a) => (a.affiliation ? `${a.name} (${a.affiliation})` : a.name))
        .join(", ");
      items.push({
        title: report.title,
        link: url,
        guid: url,
        description: `${subtitlePrefix}${report.abstractText}`,
        pubDate: parseIsoDate(report.date) ?? new Date("2026-12-13T12:00:00Z"),
        categories: [
          "Companion report",
          report.shortTitle,
          "Unsubmitted draft",
          "Gaia DR4",
        ],
        author: authorStr || "Oddur Sigurdsson (Serre AI)",
      });
    }
  } catch {
    // Allow graceful fallback if companion reports are unavailable.
  }

  items.sort((a, b) => {
    const dt = b.pubDate.getTime() - a.pubDate.getTime();
    if (dt !== 0) return dt;
    return a.title.localeCompare(b.title);
  });

  const lastBuildDate =
    items.length > 0 ? items[0].pubDate.toUTCString() : new Date().toUTCString();
  const feedSelfUrl = canonicalUrl("/research/feed.xml");
  const researchHomeUrl = canonicalUrl("/research");

  const renderedItems = items.map((item) => {
    const categoryTags = item.categories
      .filter(Boolean)
      .map((cat) => `      <category>${escapeXml(cat)}</category>`)
      .join("\n");

    return [
      "    <item>",
      `      <title>${escapeXml(item.title)}</title>`,
      `      <link>${escapeXml(item.link)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(item.guid)}</guid>`,
      `      <pubDate>${escapeXml(item.pubDate.toUTCString())}</pubDate>`,
      `      <description>${escapeXml(item.description)}</description>`,
      categoryTags,
      "    </item>",
    ]
      .filter(Boolean)
      .join("\n");
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${escapeXml("Starbuster — Gaia DR4 Research Releases & Companion Reports")}</title>`,
    `    <link>${escapeXml(researchHomeUrl)}</link>`,
    `    <description>${escapeXml("Chronological Gaia DR4 orbital discovery releases, validation audits, null yields, and checked unsubmitted companion reports from Starbuster.")}</description>`,
    "    <language>en-us</language>",
    `    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(feedSelfUrl)}" rel="self" type="application/rss+xml" />`,
    ...renderedItems,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}
