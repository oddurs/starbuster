import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { AppShell, type NavTelemetry } from "@/components/AppShell";
import { loadLiveCatalog } from "@/lib/results";
import { listResearchDocuments } from "@/lib/documents";
import { listResearchPosts } from "@/lib/research";
import { loadPublicationsCatalog } from "@/lib/publications";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Stjarna — Gaia DR4 orbital discovery platform",
    template: "%s — Stjarna",
  },
  description:
    "Gaia DR4 astrometric, radial-velocity, and eclipse-motion orbit discovery catalog, research releases, publications, and verification workbench.",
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
      <body className="min-h-screen bg-white text-zinc-900 antialiased selection:bg-blue-100 selection:text-blue-950">
        <AppShell telemetry={telemetry}>{children}</AppShell>
      </body>
    </html>
  );
}
