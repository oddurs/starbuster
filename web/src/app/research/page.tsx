import type { Metadata } from "next";
import Link from "next/link";
import { listResearchPosts, RESEARCH_POST_KINDS } from "@/lib/research";
import { RESEARCH_BLOG_COPY } from "@/lib/copy";
import {
  parseResearchFilters,
  searchParamsRecordToUrlParams,
  type SearchParamsRecord,
} from "@/lib/url-state";
import { Callout, EmptyState, SectionHeader } from "@/components/ui";
import { ResearchFeed } from "@/components/ResearchFeed";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Research releases",
  description: RESEARCH_BLOG_COPY.lead,
};

export default async function ResearchPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsRecord>;
}) {
  const urlParams = searchParamsRecordToUrlParams(await searchParams);
  const initialFilters = parseResearchFilters(urlParams, RESEARCH_POST_KINDS);
  const posts = listResearchPosts();
  const totalSubReports = posts.reduce(
    (sum, post) => sum + post.subReportCount,
    0
  );
  const latestDate = posts[0]?.date ?? null;

  return (
    <div className="space-y-8">
      <SectionHeader
        as="h1"
        title={RESEARCH_BLOG_COPY.title}
        description={RESEARCH_BLOG_COPY.lead}
        meta={
          <>
            <span>
              {posts.length}{" "}
              {posts.length === 1 ? "tracked release" : "tracked releases"}
            </span>
            {totalSubReports > 0 ? (
              <span>{totalSubReports} sibling sub-reports</span>
            ) : null}
            {latestDate ? <span>Latest report {latestDate}</span> : null}
          </>
        }
      />

      {RESEARCH_BLOG_COPY.caveat ? (
        <Callout tone="neutral">
          <span>{RESEARCH_BLOG_COPY.caveat} </span>
          <Link
            href="/catalog"
            className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
          >
            Open live catalog
          </Link>
          <span>.</span>
        </Callout>
      ) : null}

      {posts.length > 0 ? (
        <ResearchFeed
          posts={posts}
          kinds={RESEARCH_POST_KINDS}
          initialFilters={initialFilters}
        />
      ) : (
        <EmptyState
          tone="unavailable"
          title="No research releases available"
          description={RESEARCH_BLOG_COPY.emptyState}
        />
      )}
    </div>
  );
}
