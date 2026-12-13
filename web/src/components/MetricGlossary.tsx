"use client";

import { useMemo, useState } from "react";
import { BookOpen, ChevronDown, ChevronRight, Search } from "lucide-react";
import { METRIC_GLOSSARY, type MetricGlossaryEntry } from "@/lib/copy";
import { Button, EmptyState } from "@/components/ui";

export interface MetricGlossaryProps {
  defaultOpen?: boolean;
  collapsible?: boolean;
  entries?: readonly MetricGlossaryEntry[];
  id?: string;
  className?: string;
}

export function MetricGlossary({
  defaultOpen = false,
  collapsible = true,
  entries = METRIC_GLOSSARY,
  id = "metric-glossary",
  className = "",
}: MetricGlossaryProps) {
  const [open, setOpen] = useState(!collapsible || defaultOpen);
  const [query, setQuery] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((entry) => {
      const haystack = [
        entry.symbol,
        entry.term,
        entry.unit,
        entry.definition,
        entry.threshold,
        entry.limitNote,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [entries, query]);

  const panelId = `${id}-panel`;

  return (
    <section
      id={id}
      aria-label="Pipeline metric glossary"
      className={`border-y border-zinc-200 ${className}`.trim()}
    >
      {collapsible ? (
        <div className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((prev) => !prev)}
            className="flex min-w-0 items-center gap-2 text-left text-sm font-semibold text-zinc-950 transition-colors hover:text-blue-700"
          >
            {open ? (
              <ChevronDown
                strokeWidth={1.75}
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-zinc-500"
              />
            ) : (
              <ChevronRight
                strokeWidth={1.75}
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-zinc-500"
              />
            )}
            <BookOpen
              strokeWidth={1.75}
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-zinc-500"
            />
            <span>Metric definitions and vetting thresholds</span>
            <span className="text-xs font-normal text-zinc-500 tnum">
              ({entries.length} terms)
            </span>
          </button>

          <p className="pl-6 text-xs text-zinc-500 sm:pl-0">
            TUWE, ΔBIC_j, LOTO, ESS, RUWE, a0, f(M), VIMO, SB1 dilution, and
            UNAVAILABLE vs FAIL.
          </p>
        </div>
      ) : null}

      {open ? (
        <div
          id={panelId}
          className={collapsible ? "border-t border-zinc-200 py-4" : "py-4"}
        >
          <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:w-80">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by symbol, metric, or threshold"
                aria-label="Filter metric glossary"
                className="w-full rounded-md border border-zinc-200 bg-white py-1.5 pr-3 pl-8 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-3 text-xs text-zinc-500 tnum">
              <span>
                {filtered.length} of {entries.length} metrics
              </span>
              {query.trim().length > 0 ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="font-medium text-blue-700 hover:underline"
                >
                  Clear filter
                </button>
              ) : null}
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              compact
              title="No glossary metrics match that query"
              description="Try searching for TUWE, BIC, LOTO, ESS, RUWE, parallax, VIMO, SB1, or UNAVAILABLE."
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setQuery("")}
                >
                  Clear filter
                </Button>
              }
            />
          ) : (
            <dl className="divide-y divide-zinc-200 border-t border-zinc-200">
              {filtered.map((entry) => {
                const isExpanded = expandedKey === entry.key;
                return (
                  <div key={entry.key} className="py-3">
                    <dt>
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() =>
                          setExpandedKey(isExpanded ? null : entry.key)
                        }
                        className="flex w-full items-start justify-between gap-3 text-left"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="text-sm font-semibold text-zinc-950 tnum">
                              {entry.symbol}
                            </span>
                            <span className="text-xs font-medium text-zinc-700">
                              {entry.term}
                            </span>
                            <span className="text-xs text-zinc-500">
                              · {entry.unit}
                            </span>
                          </div>
                          <p className="mt-1 max-w-3xl text-xs leading-5 text-zinc-600">
                            {entry.definition}
                          </p>
                        </div>

                        <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs text-zinc-500">
                          <span className="hidden sm:inline">
                            {isExpanded ? "Less" : "Limits"}
                          </span>
                          {isExpanded ? (
                            <ChevronDown
                              strokeWidth={1.75}
                              aria-hidden="true"
                              className="h-3.5 w-3.5"
                            />
                          ) : (
                            <ChevronRight
                              strokeWidth={1.75}
                              aria-hidden="true"
                              className="h-3.5 w-3.5"
                            />
                          )}
                        </span>
                      </button>
                    </dt>

                    <dd className="mt-2 max-w-3xl space-y-1.5 text-xs leading-5">
                      <p className="text-zinc-800 tnum">
                        <span className="font-medium text-zinc-950">
                          Threshold:{" "}
                        </span>
                        {entry.threshold}
                      </p>
                      {isExpanded ? (
                        <p className="text-zinc-600">
                          <span className="font-medium text-zinc-900">
                            Known limit:{" "}
                          </span>
                          {entry.limitNote}
                        </p>
                      ) : null}
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
        </div>
      ) : null}
    </section>
  );
}
