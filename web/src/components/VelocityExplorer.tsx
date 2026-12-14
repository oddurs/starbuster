"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { fmtNum, formatNicheLabel } from "@/lib/format";
import { WORKBENCH_COPY } from "@/lib/copy";
import {
  DEFAULT_VELOCITY_FILTERS,
  syncUrlParams,
  type AmbiguityFilter,
  type ModeCountFilter,
  type VelocityExplorerFilters,
} from "@/lib/url-state";
import type { VelocityExplorerData } from "@/lib/results";
import { RVModeComparison } from "@/components/RVModeComparison";
import {
  Badge,
  Button,
  Callout,
  EmptyState,
  MetricStrip,
  SearchInput,
  SectionHeader,
  Select,
  type MetricStripItem,
  type SelectOption,
} from "@/components/ui";

const AMBIGUITY_OPTIONS: readonly SelectOption[] = [
  { value: "ALL", label: "All ΔBIC gaps" },
  { value: "AMBIGUOUS", label: "Ambiguous (ΔBIC < 10)" },
  { value: "DECISIVE", label: "Decisive (ΔBIC ≥ 10)" },
];

const MODE_COUNT_OPTIONS: readonly SelectOption[] = [
  { value: "ALL", label: "All mode counts" },
  { value: "MULTI", label: "Multi-mode (≥ 2)" },
  { value: "SINGLE", label: "Single mode (1)" },
  { value: "ERROR", label: "Search errors (0)" },
];

function serializeVelocitySyncState(
  filters: VelocityExplorerFilters
): string {
  return JSON.stringify({
    q: filters.q.trim(),
    ambiguity: filters.ambiguity,
    modes: filters.modes,
  });
}

export function VelocityExplorer({
  data,
  initialFilters = DEFAULT_VELOCITY_FILTERS,
}: {
  data: VelocityExplorerData;
  initialFilters?: VelocityExplorerFilters;
}) {
  const [query, setQuery] = useState(initialFilters.q);
  const deferredQuery = useDeferredValue(query);
  const [ambiguityFilter, setAmbiguityFilter] = useState<AmbiguityFilter>(
    initialFilters.ambiguity
  );
  const [modeCountFilter, setModeCountFilter] = useState<ModeCountFilter>(
    initialFilters.modes
  );
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [visibleCount, setVisibleCount] = useState<number>(20);

  const incomingInitialKey = serializeVelocitySyncState(initialFilters);
  const prevInitialKeyRef = useRef<string>(incomingInitialKey);
  const lastSyncedKeyRef = useRef<string>(incomingInitialKey);

  useEffect(() => {
    if (prevInitialKeyRef.current !== incomingInitialKey) {
      prevInitialKeyRef.current = incomingInitialKey;
      lastSyncedKeyRef.current = incomingInitialKey;
      setQuery(initialFilters.q);
      setAmbiguityFilter(initialFilters.ambiguity);
      setModeCountFilter(initialFilters.modes);
    }
  }, [incomingInitialKey, initialFilters]);

  const currentSyncKey = serializeVelocitySyncState({
    q: deferredQuery,
    ambiguity: ambiguityFilter,
    modes: modeCountFilter,
  });

  useEffect(() => {
    if (currentSyncKey === lastSyncedKeyRef.current) return;
    lastSyncedKeyRef.current = currentSyncKey;
    syncUrlParams(
      {
        q: deferredQuery.trim(),
        ambiguity: ambiguityFilter,
        modes: modeCountFilter,
      },
      {
        q: "",
        ambiguity: "ALL",
        modes: "ALL",
      }
    );
  }, [currentSyncKey, deferredQuery, ambiguityFilter, modeCountFilter]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return data.rows.filter((row) => {
      if (ambiguityFilter === "AMBIGUOUS") {
        if (
          row.status !== "scored" ||
          row.top_two_delta_bic === null ||
          row.top_two_delta_bic >= 10
        ) {
          return false;
        }
      } else if (ambiguityFilter === "DECISIVE") {
        if (
          row.status !== "scored" ||
          (row.top_two_delta_bic !== null && row.top_two_delta_bic < 10)
        ) {
          return false;
        }
      }

      if (modeCountFilter === "MULTI" && row.modes.length < 2) return false;
      if (
        modeCountFilter === "SINGLE" &&
        (row.status !== "scored" || row.modes.length !== 1)
      ) {
        return false;
      }
      if (modeCountFilter === "ERROR" && row.status !== "error") return false;

      if (q) {
        const hay = [
          row.source_id,
          row.designation ?? "",
          row.niche,
          formatNicheLabel(row.niche),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.rows, deferredQuery, ambiguityFilter, modeCountFilter]);

  const toggleRow = (sourceId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(sourceId)) {
        next.delete(sourceId);
      } else {
        next.add(sourceId);
      }
      return next;
    });
  };

  useEffect(() => {
    const syncHashTarget = () => {
      const hash = window.location.hash.replace(/^#/, "").trim();
      if (!hash) return;
      if (!data.rows.some((r) => r.source_id === hash)) return;

      setQuery("");
      setAmbiguityFilter("ALL");
      setModeCountFilter("ALL");
      setVisibleCount(data.rows.length);
      setExpandedIds((prev) => {
        if (prev.has(hash)) return prev;
        const next = new Set(prev);
        next.add(hash);
        return next;
      });

      window.requestAnimationFrame(() => {
        const el = document.getElementById(hash);
        const prefersReducedMotion = window.matchMedia(
          "(prefers-reduced-motion: reduce)"
        ).matches;
        el?.scrollIntoView({
          behavior: prefersReducedMotion ? "auto" : "smooth",
          block: "start",
        });
      });
    };

    syncHashTarget();
    window.addEventListener("hashchange", syncHashTarget);
    return () => window.removeEventListener("hashchange", syncHashTarget);
  }, [data.rows]);

  const hasDeferredFilters =
    deferredQuery.trim().length > 0 ||
    ambiguityFilter !== "ALL" ||
    modeCountFilter !== "ALL";

  const hasFilters = hasDeferredFilters || query.trim().length > 0;

  const resetFilters = () => {
    setQuery("");
    setAmbiguityFilter("ALL");
    setModeCountFilter("ALL");
    setVisibleCount(20);
  };

  const displayed = hasDeferredFilters
    ? filtered
    : filtered.slice(0, visibleCount);
  const remainingCount = filtered.length - displayed.length;

  const metrics: MetricStripItem[] = [
    {
      label: "Screened sources",
      value: data.counts.screened,
      detail:
        data.counts.queuedTotal > 0
          ? `${data.counts.queuedTotal} queued outside this list`
          : "All catalog targets screened",
    },
    {
      label: "RV period rankings",
      value: data.counts.ranked,
      detail: `${data.counts.ambiguousBelow2Bic} near-tied (ΔBIC < 2)`,
    },
    {
      label: "Excluded from RV search",
      value: data.counts.excluded,
      detail: "Insufficient or absent epoch RVs",
    },
    {
      label: "Search errors / unrecorded",
      value: data.counts.errors + data.counts.missing,
      tone: data.counts.errors > 0 ? "warn" : "default",
      detail: `${data.counts.errors} errors · ${data.counts.missing} unrecorded`,
    },
  ];

  return (
    <div className="space-y-8">
      <MetricStrip items={metrics} bordered="bottom" columns={4} />

      {WORKBENCH_COPY.velocities.caveat ? (
        <Callout tone="neutral" title="Interpretation of RV-only ΔBIC gaps">
          {WORKBENCH_COPY.velocities.caveat}
        </Callout>
      ) : null}

      {data.rows.length > 0 ? (
        <section
          aria-label="Ranked RV period alternatives"
          className="space-y-4"
        >
          <SectionHeader
            as="h2"
            title={`Scored targets (${data.rows.length})`}
            description="Smallest gaps between the two leading RV periods appear first. Open any row to inspect retained period modes and maximum velocity divergence epochs."
          />

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <SearchInput
              size="sm"
              value={query}
              onValueChange={setQuery}
              placeholder="Search source ID or designation..."
              aria-label="Filter RV targets by source ID or designation"
              wrapperClassName="w-full sm:max-w-xs sm:flex-1"
            />
            <Select
              size="sm"
              value={ambiguityFilter}
              onChange={(e) =>
                setAmbiguityFilter(e.target.value as AmbiguityFilter)
              }
              options={AMBIGUITY_OPTIONS}
              aria-label="Filter by top-two ΔBIC ambiguity"
              wrapperClassName="w-full sm:w-48"
            />
            <Select
              size="sm"
              value={modeCountFilter}
              onChange={(e) =>
                setModeCountFilter(e.target.value as ModeCountFilter)
              }
              options={MODE_COUNT_OPTIONS}
              aria-label="Filter by retained mode count"
              wrapperClassName="w-full sm:w-44"
            />
            <div className="flex items-center gap-3 text-xs text-[var(--ink-muted)] tnum sm:ml-auto">
              <span>
                Showing {displayed.length} of {filtered.length}
                {filtered.length !== data.rows.length
                  ? ` (${data.rows.length} total)`
                  : ""}
              </span>
              {hasFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="cursor-pointer font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                >
                  Reset filters
                </button>
              ) : null}
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              compact
              title="No RV rankings match these filters"
              description="Reset the search query, ambiguity threshold, or mode-count filter to view all scored targets."
              action={
                <Button size="sm" variant="secondary" onClick={resetFilters}>
                  Reset filters
                </Button>
              }
            />
          ) : (
            <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)]">
              <div className="hidden grid-cols-[2.2fr_1fr_1fr_0.9fr_0.7fr] gap-2 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-2.5 text-right text-xs font-medium text-[var(--ink-secondary)] md:grid">
                <span className="text-left">Gaia DR4 source</span>
                <span>Best period (d)</span>
                <span>Next period (d)</span>
                <span>Top-two ΔBIC</span>
                <span>Modes</span>
              </div>

              <div className="divide-y divide-[var(--border-default)]">
                {displayed.map((row) => {
                  const isOpen = expandedIds.has(row.source_id);
                  const panelId = `rv-panel-${row.source_id}`;
                  const isAmbiguous =
                    row.status === "scored" &&
                    row.top_two_delta_bic !== null &&
                    row.top_two_delta_bic < 10;

                  return (
                    <div
                      key={row.source_id}
                      id={row.source_id}
                      className="scroll-mt-20"
                    >
                      <button
                        type="button"
                        onClick={() => toggleRow(row.source_id)}
                        aria-expanded={isOpen}
                        aria-controls={isOpen ? panelId : undefined}
                        className="w-full cursor-pointer px-4 py-3 text-left transition-colors hover:bg-[var(--bg-subtle)]"
                      >
                        <span className="grid grid-cols-2 items-center gap-x-3 gap-y-2 text-xs text-[var(--ink-primary)] tnum md:grid-cols-[2.2fr_1fr_1fr_0.9fr_0.7fr] md:gap-2 md:text-right">
                          <span className="col-span-2 flex min-w-0 items-start gap-2 text-left md:col-span-1">
                            {isOpen ? (
                              <ChevronDown
                                strokeWidth={1.75}
                                aria-hidden="true"
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-primary)]"
                              />
                            ) : (
                              <ChevronRight
                                strokeWidth={1.75}
                                aria-hidden="true"
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]"
                              />
                            )}
                            <span className="min-w-0">
                              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                {row.designation ? (
                                  <span className="font-semibold text-[var(--ink-primary)]">
                                    {row.designation}
                                  </span>
                                ) : null}
                                <code className="font-code font-medium text-[var(--accent)]">
                                  {row.source_id}
                                </code>
                              </span>
                              <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
                                <Badge
                                  tone={
                                    row.mode === "error"
                                      ? "fail"
                                      : row.passed
                                        ? "pass"
                                        : "neutral"
                                  }
                                >
                                  {row.mode === "error"
                                    ? "Primary fit error"
                                    : row.passed
                                      ? "Primary passed"
                                      : "Primary rejected"}
                                </Badge>
                                {row.status === "error" ? (
                                  <Badge tone="fail">RV search error</Badge>
                                ) : isAmbiguous ? (
                                  <Badge tone="warn">Ambiguous</Badge>
                                ) : null}
                              </span>
                            </span>
                          </span>

                          <span>
                            <span className="block text-[11px] text-[var(--ink-muted)] md:hidden">
                              Best period (d)
                            </span>
                            {fmtNum(row.modes[0]?.period_days, 4)}
                          </span>

                          <span>
                            <span className="block text-[11px] text-[var(--ink-muted)] md:hidden">
                              Next period (d)
                            </span>
                            {fmtNum(row.modes[1]?.period_days, 4)}
                          </span>

                          <span className="font-medium text-[var(--ink-primary)]">
                            <span className="block text-[11px] font-normal text-[var(--ink-muted)] md:hidden">
                              Top-two ΔBIC
                            </span>
                            {fmtNum(row.top_two_delta_bic)}
                          </span>

                          <span className="text-[var(--ink-secondary)]">
                            <span className="block text-[11px] text-[var(--ink-muted)] md:hidden">
                              Retained modes
                            </span>
                            {row.modes.length}
                          </span>
                        </span>
                      </button>

                      {isOpen ? (
                        <div
                          id={panelId}
                          className="border-t border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-4"
                        >
                          <RVModeComparison row={row} />
                          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
                            {row.passed ? (
                              <Link
                                href={`/star/${row.source_id}`}
                                className="font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                              >
                                Open primary fit dossier
                              </Link>
                            ) : null}
                            <Link
                              href={`/verification#${row.source_id}`}
                              className="font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                            >
                              Verification decision
                            </Link>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {remainingCount > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-default)] pt-3 text-xs text-[var(--ink-muted)] tnum">
              <span>
                Showing {displayed.length} of {filtered.length} scored targets
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setVisibleCount((prev) => prev + 25)}
                >
                  Show {Math.min(25, remainingCount)} more ({remainingCount}{" "}
                  remaining)
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setVisibleCount(filtered.length)}
                >
                  Show all {filtered.length}
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      ) : (
        <EmptyState
          tone="unavailable"
          title="No radial-velocity rankings recorded"
          description={WORKBENCH_COPY.velocities.emptyState}
          codeDetail="results/discoveries.json"
        />
      )}
    </div>
  );
}
