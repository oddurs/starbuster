import type { Metadata } from "next";
import localFont from "next/font/local";
import { AppShell, type NavTelemetry } from "@/components/AppShell";
import { loadLiveCatalog } from "@/lib/results";
import { listResearchDocuments } from "@/lib/documents";
import { listResearchPosts } from "@/lib/research";
import { loadPublicationsCatalog } from "@/lib/publications";
import { SITE_URL } from "@/lib/seo";
import "./globals.css";

// Google Fonts sometimes returns font URLs without a file extension, and next/font then fails the build.
const inter = localFont({
  src: "./fonts/inter-latin.woff2",
  weight: "400 700",
  variable: "--font-inter",
  display: "swap",
});
const interGreek = localFont({
  src: "./fonts/inter-greek.woff2",
  weight: "400 700",
  variable: "--font-inter-greek",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF" }],
});
const interLatinExt = localFont({
  src: "./fonts/inter-latin-ext.woff2",
  weight: "400 700",
  variable: "--font-inter-latin-ext",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF",
    },
  ],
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
    <html lang="en" className={`${inter.variable} ${interGreek.variable} ${interLatinExt.variable}`}>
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
