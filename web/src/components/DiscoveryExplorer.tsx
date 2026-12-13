"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Search,
} from "lucide-react";
import type { Discovery, DiscoveryTier } from "@/lib/types";
import {
  fmtMass,
  fmtNum,
  fmtValErr,
  formatClassification,
  formatMode,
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
  SectionHeader,
  Tabs,
  formatStatusLabel,
  formatTierLabel,
  verificationTone,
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
  const [expandedId, setExpandedId] = useState<string | null>(
    discoveries[0]?.source_id ?? null
  );

  const activeModes = useMemo(() => {
    const set = new Set<string>();
    for (const d of discoveries) set.add(d.mode);
    return Array.from(set).sort();
  }, [discoveries]);

  const activeNiches = useMemo(() => {
    const set = new Set<string>();
    for (const d of discoveries) set.add(d.niche);
    return Array.from(set).sort();
  }, [discoveries]);

  const activeClasses = useMemo(() => {
    const set = new Set<string>();
    for (const d of discoveries) set.add(d.classification);
    return Array.from(set).sort();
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
        const rankDiff = TIER_RANK[a.tier] - TIER_RANK[b.tier];
        if (rankDiff !== 0) return rankDiff;
        return b.dbic_vs_jerk - a.dbic_vs_jerk;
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
        description="Select a row to expand its diagnostic orbit plot, transit fit summary, and SIMBAD cross-match, or open the full candidate dossier."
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
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search source ID, designation, SIMBAD"
              aria-label="Filter candidates"
              className="w-full rounded-md border border-zinc-200 bg-white py-1.5 pr-3 pl-8 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-700 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by fit mode"
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 focus:border-blue-700 focus:outline-none"
          >
            <option value="ALL">All fit modes</option>
            {activeModes.map((mode) => (
              <option key={mode} value={mode}>
                {formatMode(mode)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by search niche"
            value={nicheFilter}
            onChange={(e) => setNicheFilter(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 focus:border-blue-700 focus:outline-none"
          >
            <option value="ALL">All niches</option>
            {activeNiches.map((niche) => (
              <option key={niche} value={niche}>
                {niche}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by classification"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 focus:border-blue-700 focus:outline-none"
          >
            <option value="ALL">All classes</option>
            {activeClasses.map((cls) => (
              <option key={cls} value={cls}>
                {formatClassification(cls)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by verification verdict"
            value={verFilter}
            onChange={(e) => setVerFilter(e.target.value as VerificationFilter)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 focus:border-blue-700 focus:outline-none"
          >
            <option value="ALL">All verification</option>
            <option value="PASS">Verification: Pass</option>
            <option value="WARN">Verification: Warn</option>
            <option value="FAIL">Verification: Fail</option>
            <option value="PENDING">Verification: Pending</option>
          </select>

          {hasFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Reset filters
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <span className="tnum">
            {filtered.length} of {discoveries.length} candidates
          </span>
          <select
            aria-label="Sort candidates"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 focus:border-blue-700 focus:outline-none"
          >
            <option value="default">Sort: Tier and ΔBIC_j</option>
            <option value="dbic_j">Sort: ΔBIC_j</option>
            <option value="period">Sort: Period (d)</option>
            <option value="eccentricity">Sort: Eccentricity</option>
            <option value="m2">Sort: Companion mass (M☉)</option>
            <option value="loto">Sort: LOTO max shift (σ)</option>
          </select>
          {sortKey !== "default" ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
              aria-label={
                sortDir === "asc"
                  ? "Sort descending"
                  : "Sort ascending"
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

      {/* Main Catalog Table */}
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
        <DataTable
          caption="Vetted Gaia DR4 candidate orbits with fitted elements and ten-pillar verification verdicts"
          minWidthClassName="min-w-[820px]"
          className="text-xs tnum"
        >
          <DataTableHead>
            <tr>
              <DataTableHeaderCell className="w-8 pl-3 pr-1" aria-label="Expand" />
              <DataTableHeaderCell>Candidate</DataTableHeaderCell>
              <DataTableHeaderCell>Mode and class</DataTableHeaderCell>
              <DataTableHeaderCell numeric>Period (d)</DataTableHeaderCell>
              <DataTableHeaderCell numeric>Eccentricity</DataTableHeaderCell>
              <DataTableHeaderCell numeric>a₀ (mas)</DataTableHeaderCell>
              <DataTableHeaderCell numeric>M₂ (M☉)</DataTableHeaderCell>
              <DataTableHeaderCell numeric>ΔBIC_j</DataTableHeaderCell>
              <DataTableHeaderCell>Verification</DataTableHeaderCell>
              <DataTableHeaderCell align="right">Dossier</DataTableHeaderCell>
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
                    onClick={() => setExpandedId(isOpen ? null : d.source_id)}
                    className="cursor-pointer"
                  >
                    <DataTableCell className="pl-3 pr-1 text-zinc-400">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? "Collapse" : "Expand"} orbit preview for ${d.designation ?? d.source_id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedId(isOpen ? null : d.source_id);
                        }}
                        className="inline-flex items-center justify-center rounded p-0.5 text-zinc-500 hover:text-zinc-900"
                      >
                        {isOpen ? (
                          <ChevronDown className="h-3.5 w-3.5 text-zinc-700" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </DataTableCell>
                    <DataTableCell>
                      <div className="flex items-baseline gap-2">
                        {d.designation ? (
                          <span className="font-semibold text-zinc-950">
                            {d.designation}
                          </span>
                        ) : null}
                        <code className="font-code text-[11px] text-zinc-600">
                          {d.source_id}
                        </code>
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">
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
                      <div className="text-zinc-900">
                        {formatClassification(d.classification)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">
                        {formatMode(d.mode)} · {nss.label}
                      </div>
                    </DataTableCell>
                    <DataTableNumericCell className="font-medium text-zinc-950">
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
                            <Badge tone={verificationTone(ver.overall_status)}>
                              {formatStatusLabel(ver.overall_status)}
                            </Badge>
                            <span className="text-[11px] text-zinc-500">
                              {ver.n_pass}/{testedCount}
                            </span>
                          </div>
                          {unavailableCount > 0 ? (
                            <div className="text-[11px] text-zinc-500">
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
                        className="inline-flex items-center gap-0.5 font-medium text-blue-700 hover:text-blue-900 hover:underline"
                      >
                        <span>Open</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </DataTableCell>
                  </DataTableRow>

                  {isOpen ? (
                    <tr className="bg-zinc-50/70">
                      <td colSpan={10} className="px-4 py-4 sm:px-6">
                        <div className="space-y-4">
                          <div className="overflow-x-auto border-y border-zinc-200 bg-white py-2">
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
                                <dt className="text-zinc-500">Period</dt>
                                <dd className="font-medium text-zinc-900">
                                  {fmtValErr(d.period, d.period_error, 3, "d")}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-zinc-500">Inclination</dt>
                                <dd className="font-medium text-zinc-900">
                                  {fmtValErr(
                                    d.inclination,
                                    d.inclination_error,
                                    1,
                                    "°"
                                  )}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-zinc-500">
                                  TUWE (single → orbit)
                                </dt>
                                <dd className="font-medium text-zinc-900">
                                  {fmtNum(d.tuwe_single, 2)} →{" "}
                                  {fmtNum(d.tuwe_orbit, 2)}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-zinc-500">
                                  LOTO max shift
                                </dt>
                                <dd className="font-medium text-zinc-900">
                                  {fmtNum(d.loto_max_sigma, 2)}σ
                                </dd>
                              </div>
                              <div>
                                <dt className="text-zinc-500">SIMBAD</dt>
                                <dd className="font-medium text-zinc-900">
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
      )}
    </section>
  );
}
