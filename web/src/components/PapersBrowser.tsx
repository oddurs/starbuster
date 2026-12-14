"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type {
  DocumentCategory,
  ResearchDocumentMeta,
} from "@/lib/documents";
import {
  DEFAULT_PAPERS_FILTERS,
  syncUrlParams,
  type PapersBrowserFilters,
  type PapersCategoryFilter,
} from "@/lib/url-state";
import {
  Badge,
  Button,
  EmptyState,
  SearchInput,
  Tabs,
  type TabItem,
} from "@/components/ui";

type CategoryFilter = PapersCategoryFilter;

const CATEGORY_SECTIONS: Array<{
  key: DocumentCategory;
  title: string;
  description: string;
}> = [
  {
    key: "draft",
    title: "Generated research drafts",
    description:
      "Current and archived manuscripts with their claim ledgers and references.",
  },
  {
    key: "run",
    title: "Discovery and engine reports",
    description:
      "Dated screening dossiers, solver validation experiments, RV-mode audits, and eclipse-motion analyses.",
  },
  {
    key: "strategy",
    title: "Research strategy and standards",
    description:
      "Comparative software reviews, evidence qualification policies, and release criteria.",
  },
];

function serializePapersSyncState(filters: PapersBrowserFilters): string {
  return JSON.stringify({
    cat: filters.cat,
    q: filters.q.trim(),
    sub: filters.sub ? "1" : "",
  });
}

export function PapersBrowser({
  documents,
  initialFilters = DEFAULT_PAPERS_FILTERS,
}: {
  documents: ResearchDocumentMeta[];
  initialFilters?: PapersBrowserFilters;
}) {
  const [filter, setFilter] = useState<CategoryFilter>(initialFilters.cat);
  const [query, setQuery] = useState(initialFilters.q);
  const deferredQuery = useDeferredValue(query);
  const [showSubreports, setShowSubreports] = useState(initialFilters.sub);

  const incomingInitialKey = serializePapersSyncState(initialFilters);
  const prevInitialKeyRef = useRef<string>(incomingInitialKey);
  const lastSyncedKeyRef = useRef<string>(incomingInitialKey);

  useEffect(() => {
    if (prevInitialKeyRef.current !== incomingInitialKey) {
      prevInitialKeyRef.current = incomingInitialKey;
      lastSyncedKeyRef.current = incomingInitialKey;
      setFilter(initialFilters.cat);
      setQuery(initialFilters.q);
      setShowSubreports(initialFilters.sub);
    }
  }, [incomingInitialKey, initialFilters]);

  const currentSyncKey = serializePapersSyncState({
    cat: filter,
    q: deferredQuery,
    sub: showSubreports,
  });

  useEffect(() => {
    if (currentSyncKey === lastSyncedKeyRef.current) return;
    lastSyncedKeyRef.current = currentSyncKey;
    syncUrlParams(
      {
        cat: filter,
        q: deferredQuery.trim(),
        sub: showSubreports ? "1" : "",
      },
      {
        cat: "all",
        q: "",
        sub: "",
      }
    );
  }, [currentSyncKey, filter, deferredQuery, showSubreports]);

  const counts = useMemo(() => {
    const c = { all: documents.length, draft: 0, run: 0, strategy: 0 };
    for (const d of documents) c[d.category] += 1;
    return c;
  }, [documents]);

  const childMap = useMemo(() => {
    const map = new Map<string, ResearchDocumentMeta[]>();
    for (const doc of documents) {
      if (doc.parentSlug) {
        const list = map.get(doc.parentSlug) ?? [];
        list.push(doc);
        map.set(doc.parentSlug, list);
      }
    }
    return map;
  }, [documents]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (filter !== "all" && doc.category !== filter) return false;
      if (!q && !showSubreports && doc.parentSlug) return false;
      if (q) {
        const hay =
          `${doc.title} ${doc.excerpt} ${doc.relPath} ${doc.sourceId ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [documents, filter, deferredQuery, showSubreports]);

  const tabs: TabItem<CategoryFilter>[] = useMemo(
    () => [
      { value: "all", label: "All", count: counts.all },
      { value: "draft", label: "Research drafts", count: counts.draft },
      { value: "run", label: "Reports", count: counts.run },
      { value: "strategy", label: "Strategy", count: counts.strategy },
    ],
    [counts]
  );

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="flex flex-col gap-3 border-b border-[var(--border-default)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <Tabs<CategoryFilter>
          items={tabs}
          value={filter}
          onChange={setFilter}
          variant="segmented"
          ariaLabel="Filter documents by category"
        />

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3">
          <label className="flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
            <input
              type="checkbox"
              checked={showSubreports}
              onChange={(e) => setShowSubreports(e.target.checked)}
              className="rounded border-[var(--border-strong)] text-[var(--accent)]"
            />
            <span>Expand sub-reports</span>
          </label>
          <SearchInput
            size="sm"
            value={query}
            onValueChange={setQuery}
            placeholder="Search title, source ID, path..."
            aria-label="Search papers and reports"
            wrapperClassName="w-full sm:w-60"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          compact
          tone="empty"
          title="No matching documents"
          description="No documents match the current category or search query."
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setFilter("all");
                setQuery("");
              }}
            >
              Reset filters
            </Button>
          }
        />
      ) : (
        <div className="space-y-10">
          {CATEGORY_SECTIONS.map((section) => {
            const items = filtered.filter((d) => d.category === section.key);
            if (items.length === 0) return null;

            return (
              <section key={section.key}>
                <div className="mb-3">
                  <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                    {section.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                    {section.description}
                  </p>
                </div>

                <div className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)]">
                  {items.map((doc) => {
                    const subdocs = childMap.get(doc.slug.join("/")) ?? [];
                    return (
                      <article key={doc.relPath} className="py-4">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={doc.href}
                                className="text-sm font-medium text-[var(--ink-primary)] hover:text-[var(--accent)]"
                              >
                                {doc.title}
                              </Link>
                              {doc.category === "draft" ? (
                                <Badge tone="accent">{doc.categoryLabel}</Badge>
                              ) : null}
                            </div>

                            {doc.excerpt ? (
                              <p className="mt-1 max-w-3xl text-xs leading-5 text-[var(--ink-secondary)]">
                                {doc.excerpt}
                              </p>
                            ) : null}

                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ink-muted)] tnum">
                              <span className="font-code text-[11px] text-[var(--ink-muted)]">
                                {doc.relPath}
                              </span>
                              {doc.date ? <span>{doc.date}</span> : null}
                              <span>{doc.readMinutes} min read</span>
                              <span>{doc.wordCount.toLocaleString()} words</span>
                              {doc.sourceId ? (
                                <Link
                                  href={`/star/${doc.sourceId}`}
                                  className="text-[var(--accent)] hover:underline"
                                >
                                  Open fit record
                                </Link>
                              ) : null}
                            </div>

                            {!showSubreports &&
                            !deferredQuery.trim() &&
                            subdocs.length > 0 ? (
                              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                                <span className="text-[var(--ink-muted)]">
                                  Sub-reports:
                                </span>
                                {subdocs.map((sub) => (
                                  <Link
                                    key={sub.relPath}
                                    href={sub.href}
                                    className="text-[var(--accent)] hover:underline"
                                  >
                                    {sub.slug.at(-1)?.replace(/[-_]/g, " ")}
                                  </Link>
                                ))}
                              </div>
                            ) : null}
                          </div>

                          <Link
                            href={doc.href}
                            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)]"
                          >
                            <span>Read</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
