"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ExternalLink } from "lucide-react";
import {
  DEFAULT_SCHOLARLY_FILTERS,
  syncUrlParams,
  type ScholarlyExplorerFilters,
} from "@/lib/url-state";
import {
  Badge,
  Button,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableRow,
  EmptyState,
  SearchInput,
  Select,
  Tabs,
  type BadgeTone,
  type SelectOption,
  type TabItem,
} from "@/components/ui";

export interface ScholarlyOverviewRow {
  source_id: string;
  designation: string | null;
  prior_status: string;
  novelty_status: string;
  claim_kind: string;
  search_coverage_status: string;
  scientific_status: string;
  ready_for_author_review: boolean;
  blocker_count: number;
  orbit_count: number;
  hit_count: number;
}

export interface ScholarlyHitItem {
  title: string;
  url: string;
  identity_status: string;
  matched: string[];
  providers: string[];
}

export const PRIOR_STATUS_LABELS: Record<string, string> = {
  KNOWN_ORBIT: "Known orbit",
  PRIOR_SIGNAL: "Prior signal",
  PRIOR_OBSERVATION: "Prior observation",
  NO_MATCH_IN_SCOPE: "No match in scope",
  UNASSESSED: "Unassessed",
};

export const CLAIM_KIND_LABELS: Record<string, string> = {
  recovery: "Known-system recovery",
  measurement_extension: "Potential measurement extension",
  new_orbit: "Proposed orbit",
  new_companion: "Proposed companion",
  reanalysis: "Reanalysis",
};

export const NOVELTY_STATUS_LABELS: Record<string, string> = {
  PRIOR_ORBIT_FOUND: "Prior orbit found",
  PRIOR_SIGNAL_FOUND: "Prior signal found",
  UNRESOLVED: "Unresolved",
  SUPPORTED_WITHIN_SCOPE: "Supported within scope",
};

function formatEnumLabel(value: string): string {
  const clean = value.trim().replaceAll("_", " ");
  return clean ? `${clean[0].toUpperCase()}${clean.slice(1).toLowerCase()}` : value;
}

function priorTone(status: string): BadgeTone {
  if (status === "KNOWN_ORBIT") return "accent";
  if (status === "PRIOR_SIGNAL" || status === "PRIOR_OBSERVATION") return "warn";
  if (status === "NO_MATCH_IN_SCOPE") return "neutral";
  return "neutral";
}

function noveltyTone(status: string): BadgeTone {
  if (status === "SUPPORTED_WITHIN_SCOPE") return "pass";
  if (status === "PRIOR_ORBIT_FOUND" || status === "PRIOR_SIGNAL_FOUND") {
    return "neutral";
  }
  return "warn";
}

function coverageTone(status: string): BadgeTone {
  if (status === "COMPLETE") return "pass";
  if (status === "INCOMPLETE") return "warn";
  return "neutral";
}

function serializeScholarlySyncState(
  filters: ScholarlyExplorerFilters
): string {
  return JSON.stringify({
    q: filters.q.trim(),
    prior: filters.prior,
    novelty: filters.novelty,
    claim: filters.claim,
  });
}

export function ScholarlyExplorer({
  rows,
  initialFilters = DEFAULT_SCHOLARLY_FILTERS,
}: {
  rows: readonly ScholarlyOverviewRow[];
  initialFilters?: ScholarlyExplorerFilters;
}) {
  const [query, setQuery] = useState(initialFilters.q);
  const deferredQuery = useDeferredValue(query);
  const [priorFilter, setPriorFilter] = useState(initialFilters.prior);
  const [noveltyFilter, setNoveltyFilter] = useState(initialFilters.novelty);
  const [claimFilter, setClaimFilter] = useState(initialFilters.claim);

  const incomingInitialKey = serializeScholarlySyncState(initialFilters);
  const prevInitialKeyRef = useRef<string>(incomingInitialKey);
  const lastSyncedKeyRef = useRef<string>(incomingInitialKey);

  useEffect(() => {
    if (prevInitialKeyRef.current !== incomingInitialKey) {
      prevInitialKeyRef.current = incomingInitialKey;
      lastSyncedKeyRef.current = incomingInitialKey;
      setQuery(initialFilters.q);
      setPriorFilter(initialFilters.prior);
      setNoveltyFilter(initialFilters.novelty);
      setClaimFilter(initialFilters.claim);
    }
  }, [incomingInitialKey, initialFilters]);

  const currentSyncKey = serializeScholarlySyncState({
    q: deferredQuery,
    prior: priorFilter,
    novelty: noveltyFilter,
    claim: claimFilter,
  });

  useEffect(() => {
    if (currentSyncKey === lastSyncedKeyRef.current) return;
    lastSyncedKeyRef.current = currentSyncKey;
    syncUrlParams(
      {
        q: deferredQuery.trim(),
        prior: priorFilter,
        novelty: noveltyFilter,
        claim: claimFilter,
      },
      {
        q: "",
        prior: "ALL",
        novelty: "ALL",
        claim: "ALL",
      }
    );
  }, [currentSyncKey, deferredQuery, priorFilter, noveltyFilter, claimFilter]);

  const priorOptions = useMemo<SelectOption[]>(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      counts.set(row.prior_status, (counts.get(row.prior_status) ?? 0) + 1);
    }
    const ordered = [
      "KNOWN_ORBIT",
      "PRIOR_SIGNAL",
      "PRIOR_OBSERVATION",
      "NO_MATCH_IN_SCOPE",
      "UNASSESSED",
    ].filter((key) => counts.has(key));
    return [
      { value: "ALL", label: "All prior-work states" },
      ...ordered.map((key) => ({
        value: key,
        label: `${PRIOR_STATUS_LABELS[key] ?? formatEnumLabel(key)} (${counts.get(key)})`,
      })),
    ];
  }, [rows]);

  const noveltyOptions = useMemo<SelectOption[]>(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      counts.set(row.novelty_status, (counts.get(row.novelty_status) ?? 0) + 1);
    }
    const ordered = [
      "PRIOR_ORBIT_FOUND",
      "PRIOR_SIGNAL_FOUND",
      "UNRESOLVED",
      "SUPPORTED_WITHIN_SCOPE",
    ].filter((key) => counts.has(key));
    return [
      { value: "ALL", label: "All novelty verdicts" },
      ...ordered.map((key) => ({
        value: key,
        label: `${NOVELTY_STATUS_LABELS[key] ?? formatEnumLabel(key)} (${counts.get(key)})`,
      })),
    ];
  }, [rows]);

  const claimOptions = useMemo<SelectOption[]>(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      counts.set(row.claim_kind, (counts.get(row.claim_kind) ?? 0) + 1);
    }
    const ordered = [
      "recovery",
      "measurement_extension",
      "new_orbit",
      "new_companion",
      "reanalysis",
    ].filter((key) => counts.has(key));
    return [
      { value: "ALL", label: "All claim kinds" },
      ...ordered.map((key) => ({
        value: key,
        label: `${CLAIM_KIND_LABELS[key] ?? formatEnumLabel(key)} (${counts.get(key)})`,
      })),
    ];
  }, [rows]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (priorFilter !== "ALL" && row.prior_status !== priorFilter) {
        return false;
      }
      if (noveltyFilter !== "ALL" && row.novelty_status !== noveltyFilter) {
        return false;
      }
      if (claimFilter !== "ALL" && row.claim_kind !== claimFilter) {
        return false;
      }
      if (q) {
        const hay = `${row.source_id} ${row.designation ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, deferredQuery, priorFilter, noveltyFilter, claimFilter]);

  const hasFilters =
    query.trim().length > 0 ||
    priorFilter !== "ALL" ||
    noveltyFilter !== "ALL" ||
    claimFilter !== "ALL";

  const resetFilters = () => {
    setQuery("");
    setPriorFilter("ALL");
    setNoveltyFilter("ALL");
    setClaimFilter("ALL");
  };

  return (
    <section aria-label="Source reviews" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <SearchInput
          size="sm"
          value={query}
          onValueChange={setQuery}
          placeholder="Search Gaia DR4 source ID or designation..."
          aria-label="Filter reviewed sources by ID or designation"
          wrapperClassName="w-full sm:max-w-xs sm:flex-1"
        />
        <Select
          size="sm"
          value={priorFilter}
          onChange={(e) => setPriorFilter(e.target.value)}
          options={priorOptions}
          aria-label="Filter by prior-work status"
          wrapperClassName="w-full sm:w-48"
        />
        <Select
          size="sm"
          value={noveltyFilter}
          onChange={(e) => setNoveltyFilter(e.target.value)}
          options={noveltyOptions}
          aria-label="Filter by novelty status"
          wrapperClassName="w-full sm:w-48"
        />
        <Select
          size="sm"
          value={claimFilter}
          onChange={(e) => setClaimFilter(e.target.value)}
          options={claimOptions}
          aria-label="Filter by claim kind"
          wrapperClassName="w-full sm:w-52"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)] tnum">
        <span>
          Showing {filtered.length} of {rows.length} audited candidates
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

      {filtered.length === 0 ? (
        <EmptyState
          compact
          title="No source reviews match these filters"
          description="Clear the search query or status filters to view all audited candidates."
          action={
            <Button size="sm" variant="secondary" onClick={resetFilters}>
              Reset filters
            </Button>
          }
        />
      ) : (
        <>
          {/* Mobile 390px Cards */}
          <ul
            aria-label="Audited source reviews"
            className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)] bg-[var(--bg-canvas)] md:hidden"
          >
            {filtered.map((row) => (
              <li key={row.source_id} className="py-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={`/scholarly?source_id=${row.source_id}`}
                      className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm font-semibold text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                    >
                      {row.designation ? (
                        <span className="text-[var(--ink-primary)]">
                          {row.designation}
                        </span>
                      ) : null}
                      <code className="font-code text-xs">{row.source_id}</code>
                    </Link>
                    <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                      {CLAIM_KIND_LABELS[row.claim_kind] ??
                        formatEnumLabel(row.claim_kind)}
                    </p>
                  </div>
                  <Link
                    href={`/scholarly?source_id=${row.source_id}`}
                    className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                  >
                    <span>Review</span>
                    <ArrowUpRight
                      aria-hidden="true"
                      className="h-3.5 w-3.5"
                    />
                  </Link>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <Badge tone={priorTone(row.prior_status)}>
                    {PRIOR_STATUS_LABELS[row.prior_status] ??
                      formatEnumLabel(row.prior_status)}
                  </Badge>
                  <Badge tone={noveltyTone(row.novelty_status)}>
                    {NOVELTY_STATUS_LABELS[row.novelty_status] ??
                      formatEnumLabel(row.novelty_status)}
                  </Badge>
                  <Badge tone={coverageTone(row.search_coverage_status)}>
                    Search: {formatEnumLabel(row.search_coverage_status)}
                  </Badge>
                  <Badge tone={row.ready_for_author_review ? "pass" : "fail"}>
                    {row.ready_for_author_review
                      ? "Ready"
                      : `Blocked (${row.blocker_count})`}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop DataTable */}
          <div className="hidden md:block">
            <DataTable
              caption="Scholarly prior-work and release-readiness audit for passing Gaia DR4 candidates"
              minWidthClassName="min-w-[880px]"
              className="table-fixed text-xs tnum"
            >
              <DataTableHead>
                <tr>
                  <DataTableHeaderCell className="w-[26%]">
                    Gaia DR4 source
                  </DataTableHeaderCell>
                  <DataTableHeaderCell className="w-[15%]">
                    Prior work
                  </DataTableHeaderCell>
                  <DataTableHeaderCell className="w-[23%]">
                    Claim and novelty
                  </DataTableHeaderCell>
                  <DataTableHeaderCell className="w-[13%]">
                    Search coverage
                  </DataTableHeaderCell>
                  <DataTableHeaderCell className="w-[14%]">
                    Author review
                  </DataTableHeaderCell>
                  <DataTableHeaderCell align="right" className="w-[9%]">
                    Audit
                  </DataTableHeaderCell>
                </tr>
              </DataTableHead>
              <DataTableBody>
                {filtered.map((row) => (
                  <DataTableRow key={row.source_id} interactive>
                    <DataTableCell>
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        {row.designation ? (
                          <span className="font-semibold text-[var(--ink-primary)]">
                            {row.designation}
                          </span>
                        ) : null}
                        <code className="font-code text-xs text-[var(--ink-secondary)]">
                          {row.source_id}
                        </code>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                        {row.orbit_count}{" "}
                        {row.orbit_count === 1 ? "prior orbit" : "prior orbits"}{" "}
                        · {row.hit_count.toLocaleString()}{" "}
                        {row.hit_count === 1 ? "search hit" : "search hits"}
                      </div>
                    </DataTableCell>
                    <DataTableCell nowrap>
                      <Badge tone={priorTone(row.prior_status)}>
                        {PRIOR_STATUS_LABELS[row.prior_status] ??
                          formatEnumLabel(row.prior_status)}
                      </Badge>
                    </DataTableCell>
                    <DataTableCell>
                      <div className="font-medium text-[var(--ink-primary)]">
                        {CLAIM_KIND_LABELS[row.claim_kind] ??
                          formatEnumLabel(row.claim_kind)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                        {NOVELTY_STATUS_LABELS[row.novelty_status] ??
                          formatEnumLabel(row.novelty_status)}
                      </div>
                    </DataTableCell>
                    <DataTableCell nowrap>
                      <Badge tone={coverageTone(row.search_coverage_status)}>
                        {formatEnumLabel(row.search_coverage_status)}
                      </Badge>
                    </DataTableCell>
                    <DataTableCell nowrap>
                      <Badge
                        tone={row.ready_for_author_review ? "pass" : "fail"}
                      >
                        {row.ready_for_author_review
                          ? "Ready"
                          : `Blocked (${row.blocker_count})`}
                      </Badge>
                    </DataTableCell>
                    <DataTableCell align="right" nowrap>
                      <Link
                        href={`/scholarly?source_id=${row.source_id}`}
                        className="inline-flex items-center gap-0.5 font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                      >
                        <span>Inspect</span>
                        <ArrowUpRight
                          aria-hidden="true"
                          className="h-3.5 w-3.5"
                        />
                      </Link>
                    </DataTableCell>
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>
          </div>
        </>
      )}
    </section>
  );
}

type HitBucket = "all" | "associated" | "background";

const HITS_PAGE_SIZE = 25;

export function ScholarlyHitsList({
  hits,
}: {
  hits: readonly ScholarlyHitItem[];
}) {
  const associatedCount = useMemo(
    () => hits.filter((h) => h.identity_status !== "NONE").length,
    [hits]
  );
  const backgroundCount = hits.length - associatedCount;

  const [bucket, setBucket] = useState<HitBucket>(
    associatedCount > 0 ? "associated" : "all"
  );
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [visibleCount, setVisibleCount] = useState(HITS_PAGE_SIZE);

  const tabs: TabItem<HitBucket>[] = useMemo(
    () => [
      { value: "all", label: "All hits", count: hits.length },
      {
        value: "associated",
        label: "Possible source matches",
        count: associatedCount,
      },
      {
        value: "background",
        label: "Other search results",
        count: backgroundCount,
      },
    ],
    [hits.length, associatedCount, backgroundCount]
  );

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return hits.filter((hit) => {
      if (bucket === "associated" && hit.identity_status === "NONE") {
        return false;
      }
      if (bucket === "background" && hit.identity_status !== "NONE") {
        return false;
      }
      if (q) {
        const hay = [
          hit.title,
          hit.identity_status,
          ...hit.matched,
          ...hit.providers,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [hits, bucket, deferredQuery]);

  const handleBucketChange = (next: HitBucket) => {
    setBucket(next);
    setVisibleCount(HITS_PAGE_SIZE);
  };

  const handleQueryChange = (next: string) => {
    setQuery(next);
    setVisibleCount(HITS_PAGE_SIZE);
  };

  const visibleHits = filtered.slice(0, visibleCount);
  const remaining = filtered.length - visibleHits.length;

  if (hits.length === 0) {
    return (
      <EmptyState
        compact
        title="No literature records returned"
        description="An empty metadata search cannot establish novelty."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs<HitBucket>
          items={tabs}
          value={bucket}
          onChange={handleBucketChange}
          variant="segmented"
          ariaLabel="Filter literature search hits"
        />
        <SearchInput
          size="sm"
          value={query}
          onValueChange={handleQueryChange}
          placeholder="Filter hits by title or provider..."
          aria-label="Filter literature search hits"
          wrapperClassName="w-full sm:max-w-xs"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          compact
          title="No literature hits match this filter"
          description="Clear the filter or switch tabs to view all recorded search hits."
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setBucket("all");
                setQuery("");
                setVisibleCount(HITS_PAGE_SIZE);
              }}
            >
              Show all hits
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          <div className="text-xs text-[var(--ink-muted)] tnum">
            Showing {visibleHits.length} of {filtered.length} matching records
          </div>

          <ul className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)]">
            {visibleHits.map((hit, idx) => (
              <li key={`${hit.url}-${idx}`} className="space-y-1 py-3 text-sm">
                <a
                  href={hit.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-baseline gap-1.5 font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)] hover:decoration-[var(--accent-hover)]"
                >
                  <span>{hit.title}</span>
                  <ExternalLink
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 self-center"
                  />
                </a>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ink-secondary)]">
                  <Badge
                    tone={
                      hit.identity_status === "IDENTIFIER"
                        ? "accent"
                        : hit.identity_status === "ALIAS"
                          ? "pass"
                          : hit.identity_status === "AMBIGUOUS"
                            ? "warn"
                            : "neutral"
                    }
                  >
                    {formatEnumLabel(hit.identity_status)}
                  </Badge>
                  {hit.matched.length > 0 ? (
                    <span className="font-code text-[11px] text-[var(--ink-secondary)]">
                      {hit.matched.join(", ")}
                    </span>
                  ) : null}
                  {hit.providers.length > 0 ? (
                    <span className="text-[var(--ink-muted)]">
                      · {hit.providers.join(", ")}
                    </span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>

          {remaining > 0 ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setVisibleCount((prev) => prev + HITS_PAGE_SIZE)
                }
              >
                Show {Math.min(HITS_PAGE_SIZE, remaining)} more ({remaining}{" "}
                remaining)
              </Button>
              {remaining > HITS_PAGE_SIZE ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setVisibleCount(filtered.length)}
                >
                  Show all {filtered.length}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
