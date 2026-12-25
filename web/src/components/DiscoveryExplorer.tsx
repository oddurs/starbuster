"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Columns2,
  Download,
  X,
} from "lucide-react";
import type { Discovery, DiscoveryTier } from "@/lib/types";
import {
  fmtMass,
  fmtNum,
  fmtValErr,
  formatClassification,
  formatMode,
  formatNicheLabel,
  formatNssBadge,
  formatSimbadBadge,
} from "@/lib/format";
import { WORKBENCH_COPY } from "@/lib/copy";
import {
  DEFAULT_DISCOVERY_FILTERS,
  syncUrlParams,
  type DiscoveryExplorerFilters,
  type DiscoverySortKey,
  type SortDir,
  type TierFilter,
  type VerificationFilter,
} from "@/lib/url-state";
import {
  Badge,
  Button,
  ButtonLink,
  EmptyState,
  GlossaryTerm,
  SearchInput,
  SectionHeader,
  Select,
  Tabs,
  formatStatusLabel,
  formatTierLabel,
  verificationTone,
  type SelectOption,
  type TabItem,
} from "@/components/ui";

type SortKey = DiscoverySortKey;

const MAX_COMPARE_SELECT = 4;

function csvEscape(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

function buildFilteredCatalogCsv(rows: readonly Discovery[]): string {
  const headers = [
    "designation",
    "source_id",
    "simbad_id",
    "tier",
    "mode",
    "niche",
    "classification",
    "period_d",
    "period_err_d",
    "eccentricity",
    "eccentricity_err",
    "semi_major_axis_mas",
    "semi_major_axis_err_mas",
    "inclination_deg",
    "inclination_err_deg",
    "mass_function_msun",
    "m1_msun",
    "m2_msun",
    "m2_err_msun",
    "parallax_mas",
    "rms_mas",
    "tuwe_single",
    "tuwe_orbit",
    "dbic_vs_single",
    "dbic_vs_accel",
    "dbic_vs_jerk",
    "loto_max_sigma",
    "n_transits",
    "n_rv",
    "verification_status",
    "verification_n_pass",
    "verification_n_warn",
    "verification_n_fail",
    "verification_n_unavailable",
    "nss_status",
  ];

  const lines = [headers.join(",")];
  for (const d of rows) {
    const ver = d.verification;
    const nss = formatNssBadge(d);
    const cells = [
      d.designation ?? "",
      d.source_id,
      d.simbad_id ? d.simbad_id.replace(/\s+/g, " ").trim() : "",
      d.tier,
      d.mode,
      d.niche,
      d.classification,
      d.period,
      d.period_error,
      d.eccentricity,
      d.eccentricity_error,
      d.semi_major_axis,
      d.semi_major_axis_error,
      d.inclination,
      d.inclination_error,
      d.mass_function,
      d.m1 ?? "",
      d.m2 ?? "",
      d.m2_error ?? "",
      d.parallax,
      d.rms_mas,
      d.tuwe_single,
      d.tuwe_orbit,
      d.dbic_vs_single,
      d.dbic_vs_accel,
      d.dbic_vs_jerk,
      d.loto_max_sigma ?? "",
      d.n_transits,
      d.n_rv ?? "",
      ver?.overall_status ?? "PENDING",
      ver?.n_pass ?? "",
      ver?.n_warn ?? "",
      ver?.n_fail ?? "",
      ver?.n_unavailable ?? "",
      nss.label,
    ];
    lines.push(cells.map(csvEscape).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}

const TIER_RANK: Record<DiscoveryTier, number> = {
  GOLD: 0,
  VERIFIED: 1,
  PROVISIONAL: 2,
};

function compareDefaultOrder(a: Discovery, b: Discovery): number {
  const rankDiff = TIER_RANK[a.tier] - TIER_RANK[b.tier];
  if (rankDiff !== 0) return rankDiff;
  return b.dbic_vs_jerk - a.dbic_vs_jerk;
}

const VERIFICATION_OPTIONS: readonly SelectOption[] = [
  { value: "ALL", label: "All verification" },
  { value: "PASS", label: "Verification: Pass" },
  { value: "WARN", label: "Verification: Warn" },
  { value: "FAIL", label: "Verification: Fail" },
  { value: "PENDING", label: "Verification: Pending" },
];

const SORT_OPTIONS: readonly SelectOption[] = [
  { value: "default", label: "Sort: Tier and ΔBIC_j" },
  { value: "dbic_j", label: "Sort: ΔBIC_j" },
  { value: "period", label: "Sort: Period (d)" },
  { value: "eccentricity", label: "Sort: Eccentricity" },
  { value: "m2", label: "Sort: Companion mass (M☉)" },
  { value: "loto", label: "Sort: LOTO max shift (σ)" },
];

interface DiscoveryExplorerProps {
  discoveries: Discovery[];
  initialFilters?: DiscoveryExplorerFilters;
}

function serializeDiscoverySyncState(filters: {
  tier: TierFilter;
  mode: string;
  niche: string;
  classification: string;
  ver: VerificationFilter;
  q: string;
  sort: SortKey;
  dir: SortDir;
}): string {
  return JSON.stringify({
    tier: filters.tier,
    mode: filters.mode,
    niche: filters.niche,
    class: filters.classification,
    ver: filters.ver,
    q: filters.q.trim(),
    sort: filters.sort,
    dir: filters.sort === "default" ? "" : filters.dir,
  });
}

export function DiscoveryExplorer({
  discoveries,
  initialFilters = DEFAULT_DISCOVERY_FILTERS,
}: DiscoveryExplorerProps) {
  const [tierFilter, setTierFilter] = useState<TierFilter>(initialFilters.tier);
  const [modeFilter, setModeFilter] = useState<string>(initialFilters.mode);
  const [nicheFilter, setNicheFilter] = useState<string>(initialFilters.niche);
  const [classFilter, setClassFilter] = useState<string>(
    initialFilters.classification
  );
  const [verFilter, setVerFilter] = useState<VerificationFilter>(
    initialFilters.ver
  );
  const [query, setQuery] = useState<string>(initialFilters.q);
  const deferredQuery = useDeferredValue(query);
  const [sortKey, setSortKey] = useState<SortKey>(initialFilters.sort);
  const [sortDir, setSortDir] = useState<SortDir>(initialFilters.dir);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(10);
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const incomingInitialKey = serializeDiscoverySyncState(initialFilters);
  const prevInitialKeyRef = useRef<string>(incomingInitialKey);
  const lastSyncedKeyRef = useRef<string>(incomingInitialKey);

  useEffect(() => {
    if (prevInitialKeyRef.current !== incomingInitialKey) {
      prevInitialKeyRef.current = incomingInitialKey;
      lastSyncedKeyRef.current = incomingInitialKey;
      setTierFilter(initialFilters.tier);
      setModeFilter(initialFilters.mode);
      setNicheFilter(initialFilters.niche);
      setClassFilter(initialFilters.classification);
      setVerFilter(initialFilters.ver);
      setQuery(initialFilters.q);
      setSortKey(initialFilters.sort);
      setSortDir(initialFilters.dir);
    }
  }, [incomingInitialKey, initialFilters]);

  const currentSyncKey = serializeDiscoverySyncState({
    tier: tierFilter,
    mode: modeFilter,
    niche: nicheFilter,
    classification: classFilter,
    ver: verFilter,
    q: deferredQuery,
    sort: sortKey,
    dir: sortDir,
  });

  useEffect(() => {
    if (currentSyncKey === lastSyncedKeyRef.current) return;
    lastSyncedKeyRef.current = currentSyncKey;
    syncUrlParams(
      {
        tier: tierFilter,
        mode: modeFilter,
        niche: nicheFilter,
        class: classFilter,
        ver: verFilter,
        q: deferredQuery.trim(),
        sort: sortKey,
        dir: sortKey === "default" ? "" : sortDir,
      },
      {
        tier: "ALL",
        mode: "ALL",
        niche: "ALL",
        class: "ALL",
        ver: "ALL",
        q: "",
        sort: "default",
        dir: "desc",
      }
    );
  }, [
    currentSyncKey,
    tierFilter,
    modeFilter,
    nicheFilter,
    classFilter,
    verFilter,
    deferredQuery,
    sortKey,
    sortDir,
  ]);

  const discoveryById = useMemo(
    () => new Map(discoveries.map((d) => [d.source_id, d])),
    [discoveries]
  );

  const toggleCompareCandidate = (sourceId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(sourceId)) {
        return prev.filter((id) => id !== sourceId);
      }
      if (prev.length >= MAX_COMPARE_SELECT) return prev;
      return [...prev, sourceId];
    });
  };

  const modeOptions = useMemo<SelectOption[]>(() => {
    const set = new Set<string>();
    for (const d of discoveries) set.add(d.mode);
    return [
      { value: "ALL", label: "All fit modes" },
      ...Array.from(set)
        .sort()
        .map((mode) => ({ value: mode, label: formatMode(mode) })),
    ];
  }, [discoveries]);

  const nicheOptions = useMemo<SelectOption[]>(() => {
    const set = new Set<string>();
    for (const d of discoveries) set.add(d.niche);
    return [
      { value: "ALL", label: "All niches" },
      ...Array.from(set)
        .sort()
        .map((niche) => ({ value: niche, label: formatNicheLabel(niche) })),
    ];
  }, [discoveries]);

  const classOptions = useMemo<SelectOption[]>(() => {
    const set = new Set<string>();
    for (const d of discoveries) set.add(d.classification);
    return [
      { value: "ALL", label: "All classes" },
      ...Array.from(set)
        .sort()
        .map((cls) => ({ value: cls, label: formatClassification(cls) })),
    ];
  }, [discoveries]);

  const tierCounts = useMemo(() => {
    const counts: Record<TierFilter, number> = {
      ALL: discoveries.length,
      GOLD: 0,
      VERIFIED: 0,
      PROVISIONAL: 0,
    };
    for (const d of discoveries) {
      counts[d.tier] = (counts[d.tier] ?? 0) + 1;
    }
    return counts;
  }, [discoveries]);

  const tierTabs: TabItem<TierFilter>[] = useMemo(
    () => [
      { value: "ALL", label: "All", count: tierCounts.ALL },
      { value: "GOLD", label: formatTierLabel("GOLD"), count: tierCounts.GOLD },
      {
        value: "VERIFIED",
        label: formatTierLabel("VERIFIED"),
        count: tierCounts.VERIFIED,
      },
      {
        value: "PROVISIONAL",
        label: formatTierLabel("PROVISIONAL"),
        count: tierCounts.PROVISIONAL,
      },
    ],
    [tierCounts]
  );

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const list = discoveries.filter((d) => {
      if (tierFilter !== "ALL" && d.tier !== tierFilter) return false;
      if (modeFilter !== "ALL" && d.mode !== modeFilter) return false;
      if (nicheFilter !== "ALL" && d.niche !== nicheFilter) return false;
      if (classFilter !== "ALL" && d.classification !== classFilter) {
        return false;
      }
      if (verFilter !== "ALL") {
        const status = d.verification?.overall_status ?? null;
        if (verFilter === "PENDING" && status !== null) return false;
        if (verFilter === "FAIL" && status !== "FAIL" && status !== "ERROR") {
          return false;
        }
        if (
          verFilter !== "PENDING" &&
          verFilter !== "FAIL" &&
          status !== verFilter
        ) {
          return false;
        }
      }
      if (q) {
        const haystack = [
          d.designation ?? "",
          d.custom_name ?? "",
          d.source_id,
          d.simbad_id ?? "",
          d.classification,
          d.niche,
          formatNicheLabel(d.niche),
          d.mode,
          d.tier,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortKey === "default") {
        return compareDefaultOrder(a, b);
      }
      const dir = sortDir === "asc" ? 1 : -1;
      const getVal = (item: Discovery): number => {
        switch (sortKey) {
          case "period":
            return item.period;
          case "eccentricity":
            return item.eccentricity;
          case "m2":
            return item.m2 ?? -1;
          case "dbic_j":
            return item.dbic_vs_jerk;
          case "loto":
            return item.loto_max_sigma ?? Number.POSITIVE_INFINITY;
          default:
            return 0;
        }
      };
      return (getVal(a) - getVal(b)) * dir;
    });
  }, [
    discoveries,
    tierFilter,
    modeFilter,
    nicheFilter,
    classFilter,
    verFilter,
    deferredQuery,
    sortKey,
    sortDir,
  ]);

  const hasDeferredFilters =
    tierFilter !== "ALL" ||
    modeFilter !== "ALL" ||
    nicheFilter !== "ALL" ||
    classFilter !== "ALL" ||
    verFilter !== "ALL" ||
    deferredQuery.trim().length > 0;

  const hasFilters = hasDeferredFilters || query.trim().length > 0;

  const resetFilters = () => {
    setTierFilter("ALL");
    setModeFilter("ALL");
    setNicheFilter("ALL");
    setClassFilter("ALL");
    setVerFilter("ALL");
    setQuery("");
    setVisibleCount(10);
  };

  const displayed = hasDeferredFilters
    ? filtered
    : filtered.slice(0, visibleCount);
  const remainingCount = filtered.length - displayed.length;

  const handleExportFilteredCsv = () => {
    if (filtered.length === 0 || typeof document === "undefined") return;
    const csv = buildFilteredCatalogCsv(filtered);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = hasFilters
      ? `starbuster-catalog-filtered-${filtered.length}.csv`
      : `starbuster-catalog-${filtered.length}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const compareHref = useMemo(() => {
    const tokens = compareIds.map((id) => {
      const item = discoveryById.get(id);
      return item?.designation ?? id;
    });
    return `/catalog/compare?ids=${encodeURIComponent(tokens.join(","))}`;
  }, [compareIds, discoveryById]);

  return (
    <section aria-label="Candidate orbits" className="space-y-4">
      <SectionHeader
        as="h2"
        title="Vetted orbit candidates"
        description="Select a candidate to expand its diagnostic orbit plot, transit fit summary, and SIMBAD cross-match, or open the full candidate dossier."
        actions={
          <Tabs
            items={tierTabs}
            value={tierFilter}
            onChange={setTierFilter}
            variant="segmented"
            ariaLabel="Filter by screening tier"
          />
        }
      />

      {/* Filter & Sort Toolbar */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <SearchInput
            size="sm"
            value={query}
            onValueChange={setQuery}
            placeholder="Search ID, designation, SIMBAD"
            aria-label="Filter candidates"
            wrapperClassName="w-full sm:w-64"
          />

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <Select
              size="sm"
              aria-label="Filter by fit mode"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              options={modeOptions}
              wrapperClassName="sm:w-auto"
            />

            <Select
              size="sm"
              aria-label="Filter by search niche"
              value={nicheFilter}
              onChange={(e) => setNicheFilter(e.target.value)}
              options={nicheOptions}
              wrapperClassName="sm:w-auto"
            />

            <Select
              size="sm"
              aria-label="Filter by classification"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              options={classOptions}
              wrapperClassName="sm:w-auto"
            />

            <Select
              size="sm"
              aria-label="Filter by verification verdict"
              value={verFilter}
              onChange={(e) => setVerFilter(e.target.value as VerificationFilter)}
              options={VERIFICATION_OPTIONS}
              wrapperClassName="sm:w-auto"
            />
          </div>

          {hasFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="self-start text-xs font-medium text-[var(--accent)] hover:underline sm:self-center"
            >
              Reset filters
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)] sm:justify-start">
          <span className="tnum">
            {filtered.length} of {discoveries.length} candidates
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Select
              size="sm"
              aria-label="Sort candidates"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              options={SORT_OPTIONS}
              wrapperClassName="w-auto"
            />
            {sortKey !== "default" ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setSortDir((d) => (d === "asc" ? "desc" : "asc"))
                }
                aria-label={
                  sortDir === "asc" ? "Sort descending" : "Sort ascending"
                }
                className="px-2"
              >
                {sortDir === "asc" ? (
                  <ArrowUpNarrowWide className="h-3.5 w-3.5" />
                ) : (
                  <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                )}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="secondary"
              disabled={filtered.length === 0}
              onClick={handleExportFilteredCsv}
              className="no-print"
            >
              <Download
                aria-hidden="true"
                className="h-3.5 w-3.5 text-[var(--ink-muted)]"
              />
              <span className="tnum">
                Export filtered CSV ({filtered.length})
              </span>
            </Button>
          </div>
        </div>
      </div>

      {/* Multi-select Comparison Bar */}
      {compareIds.length > 0 ? (
        <div
          role="region"
          aria-label="Selected candidates for comparison"
          className="no-print sticky top-14 z-20 flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-[var(--accent-border)] bg-[var(--accent-subtle)] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between lg:top-3"
        >
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-medium text-[var(--ink-primary)] tnum">
              Compare ({compareIds.length}/{MAX_COMPARE_SELECT}):
            </span>
            {compareIds.map((id) => {
              const item = discoveryById.get(id);
              const label = item?.designation ?? id;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--accent-border)] bg-[var(--bg-canvas)] px-2 py-0.5 text-xs font-medium text-[var(--ink-primary)] tnum"
                >
                  <span>{label}</span>
                  <button
                    type="button"
                    onClick={() => toggleCompareCandidate(id)}
                    aria-label={`Remove ${label} from comparison`}
                    className="inline-flex cursor-pointer items-center justify-center rounded text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  >
                    <X aria-hidden="true" className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setCompareIds([])}
            >
              Clear
            </Button>
            <ButtonLink href={compareHref} size="sm" variant="primary">
              <Columns2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span className="tnum">
                Compare selected ({compareIds.length})
              </span>
            </ButtonLink>
          </div>
        </div>
      ) : null}

      {/* Main Catalog Views */}
      {discoveries.length === 0 ? (
        <EmptyState
          tone="unavailable"
          title="No vetted candidates in catalog"
          description="Run the discovery pipeline to export vetted catalog results."
          codeDetail="results/discoveries.json"
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          tone="empty"
          title="No matching candidates"
          description={WORKBENCH_COPY.catalog.emptyState}
          action={
            <Button size="sm" variant="secondary" onClick={resetFilters}>
              Reset all filters
            </Button>
          }
        />
      ) : (
        <>
          {/* Unified Responsive Candidate Table/Cards (single DOM for 390px and 1280px) */}
          <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)]">
            <div className="hidden items-center gap-2 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5 text-xs font-medium text-[var(--ink-secondary)] md:grid md:grid-cols-[20px_24px_minmax(170px,2.1fr)_minmax(135px,1.5fr)_72px_66px_66px_66px_70px_104px_60px]">
              <span>
                <span className="sr-only">Compare</span>
              </span>
              <span>
                <span className="sr-only">Expand</span>
              </span>
              <span>Candidate</span>
              <span>Mode and class</span>
              <span className="text-right">Period (d)</span>
              <span className="text-right">Ecc.</span>
              <span className="text-right">
                <GlossaryTerm term="a0">a₀</GlossaryTerm> (mas)
              </span>
              <span className="text-right">M₂ (M☉)</span>
              <span className="text-right">
                <GlossaryTerm term="dbic_j" />
              </span>
              <span>Verification</span>
              <span className="text-right">Dossier</span>
            </div>

            <ul
              aria-label="Vetted orbit candidates"
              className="divide-y divide-[var(--border-default)] text-xs tnum"
            >
              {displayed.map((d) => {
                const isOpen = expandedId === d.source_id;
                const isSelected = compareIds.includes(d.source_id);
                const compareLimitReached =
                  !isSelected && compareIds.length >= MAX_COMPARE_SELECT;
                const ver = d.verification;
                const simbad = formatSimbadBadge(d);
                const nss = formatNssBadge(d);
                const testedCount = ver
                  ? ver.n_tested ?? ver.n_pass + ver.n_warn + ver.n_fail
                  : 0;
                const unavailableCount = ver?.n_unavailable ?? 0;
                const candidateLabel = d.designation ?? d.source_id;

                return (
                  <li
                    key={d.source_id}
                    className={
                      isOpen
                        ? "bg-[var(--accent-subtle)]/35"
                        : isSelected
                          ? "bg-[var(--accent-subtle)]/20"
                          : "bg-[var(--bg-canvas)]"
                    }
                  >
                    <div className="grid grid-cols-2 items-start gap-x-3 gap-y-2 px-3 py-3 transition-colors hover:bg-[var(--bg-subtle)] md:grid-cols-[20px_24px_minmax(170px,2.1fr)_minmax(135px,1.5fr)_72px_66px_66px_66px_70px_104px_60px] md:items-center md:gap-2 md:py-2.5">
                      {/* Desktop compare checkbox */}
                      <div className="no-print hidden md:flex md:items-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={compareLimitReached}
                          onChange={() => toggleCompareCandidate(d.source_id)}
                          aria-label={`Select ${candidateLabel} for side-by-side comparison`}
                          title={
                            compareLimitReached
                              ? `Maximum ${MAX_COMPARE_SELECT} candidates selected`
                              : `Select ${candidateLabel} to compare`
                          }
                          className="h-3.5 w-3.5 cursor-pointer rounded border-[var(--border-strong)] accent-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
                        />
                      </div>

                      {/* Desktop expand toggle */}
                      <div className="no-print hidden md:flex md:items-center">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-label={`${isOpen ? "Collapse" : "Expand"} orbit preview for ${candidateLabel}`}
                          onClick={() =>
                            setExpandedId(isOpen ? null : d.source_id)
                          }
                          className="inline-flex cursor-pointer items-center justify-center rounded p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                        >
                          {isOpen ? (
                            <ChevronDown className="h-3.5 w-3.5 text-[var(--ink-primary)]" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>

                      {/* Candidate */}
                      <div className="col-span-2 min-w-0 md:col-span-1">
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() =>
                              setExpandedId(isOpen ? null : d.source_id)
                            }
                            className="min-w-0 flex-1 cursor-pointer rounded-[var(--radius-sm)] text-left"
                          >
                            <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              {d.designation ? (
                                <span className="whitespace-nowrap text-sm font-semibold text-[var(--ink-primary)] md:text-xs">
                                  {d.designation}
                                </span>
                              ) : null}
                              <code className="font-code text-[11px] text-[var(--ink-secondary)]">
                                {d.source_id}
                              </code>
                            </span>
                            <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                              {d.custom_name
                                ? `${d.custom_name} · `
                                : d.simbad_id
                                  ? `${d.simbad_id.replace(/\s+/g, " ").trim()} · `
                                  : ""}
                              {formatTierLabel(d.tier)} ·{" "}
                              <span>{formatNicheLabel(d.niche)}</span>
                            </span>
                          </button>

                          <label className="no-print inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-[var(--ink-secondary)] md:hidden">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              disabled={compareLimitReached}
                              onChange={() =>
                                toggleCompareCandidate(d.source_id)
                              }
                              aria-label={`Select ${candidateLabel} for comparison`}
                              className="h-3.5 w-3.5 cursor-pointer rounded border-[var(--border-strong)] accent-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
                            />
                            <span>Compare</span>
                          </label>
                        </div>
                      </div>

                      {/* Mode & class */}
                      <div className="col-span-2 min-w-0 md:col-span-1">
                        <div className="text-[var(--ink-primary)]">
                          {formatClassification(d.classification)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                          {formatMode(d.mode)} · {nss.label}
                        </div>
                      </div>

                      {/* Period */}
                      <div className="md:text-right">
                        <span className="block text-[11px] text-[var(--ink-muted)] md:hidden">
                          Period (d)
                        </span>
                        <span className="font-medium text-[var(--ink-primary)]">
                          {fmtNum(d.period, 2)}
                        </span>
                      </div>

                      {/* Eccentricity */}
                      <div className="text-[var(--ink-secondary)] md:text-right">
                        <span className="block text-[11px] text-[var(--ink-muted)] md:hidden">
                          Eccentricity
                        </span>
                        {fmtNum(d.eccentricity, 3)}
                      </div>

                      {/* a0 */}
                      <div className="text-[var(--ink-secondary)] md:text-right">
                        <span className="block text-[11px] text-[var(--ink-muted)] md:hidden">
                          a₀ (mas)
                        </span>
                        {fmtNum(d.semi_major_axis, 3)}
                      </div>

                      {/* M2 */}
                      <div className="text-[var(--ink-secondary)] md:text-right">
                        <span className="block text-[11px] text-[var(--ink-muted)] md:hidden">
                          M₂ (M☉)
                        </span>
                        {fmtMass(d.m2)}
                      </div>

                      {/* dBIC_j */}
                      <div className="text-[var(--ink-secondary)] md:text-right">
                        <span className="block text-[11px] text-[var(--ink-muted)] md:hidden">
                          ΔBIC_j
                        </span>
                        {fmtNum(d.dbic_vs_jerk, 1)}
                      </div>

                      {/* Verification */}
                      <div>
                        {ver ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <Badge
                                tone={verificationTone(ver.overall_status)}
                              >
                                {formatStatusLabel(ver.overall_status)}
                              </Badge>
                              <span className="text-[11px] text-[var(--ink-muted)]">
                                {ver.n_pass}/{testedCount}
                              </span>
                            </div>
                            {unavailableCount > 0 ? (
                              <div className="text-[11px] text-[var(--ink-muted)]">
                                {unavailableCount} unavail.
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <Badge tone="neutral">Pending</Badge>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="no-print col-span-2 flex items-center justify-between pt-1 md:col-span-1 md:justify-end md:pt-0">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() =>
                            setExpandedId(isOpen ? null : d.source_id)
                          }
                          className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] md:hidden"
                        >
                          {isOpen ? (
                            <ChevronDown
                              aria-hidden="true"
                              className="h-3.5 w-3.5"
                            />
                          ) : (
                            <ChevronRight
                              aria-hidden="true"
                              className="h-3.5 w-3.5"
                            />
                          )}
                          <span>{isOpen ? "Hide plot" : "Orbit plot"}</span>
                        </button>
                        <Link
                          href={`/star/${d.source_id}`}
                          className="inline-flex items-center gap-0.5 font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                        >
                          <span>Open</span>
                          <ArrowUpRight
                            aria-hidden="true"
                            className="h-3.5 w-3.5"
                          />
                        </Link>
                      </div>
                    </div>

                    {isOpen ? (() => {
                      const hasRv =
                        d.mode === "joint" ||
                        (typeof d.n_rv === "number" && d.n_rv > 0);
                      return (
                      <div className="border-t border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-4 sm:px-6">
                        <div className="space-y-4">
                          <div className="overflow-x-auto border-y border-[var(--border-default)] bg-[var(--bg-canvas)] py-2">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={`/api/plots/${d.source_id}`}
                              alt={`Diagnostic orbit plot for ${d.designation ?? d.source_id}`}
                              width={hasRv ? 1150 : 772}
                              height={382}
                              style={{
                                aspectRatio: hasRv
                                  ? "1150 / 382"
                                  : "772 / 382",
                              }}
                              className="block h-auto w-full min-w-[560px]"
                            />
                          </div>

                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <dl className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
                              <div>
                                <dt className="text-[var(--ink-muted)]">
                                  Period
                                </dt>
                                <dd className="font-medium text-[var(--ink-primary)]">
                                  {fmtValErr(
                                    d.period,
                                    d.period_error,
                                    3,
                                    "d"
                                  )}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-[var(--ink-muted)]">
                                  Inclination
                                </dt>
                                <dd className="font-medium text-[var(--ink-primary)]">
                                  {fmtValErr(
                                    d.inclination,
                                    d.inclination_error,
                                    1,
                                    "°"
                                  )}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-[var(--ink-muted)]">
                                  <GlossaryTerm term="tuwe" /> (single → orbit)
                                </dt>
                                <dd className="font-medium text-[var(--ink-primary)]">
                                  {fmtNum(d.tuwe_single, 2)} →{" "}
                                  {fmtNum(d.tuwe_orbit, 2)}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-[var(--ink-muted)]">
                                  <GlossaryTerm term="loto" /> max shift
                                </dt>
                                <dd className="font-medium text-[var(--ink-primary)]">
                                  {fmtNum(d.loto_max_sigma, 2)}σ
                                </dd>
                              </div>
                              <div>
                                <dt className="text-[var(--ink-muted)]">
                                  SIMBAD
                                </dt>
                                <dd className="font-medium text-[var(--ink-primary)]">
                                  {simbad.detail ?? simbad.label}
                                </dd>
                              </div>
                            </dl>

                            <div className="flex shrink-0 items-center gap-2">
                              <ButtonLink
                                href={`/star/${d.source_id}`}
                                variant="primary"
                                size="sm"
                              >
                                <span>Open full dossier</span>
                                <ArrowUpRight className="h-3.5 w-3.5" />
                              </ButtonLink>
                            </div>
                          </div>
                        </div>
                      </div>
                      );
                    })() : null}
                  </li>
                );
              })}
            </ul>
          </div>

          {remainingCount > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-default)] pt-3 text-xs text-[var(--ink-muted)] tnum">
              <span>
                Showing {displayed.length} of {filtered.length} candidates
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setVisibleCount((prev) => prev + 20)}
                >
                  Show {Math.min(20, remainingCount)} more ({remainingCount}{" "}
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
        </>
      )}
    </section>
  );
}
