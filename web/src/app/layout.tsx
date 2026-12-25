import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { AppShell, type NavTelemetry } from "@/components/AppShell";
import { loadLiveCatalog } from "@/lib/results";
import { listResearchDocuments } from "@/lib/documents";
import { listResearchPosts } from "@/lib/research";
import { loadPublicationsCatalog } from "@/lib/publications";
import { SITE_URL } from "@/lib/seo";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const SITE_DESCRIPTION =
  "Gaia DR4 astrometric, radial-velocity, and eclipse-motion orbit discovery catalog, research releases, publications, and verification workbench.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Starbuster — Gaia DR4 orbital discovery platform",
    template: "%s — Starbuster",
  },
  description: SITE_DESCRIPTION,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    siteName: "Starbuster",
    locale: "en_US",
    title: "Starbuster — Gaia DR4 orbital discovery platform",
    description: SITE_DESCRIPTION,
    url: SITE_URL,
  },
  twitter: {
    card: "summary",
    title: "Starbuster — Gaia DR4 orbital discovery platform",
    description: SITE_DESCRIPTION,
  },
};

function readNavTelemetry(): NavTelemetry {
  let passed: number | null = null;
  let screened: number | null = null;
  let totalTargets: number | null = null;
  let latestFittedAt: string | null = null;
  let documentCount: number | null = null;
  let draftCount: number | null = null;
  let researchCount: number | null = null;
  let publicationCount: number | null = null;

  try {
    const catalog = loadLiveCatalog();
    passed = catalog.summary.passed;
    screened = catalog.summary.screened;
    totalTargets = catalog.summary.totalTargets;
    latestFittedAt = catalog.latestFittedAt;
  } catch {
    // Allow build-time prerendered fallback pages such as /_not-found.
  }

  try {
    const docs = listResearchDocuments();
    documentCount = docs.length;
    draftCount = docs.filter((doc) => doc.currentDraft).length;
  } catch {
    // Fallback cleanly if docs directory is absent in a standalone bundle.
  }

  try {
    researchCount = listResearchPosts().length;
  } catch {
    // Fallback cleanly if research sources are absent in a standalone bundle.
  }

  try {
    const publications = loadPublicationsCatalog();
    publicationCount = publications.counts.total;
    draftCount = publications.counts.candidateDrafts;
  } catch {
    // Fallback cleanly if publication artifacts are absent.
  }

  return {
    passed,
    screened,
    totalTargets,
    documentCount,
    draftCount,
    researchCount,
    publicationCount,
    latestFittedAt,
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const telemetry = readNavTelemetry();

  return (
    <html lang="en" className={inter.variable}>
      <head>
        <link
          rel="alternate"
          type="application/rss+xml"
          title="Starbuster research releases"
          href="/research/feed.xml"
        />
      </head>
      <body className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)] antialiased selection:bg-[var(--accent-subtle)] selection:text-[var(--accent-active)]">
        <AppShell telemetry={telemetry}>{children}</AppShell>
      </body>
    </html>
  );
}
