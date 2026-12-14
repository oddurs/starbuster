import type { Metadata } from "next";
import { loadComparisonCandidates } from "@/lib/results";
import { canonicalUrl, SITE_URL } from "@/lib/seo";
import {
  Breadcrumbs,
  ButtonLink,
  EmptyState,
  SectionHeader,
} from "@/components/ui";
import { CandidateComparison } from "@/components/CandidateComparison";

export const dynamic = "force-dynamic";

function parseIdsParam(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  const pieces = Array.isArray(raw) ? raw : [raw];
  const tokens: string[] = [];
  for (const part of pieces) {
    for (const token of part.split(",")) {
      const cleaned = token.trim();
      if (cleaned) tokens.push(cleaned);
    }
  }
  return tokens;
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string | string[] }>;
}): Promise<Metadata> {
  const { ids } = await searchParams;
  const parsed = parseIdsParam(ids);
  const pageUrl = canonicalUrl("/catalog/compare");
  const title =
    parsed.length > 0
      ? `Compare ${parsed.slice(0, 4).join(", ")}`
      : "Compare candidates";
  const description =
    "Side-by-side comparison of Gaia DR4 orbit candidates across orbital elements, uncertainties, ten-pillar verification checks, RV mode ambiguity, and scholarly prior-work status.";

  return {
    title,
    description,
    alternates: {
      canonical: pageUrl,
    },
    openGraph: {
      type: "website",
      title,
      description,
      url: pageUrl,
    },
    twitter: {
      card: "summary",
      title,
      description,
    },
  };
}

export default async function CompareCandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string | string[] }>;
}) {
  const { ids } = await searchParams;
  const requestedIds = parseIdsParam(ids);

  let payload: ReturnType<typeof loadComparisonCandidates> | null = null;
  let loadError: string | null = null;

  try {
    payload = loadComparisonCandidates(requestedIds);
  } catch (err) {
    loadError =
      err instanceof Error ? err.message : "Live catalog could not be loaded.";
  }

  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Catalog", href: "/catalog" },
          { label: "Compare candidates" },
        ]}
      />

      <SectionHeader
        as="h1"
        title="Compare candidates"
        description="Inspect up to four vetted Gaia DR4 orbit candidates side by side across orbital solutions, ten-pillar verification checks, holdout scores, RV period alternatives, and prior-work audits."
        actions={
          <ButtonLink href="/catalog" size="sm" variant="secondary">
            Back to catalog
          </ButtonLink>
        }
      />

      {payload ? (
        <CandidateComparison payload={payload} siteOrigin={SITE_URL} />
      ) : (
        <div role="alert">
          <EmptyState
            tone="unavailable"
            title="Catalog comparison unavailable"
            description={
              loadError ??
              "Live catalog outputs could not be read from disk."
            }
            codeDetail="results/discoveries.json"
          />
        </div>
      )}
    </div>
  );
}
