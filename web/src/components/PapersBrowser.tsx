"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Search } from "lucide-react";
import type {
  DocumentCategory,
  ResearchDocumentMeta,
} from "@/lib/documents";
import { StatusPill } from "./StatusPill";

type CategoryFilter = "all" | DocumentCategory;

const CATEGORY_SECTIONS: Array<{
  key: DocumentCategory;
  title: string;
  description: string;
}> = [
  {
    key: "draft",
    title: "Generated research drafts",
    description:
      "Immutable per-source candidate manuscripts paired with machine-checked claim ledgers and references.",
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

export function PapersBrowser({
  documents,
}: {
  documents: ResearchDocumentMeta[];
}) {
  const [filter, setFilter] = useState<CategoryFilter>("all");
  const [query, setQuery] = useState("");
  const [showSubreports, setShowSubreports] = useState(false);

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
    const q = query.trim().toLowerCase();
    return documents.filter((doc) => {
      if (filter !== "all" && doc.category !== filter) return false;
      if (!q && !showSubreports && doc.parentSlug) return false;
      if (q) {
        const hay = `${doc.title} ${doc.excerpt} ${doc.relPath} ${doc.sourceId ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [documents, filter, query, showSubreports]);

  const tabs: Array<{ key: CategoryFilter; label: string; count: number }> = [
    { key: "all", label: "All", count: counts.all },
    { key: "draft", label: "Research drafts", count: counts.draft },
    { key: "run", label: "Reports", count: counts.run },
    { key: "strategy", label: "Strategy", count: counts.strategy },
  ];

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="flex flex-col gap-3 border-b border-zinc-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1">
          {tabs.map((tab) => {
            const active = filter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors tnum ${
                  active
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                }`}
              >
                {tab.label}{" "}
                <span className={active ? "text-zinc-300" : "text-zinc-400"}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-zinc-600">
            <input
              type="checkbox"
              checked={showSubreports}
              onChange={(e) => setShowSubreports(e.target.checked)}
              className="rounded border-zinc-300 text-blue-700 focus:ring-blue-600"
            />
            <span>Expand sub-reports</span>
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, source ID, path..."
              aria-label="Search papers and reports"
              className="w-60 rounded-md border border-zinc-200 bg-white py-1.5 pr-3 pl-8 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-md border border-zinc-200 bg-zinc-50 p-6 text-sm text-zinc-600">
          No documents match the current filter.
        </div>
      ) : (
        <div className="space-y-10">
          {CATEGORY_SECTIONS.map((section) => {
            const items = filtered.filter((d) => d.category === section.key);
            if (items.length === 0) return null;

            return (
              <section key={section.key}>
                <div className="mb-3">
                  <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                    {section.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {section.description}
                  </p>
                </div>

                <div className="divide-y divide-zinc-200 border-y border-zinc-200">
                  {items.map((doc) => {
                    const subdocs = childMap.get(doc.slug.join("/")) ?? [];
                    return (
                      <article key={doc.relPath} className="py-4">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={doc.href}
                                className="text-sm font-medium text-zinc-950 hover:text-blue-700"
                              >
                                {doc.title}
                              </Link>
                              {doc.category === "draft" ? (
                                <StatusPill tone="accent">
                                  Unsubmitted draft
                                </StatusPill>
                              ) : null}
                            </div>

                            {doc.excerpt ? (
                              <p className="mt-1 max-w-3xl text-xs leading-5 text-zinc-600">
                                {doc.excerpt}
                              </p>
                            ) : null}

                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 tnum">
                              <span className="font-code text-[11px] text-zinc-500">
                                {doc.relPath}
                              </span>
                              {doc.date ? <span>{doc.date}</span> : null}
                              <span>{doc.readMinutes} min read</span>
                              <span>{doc.wordCount.toLocaleString()} words</span>
                              {doc.sourceId ? (
                                <Link
                                  href={`/star/${doc.sourceId}`}
                                  className="text-blue-700 hover:underline"
                                >
                                  Open fit record
                                </Link>
                              ) : null}
                            </div>

                            {!showSubreports && !query && subdocs.length > 0 ? (
                              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                                <span className="text-zinc-400">
                                  Sub-reports:
                                </span>
                                {subdocs.map((sub) => (
                                  <Link
                                    key={sub.relPath}
                                    href={sub.href}
                                    className="text-blue-700 hover:underline"
                                  >
                                    {sub.slug.at(-1)?.replace(/[-_]/g, " ")}
                                  </Link>
                                ))}
                              </div>
                            ) : null}
                          </div>

                          <Link
                            href={doc.href}
                            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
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
