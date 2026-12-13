"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, FileText, Search, X } from "lucide-react";
import type {
  ResearchPostKind,
  ResearchPostMeta,
} from "@/lib/research";
import { RESEARCH_BLOG_COPY } from "@/lib/copy";
import { fmtNum } from "@/lib/format";
import {
  Badge,
  Button,
  ButtonLink,
  EmptyState,
  Tabs,
  type BadgeTone,
  type TabItem,
} from "@/components/ui";

type CategoryFilter = "All" | ResearchPostKind;

function kindTone(kind: ResearchPostKind): BadgeTone {
  switch (kind) {
    case "Discovery release":
      return "accent";
    case "Methods & validation":
      return "pass";
    case "Negative result & audit":
      return "warn";
    case "Research strategy":
      return "neutral";
  }
}

function matchesSearch(post: ResearchPostMeta, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;

  const haystack = [
    post.title,
    post.slug,
    post.kind,
    post.date,
    post.summary,
    post.relPath,
    ...post.keyTakeaways,
    ...post.tags,
    ...post.subReports.map((sub) => `${sub.title} ${sub.relPath}`),
    ...post.relatedSources.map((src) =>
      [src.sourceId, src.designation ?? "", src.simbadId ?? "", src.role].join(" ")
    ),
  ]
    .join(" ")
    .toLowerCase();

  return haystack.includes(normalizedQuery);
}

export interface ResearchFeedProps {
  posts: ResearchPostMeta[];
  kinds: readonly ResearchPostKind[];
}

export function ResearchFeed({ posts, kinds }: ResearchFeedProps) {
  const [category, setCategory] = useState<CategoryFilter>("All");
  const [query, setQuery] = useState("");

  const normalizedQuery = query.trim().toLowerCase();

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      All: posts.length,
      "Discovery release": 0,
      "Methods & validation": 0,
      "Negative result & audit": 0,
      "Research strategy": 0,
    };
    for (const post of posts) {
      counts[post.kind] = (counts[post.kind] ?? 0) + 1;
    }
    return counts;
  }, [posts]);

  const tabItems: TabItem<CategoryFilter>[] = useMemo(
    () => [
      { value: "All", label: "All", count: categoryCounts.All },
      ...kinds.map((kind) => ({
        value: kind,
        label: kind,
        count: categoryCounts[kind],
      })),
    ],
    [categoryCounts, kinds]
  );

  const filteredPosts = useMemo(
    () =>
      posts.filter((post) => {
        if (category !== "All" && post.kind !== category) return false;
        return matchesSearch(post, normalizedQuery);
      }),
    [posts, category, normalizedQuery]
  );

  const isFiltered = category !== "All" || normalizedQuery.length > 0;
  const leadPost =
    !isFiltered && filteredPosts.length > 0 ? filteredPosts[0] : null;
  const listPosts = leadPost ? filteredPosts.slice(1) : filteredPosts;

  const clearFilters = () => {
    setCategory("All");
    setQuery("");
  };

  return (
    <div className="space-y-8">
      {/* Category tabs and search bar */}
      <div className="space-y-4">
        <Tabs<CategoryFilter>
          items={tabItems}
          value={category}
          onChange={setCategory}
          variant="underline"
          ariaLabel="Filter research releases by category"
        />

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md">
            <Search
              strokeWidth={1.6}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search titles, takeaways, tags, or Gaia source IDs..."
              aria-label="Search research releases"
              className="w-full rounded-md border border-zinc-200 bg-white py-2 pr-9 pl-9 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors hover:border-zinc-300 focus:border-blue-700"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search query"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500 tnum">
            <span>
              Showing {filteredPosts.length} of {posts.length}{" "}
              {posts.length === 1 ? "release" : "releases"}
            </span>
            {isFiltered ? (
              <button
                type="button"
                onClick={clearFilters}
                className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
              >
                Reset filters
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Empty state */}
      {filteredPosts.length === 0 ? (
        <EmptyState
          tone="empty"
          title="No matching research releases"
          description={RESEARCH_BLOG_COPY.emptyState}
          action={
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className="space-y-10">
          {/* Lead featured release */}
          {leadPost ? (
            <article className="rounded-md border border-zinc-200 bg-zinc-50 p-5 sm:p-7">
              <div className="space-y-4">
                <div className="space-y-2">
                  <h2 className="text-xl font-semibold leading-snug text-zinc-950 sm:text-2xl">
                    <Link href={leadPost.href} className="editorial-link">
                      {leadPost.title}
                    </Link>
                  </h2>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-zinc-600 tnum">
                    <Badge tone={kindTone(leadPost.kind)}>{leadPost.kind}</Badge>
                    <time
                      dateTime={leadPost.date}
                      className="font-medium text-zinc-800"
                    >
                      {leadPost.date}
                    </time>
                    <span>
                      {leadPost.readMinutes} min read ·{" "}
                      {leadPost.wordCount.toLocaleString()} words
                    </span>
                    <code className="font-code break-all text-zinc-500">
                      {leadPost.relPath}
                    </code>
                  </div>
                </div>

                <p className="max-w-3xl text-sm leading-6 text-zinc-700">
                  {leadPost.summary}
                </p>

                {leadPost.keyTakeaways.length > 0 ? (
                  <div className="border-t border-zinc-200 pt-4">
                    <h3 className="text-xs font-semibold text-zinc-900">
                      Key takeaways
                    </h3>
                    <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm leading-6 text-zinc-700">
                      {leadPost.keyTakeaways.map((point, idx) => (
                        <li key={idx}>{point}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {leadPost.relatedSources.length > 0 ? (
                  <div className="border-t border-zinc-200 pt-4">
                    <h3 className="text-xs font-semibold text-zinc-900">
                      Highlighted sources
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-xs text-zinc-600">
                      {leadPost.relatedSources.map((src) => (
                        <li
                          key={src.sourceId}
                          className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                        >
                          {src.href ? (
                            <Link
                              href={src.href}
                              className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
                            >
                              {src.designation ? (
                                <span>{src.designation} </span>
                              ) : null}
                              <code className="font-code">{src.sourceId}</code>
                            </Link>
                          ) : (
                            <code className="font-code text-zinc-800">
                              {src.sourceId}
                            </code>
                          )}
                          {src.periodDays !== null ? (
                            <span className="text-zinc-500 tnum">
                              (P = {fmtNum(src.periodDays, 2)} d
                              {src.eccentricity !== null
                                ? `, e = ${fmtNum(src.eccentricity, 3)}`
                                : ""}
                              )
                            </span>
                          ) : null}
                          <span className="text-zinc-600">— {src.role}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-200 pt-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <ButtonLink href={leadPost.href} variant="primary" size="sm">
                      <span>Read release</span>
                      <ArrowRight
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className="h-3.5 w-3.5"
                      />
                    </ButtonLink>
                    <Link
                      href={leadPost.libraryHref}
                      className="editorial-link text-xs text-zinc-600"
                    >
                      Raw report file
                    </Link>
                  </div>

                  {leadPost.subReports.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span className="text-zinc-500">Sub-reports:</span>
                      {leadPost.subReports.map((sub) => (
                        <Link
                          key={sub.relPath}
                          href={sub.href}
                          className="editorial-link text-zinc-700"
                        >
                          {sub.title}
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            </article>
          ) : null}

          {/* Chronological editorial list */}
          {listPosts.length > 0 ? (
            <section aria-label="All research releases">
              <ol className="divide-y divide-zinc-200 border-y border-zinc-200">
                {listPosts.map((post) => {
                  const previewSubReports = post.subReports.slice(0, 4);
                  const hiddenSubCount =
                    post.subReports.length - previewSubReports.length;

                  return (
                    <li
                      key={post.slug}
                      className="grid grid-cols-1 gap-3 py-6 sm:grid-cols-12 sm:gap-6"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-zinc-500 tnum sm:col-span-3 sm:flex-col sm:items-start">
                        <time
                          dateTime={post.date}
                          className="font-medium text-zinc-800"
                        >
                          {post.date}
                        </time>
                        <Badge tone={kindTone(post.kind)}>{post.kind}</Badge>
                        <span>
                          {post.readMinutes} min read ·{" "}
                          {post.wordCount.toLocaleString()} words
                        </span>
                      </div>

                      <div className="min-w-0 space-y-2.5 sm:col-span-9">
                        <h3 className="text-base font-semibold leading-snug text-zinc-950 sm:text-lg">
                          <Link href={post.href} className="editorial-link">
                            {post.title}
                          </Link>
                        </h3>

                        <p className="text-sm leading-6 text-zinc-600">
                          {post.summary}
                        </p>

                        {post.tags.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {post.tags.map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        ) : null}

                        {previewSubReports.length > 0 ? (
                          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-zinc-500">
                            <span className="inline-flex items-center gap-1 font-medium text-zinc-600">
                              <FileText
                                strokeWidth={1.6}
                                aria-hidden="true"
                                className="h-3.5 w-3.5 text-zinc-400"
                              />
                              <span>Sub-reports:</span>
                            </span>
                            {previewSubReports.map((sub) => (
                              <Link
                                key={sub.relPath}
                                href={sub.href}
                                className="editorial-link text-zinc-700"
                              >
                                {sub.title}
                              </Link>
                            ))}
                            {hiddenSubCount > 0 ? (
                              <Link
                                href={post.href}
                                className="editorial-link text-zinc-500 tnum"
                              >
                                +{hiddenSubCount} more
                              </Link>
                            ) : null}
                          </div>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs">
                          <Link
                            href={post.href}
                            className="inline-flex items-center gap-1 font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
                          >
                            <span>Read release</span>
                            <ArrowRight
                              strokeWidth={1.75}
                              aria-hidden="true"
                              className="h-3 w-3"
                            />
                          </Link>
                          <code className="font-code break-all text-zinc-500">
                            {post.relPath}
                          </code>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
