"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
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
  Badge,
  Button,
  ButtonLink,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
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

type TierFilter = "ALL" | DiscoveryTier;
type VerificationFilter = "ALL" | "PASS" | "WARN" | "FAIL" | "PENDING";
type SortKey = "default" | "period" | "eccentricity" | "m2" | "dbic_j" | "loto";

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
}

export function DiscoveryExplorer({ discoveries }: DiscoveryExplorerProps) {
  const [tierFilter, setTierFilter] = useState<TierFilter>("ALL");
  const [modeFilter, setModeFilter] = useState<string>("ALL");
  const [nicheFilter, setNicheFilter] = useState<string>("ALL");
  const [classFilter, setClassFilter] = useState<string>("ALL");
  const [verFilter, setVerFilter] = useState<VerificationFilter>("ALL");
  const [query, setQuery] = useState<string>("");
  const [sortKey, setSortKey] = useState<SortKey>("default");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [expandedId, setExpandedId] = useState<string | null>(() => {
    const firstSorted = [...discoveries].sort(compareDefaultOrder)[0];
    return firstSorted?.source_id ?? null;
  });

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
    const q = query.trim().toLowerCase();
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
    query,
    sortKey,
    sortDir,
  ]);

  const hasFilters =
    tierFilter !== "ALL" ||
    modeFilter !== "ALL" ||
    nicheFilter !== "ALL" ||
    classFilter !== "ALL" ||
    verFilter !== "ALL" ||
    query.trim().length > 0;

  const resetFilters = () => {
    setTierFilter("ALL");
    setModeFilter("ALL");
    setNicheFilter("ALL");
    setClassFilter("ALL");
    setVerFilter("ALL");
    setQuery("");
  };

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
          <div className="flex items-center gap-1.5">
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
          </div>
        </div>
      </div>

      {/* Main Catalog Views */}
      {discoveries.length === 0 ? (
        <EmptyState
          tone="unavailable"
          title="No vetted candidates in catalog"
          description="Run the discovery pipeline to populate results/discoveries.json."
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
          {/* Responsive Mobile Candidate List (< md, zero horizontal overflow at 390px) */}
          <ul
            aria-label="Vetted orbit candidates"
            className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)] bg-[var(--bg-canvas)] md:hidden"
          >
            {filtered.map((d) => {
              const isOpen = expandedId === d.source_id;
              const ver = d.verification;
              const simbad = formatSimbadBadge(d);
              const nss = formatNssBadge(d);
              const testedCount = ver
                ? ver.n_tested ?? ver.n_pass + ver.n_warn + ver.n_fail
                : 0;
              const unavailableCount = ver?.n_unavailable ?? 0;

              return (
                <li
                  key={d.source_id}
                  className={
                    isOpen ? "bg-[var(--accent-subtle)]/40 py-3.5" : "py-3.5"
                  }
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          {d.designation ? (
                            <span className="whitespace-nowrap text-sm font-semibold text-[var(--ink-primary)]">
                              {d.designation}
                            </span>
                          ) : null}
                          <code className="font-code text-xs text-[var(--ink-muted)]">
                            {d.source_id}
                          </code>
                        </div>
                        <p className="mt-0.5 text-xs leading-5 text-[var(--ink-secondary)]">
                          {formatClassification(d.classification)} ·{" "}
                          {formatMode(d.mode)} · {formatTierLabel(d.tier)}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        {ver ? (
                          <>
                            <Badge tone={verificationTone(ver.overall_status)}>
                              {formatStatusLabel(ver.overall_status)}
                            </Badge>
                            <span className="text-[11px] text-[var(--ink-muted)] tnum">
                              {ver.n_pass}/{testedCount}
                              {unavailableCount > 0
                                ? ` · ${unavailableCount} unavail.`
                                : ""}
                            </span>
                          </>
                        ) : (
                          <Badge tone="neutral">Pending</Badge>
                        )}
                      </div>
                    </div>

                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs tnum">
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-[var(--ink-muted)]">Period</dt>
                        <dd className="font-medium text-[var(--ink-primary)]">
                          {fmtNum(d.period, 2)} d
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-[var(--ink-muted)]">M₂</dt>
                        <dd className="font-medium text-[var(--ink-primary)]">
                          {fmtMass(d.m2)} M☉
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-[var(--ink-muted)]">
                          Eccentricity
                        </dt>
                        <dd className="text-[var(--ink-secondary)]">
                          {fmtNum(d.eccentricity, 3)}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-[var(--ink-muted)]">
                          <GlossaryTerm term="dbic_j" />
                        </dt>
                        <dd className="text-[var(--ink-secondary)]">
                          {fmtNum(d.dbic_vs_jerk, 1)}
                        </dd>
                      </div>
                    </dl>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setExpandedId(isOpen ? null : d.source_id)
                        }
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-1 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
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
                        <span>Open dossier</span>
                        <ArrowUpRight
                          aria-hidden="true"
                          className="h-3.5 w-3.5"
                        />
                      </Link>
                    </div>

                    {isOpen ? (
                      <div className="space-y-3 border-t border-[var(--border-default)] pt-3">
                        <div className="overflow-x-auto border-y border-[var(--border-default)] bg-[var(--bg-canvas)] py-1.5">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`/api/plots/${d.source_id}`}
                            alt={`Diagnostic orbit plot for ${d.designation ?? d.source_id}`}
                            className="h-auto w-full min-w-[520px]"
                          />
                        </div>

                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs tnum">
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
                            <dt className="text-[var(--ink-muted)]">SIMBAD</dt>
                            <dd className="font-medium text-[var(--ink-primary)]">
                              {simbad.detail ?? simbad.label}
                            </dd>
                          </div>
                        </dl>

                        <p className="text-[11px] text-[var(--ink-muted)]">
                          {nss.label} ·{" "}
                          <code className="font-code">{d.niche}</code>
                        </p>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Desktop Dense Catalog Table (>= md) */}
          <div className="hidden md:block">
            <DataTable
              caption="Vetted Gaia DR4 candidate orbits with fitted elements and ten-pillar verification verdicts"
              minWidthClassName="min-w-[820px]"
              className="text-xs tnum"
            >
              <DataTableHead>
                <tr>
                  <DataTableHeaderCell
                    className="w-8 pl-3 pr-1"
                    aria-label="Expand"
                  />
                  <DataTableHeaderCell>Candidate</DataTableHeaderCell>
                  <DataTableHeaderCell>Mode and class</DataTableHeaderCell>
                  <DataTableHeaderCell numeric>Period (d)</DataTableHeaderCell>
                  <DataTableHeaderCell numeric>
                    Eccentricity
                  </DataTableHeaderCell>
                  <DataTableHeaderCell numeric>
                    <GlossaryTerm term="a0">a₀</GlossaryTerm> (mas)
                  </DataTableHeaderCell>
                  <DataTableHeaderCell numeric>M₂ (M☉)</DataTableHeaderCell>
                  <DataTableHeaderCell numeric>
                    <GlossaryTerm term="dbic_j" />
                  </DataTableHeaderCell>
                  <DataTableHeaderCell>Verification</DataTableHeaderCell>
                  <DataTableHeaderCell align="right">
                    Dossier
                  </DataTableHeaderCell>
                </tr>
              </DataTableHead>
              <DataTableBody>
                {filtered.map((d) => {
                  const isOpen = expandedId === d.source_id;
                  const ver = d.verification;
                  const simbad = formatSimbadBadge(d);
                  const nss = formatNssBadge(d);
                  const testedCount = ver
                    ? ver.n_tested ?? ver.n_pass + ver.n_warn + ver.n_fail
                    : 0;
                  const unavailableCount = ver?.n_unavailable ?? 0;

                  return (
                    <Fragment key={d.source_id}>
                      <DataTableRow
                        interactive
                        highlighted={isOpen}
                        onClick={() =>
                          setExpandedId(isOpen ? null : d.source_id)
                        }
                        className="cursor-pointer"
                      >
                        <DataTableCell className="pl-3 pr-1 text-[var(--ink-muted)]">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? "Collapse" : "Expand"} orbit preview for ${d.designation ?? d.source_id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedId(isOpen ? null : d.source_id);
                            }}
                            className="inline-flex cursor-pointer items-center justify-center rounded p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                          >
                            {isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 text-[var(--ink-primary)]" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </DataTableCell>
                        <DataTableCell>
                          <div className="flex items-baseline gap-2">
                            {d.designation ? (
                              <span className="whitespace-nowrap font-semibold text-[var(--ink-primary)]">
                                {d.designation}
                              </span>
                            ) : null}
                            <code className="font-code text-[11px] text-[var(--ink-secondary)]">
                              {d.source_id}
                            </code>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                            {d.custom_name
                              ? `${d.custom_name} · `
                              : d.simbad_id
                                ? `${d.simbad_id.replace(/\s+/g, " ").trim()} · `
                                : ""}
                            {formatTierLabel(d.tier)} ·{" "}
                            <span className="font-code">{d.niche}</span>
                          </div>
                        </DataTableCell>
                        <DataTableCell>
                          <div className="text-[var(--ink-primary)]">
                            {formatClassification(d.classification)}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                            {formatMode(d.mode)} · {nss.label}
                          </div>
                        </DataTableCell>
                        <DataTableNumericCell className="font-medium text-[var(--ink-primary)]">
                          {fmtNum(d.period, 2)}
                        </DataTableNumericCell>
                        <DataTableNumericCell muted>
                          {fmtNum(d.eccentricity, 3)}
                        </DataTableNumericCell>
                        <DataTableNumericCell muted>
                          {fmtNum(d.semi_major_axis, 3)}
                        </DataTableNumericCell>
                        <DataTableNumericCell muted>
                          {fmtMass(d.m2)}
                        </DataTableNumericCell>
                        <DataTableNumericCell muted>
                          {fmtNum(d.dbic_vs_jerk, 1)}
                        </DataTableNumericCell>
                        <DataTableCell>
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
                                  {unavailableCount} unavailable
                                </div>
                              ) : null}
                            </div>
                          ) : (
                            <Badge tone="neutral">Pending</Badge>
                          )}
                        </DataTableCell>
                        <DataTableCell
                          align="right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Link
                            href={`/star/${d.source_id}`}
                            className="inline-flex items-center gap-0.5 font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                          >
                            <span>Open</span>
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Link>
                        </DataTableCell>
                      </DataTableRow>

                      {isOpen ? (
                        <tr className="bg-[var(--bg-subtle)]">
                          <td colSpan={10} className="px-4 py-4 sm:px-6">
                            <div className="space-y-4">
                              <div className="overflow-x-auto border-y border-[var(--border-default)] bg-[var(--bg-canvas)] py-2">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={`/api/plots/${d.source_id}`}
                                  alt={`Diagnostic orbit plot for ${d.designation ?? d.source_id}`}
                                  className="h-auto w-full min-w-[640px]"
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
                                      <GlossaryTerm term="tuwe" /> (single →
                                      orbit)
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
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </DataTableBody>
            </DataTable>
          </div>
        </>
      )}
    </section>
  );
}
