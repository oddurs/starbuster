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
import {
  StatusPill,
  formatStatusLabel,
  formatTierLabel,
  verificationTone,
} from "./StatusPill";

type TierFilter = "ALL" | DiscoveryTier;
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
  const [nicheFilter, setNicheFilter] = useState<string>("ALL");
  const [classFilter, setClassFilter] = useState<string>("ALL");
  const [query, setQuery] = useState<string>("");
  const [sortKey, setSortKey] = useState<SortKey>("default");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [expandedId, setExpandedId] = useState<string | null>(
    discoveries[0]?.source_id ?? null
  );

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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = discoveries.filter((d) => {
      if (tierFilter !== "ALL" && d.tier !== tierFilter) return false;
      if (nicheFilter !== "ALL" && d.niche !== nicheFilter) return false;
      if (classFilter !== "ALL" && d.classification !== classFilter) return false;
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
  }, [discoveries, tierFilter, nicheFilter, classFilter, query, sortKey, sortDir]);

  const hasFilters =
    tierFilter !== "ALL" ||
    nicheFilter !== "ALL" ||
    classFilter !== "ALL" ||
    query.trim().length > 0;

  return (
    <section aria-label="Candidate orbits" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-zinc-950">
            Screened orbit candidates
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Select a row to preview the orbit plot, or open the full source
            dossier.
          </p>
        </div>

        {/* Tier Segmented Tabs */}
        <div className="flex flex-wrap items-center gap-1">
          {(["ALL", "GOLD", "VERIFIED", "PROVISIONAL"] as TierFilter[]).map(
            (tier) => {
              const active = tierFilter === tier;
              const label = tier === "ALL" ? "All" : formatTierLabel(tier);
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setTierFilter(tier)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors tnum ${
                    active
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  }`}
                >
                  {label}{" "}
                  <span className={active ? "text-zinc-300" : "text-zinc-400"}>
                    {tierCounts[tier]}
                  </span>
                </button>
              );
            }
          )}
        </div>
      </div>

      {/* Compact Filter & Sort Toolbar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search source, designation, SIMBAD"
              aria-label="Filter candidates"
              className="w-full rounded-md border border-zinc-200 bg-white py-1.5 pr-3 pl-8 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by search niche"
            value={nicheFilter}
            onChange={(e) => setNicheFilter(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 focus:border-blue-600 focus:outline-none"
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
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="ALL">All classes</option>
            {activeClasses.map((cls) => (
              <option key={cls} value={cls}>
                {formatClassification(cls)}
              </option>
            ))}
          </select>

          {hasFilters ? (
            <button
              type="button"
              onClick={() => {
                setTierFilter("ALL");
                setNicheFilter("ALL");
                setClassFilter("ALL");
                setQuery("");
              }}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Reset
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <span className="tnum">
            {filtered.length} of {discoveries.length}
          </span>
          <select
            aria-label="Sort candidates"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="default">Sort: Tier and ΔBIC_j</option>
            <option value="dbic_j">Sort: ΔBIC_j</option>
            <option value="period">Sort: Period</option>
            <option value="eccentricity">Sort: Eccentricity</option>
            <option value="m2">Sort: Companion mass</option>
            <option value="loto">Sort: LOTO max σ</option>
          </select>
          {sortKey !== "default" ? (
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
              aria-label="Toggle sort direction"
              className="rounded-md border border-zinc-200 bg-white p-1.5 text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
            >
              {sortDir === "asc" ? (
                <ArrowUpNarrowWide className="h-3.5 w-3.5" />
              ) : (
                <ArrowDownWideNarrow className="h-3.5 w-3.5" />
              )}
            </button>
          ) : null}
        </div>
      </div>

      {/* Main Catalog Table */}
      {filtered.length === 0 ? (
        <div className="rounded-md border border-zinc-200 bg-zinc-50 p-6 text-sm text-zinc-600">
          No candidate orbits match the current filters.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-zinc-200">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs tnum">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <th className="w-8 py-2.5 pl-3 pr-1" aria-label="Expand" />
                <th className="px-2.5 py-2.5 font-medium">Candidate</th>
                <th className="px-2.5 py-2.5 font-medium">Mode and class</th>
                <th className="px-2.5 py-2.5 text-right font-medium">
                  Period (d)
                </th>
                <th className="px-2.5 py-2.5 text-right font-medium">e</th>
                <th className="px-2.5 py-2.5 text-right font-medium">
                  a0 (mas)
                </th>
                <th className="px-2.5 py-2.5 text-right font-medium">
                  M2 (Msun)
                </th>
                <th className="px-2.5 py-2.5 text-right font-medium">ΔBIC_j</th>
                <th className="px-2.5 py-2.5 font-medium">Verification</th>
                <th className="py-2.5 pl-2 pr-3 text-right font-medium">
                  Dossier
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 bg-white">
              {filtered.map((d) => {
                const isOpen = expandedId === d.source_id;
                const ver = d.verification;
                const simbad = formatSimbadBadge(d);
                const nss = formatNssBadge(d);
                const testedCount = ver
                  ? ver.n_tested ?? ver.n_pass + ver.n_warn + ver.n_fail
                  : 0;

                return (
                  <Fragment key={d.source_id}>
                    <tr
                      onClick={() =>
                        setExpandedId(isOpen ? null : d.source_id)
                      }
                      className={`cursor-pointer transition-colors ${
                        isOpen ? "bg-zinc-50" : "hover:bg-zinc-50/70"
                      }`}
                    >
                      <td className="py-3 pl-3 pr-1 text-zinc-400">
                        {isOpen ? (
                          <ChevronDown className="h-3.5 w-3.5 text-zinc-700" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </td>
                      <td className="px-2.5 py-3">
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
                      </td>
                      <td className="px-2.5 py-3">
                        <div className="text-zinc-900">
                          {formatClassification(d.classification)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-500">
                          {formatMode(d.mode)} · {nss.label}
                        </div>
                      </td>
                      <td className="px-2.5 py-3 text-right font-medium text-zinc-900">
                        {fmtNum(d.period, 2)}
                      </td>
                      <td className="px-2.5 py-3 text-right text-zinc-700">
                        {fmtNum(d.eccentricity, 3)}
                      </td>
                      <td className="px-2.5 py-3 text-right text-zinc-700">
                        {fmtNum(d.semi_major_axis, 3)}
                      </td>
                      <td className="px-2.5 py-3 text-right text-zinc-700">
                        {fmtMass(d.m2)}
                      </td>
                      <td className="px-2.5 py-3 text-right text-zinc-700">
                        {fmtNum(d.dbic_vs_jerk, 1)}
                      </td>
                      <td className="px-2.5 py-3">
                        {ver ? (
                          <div className="flex items-center gap-1.5">
                            <StatusPill
                              tone={verificationTone(ver.overall_status)}
                            >
                              {formatStatusLabel(ver.overall_status)}
                            </StatusPill>
                            <span className="text-[11px] text-zinc-500">
                              {ver.n_pass}/{testedCount}
                            </span>
                          </div>
                        ) : (
                          <StatusPill tone="neutral">Pending</StatusPill>
                        )}
                      </td>
                      <td
                        className="py-3 pl-2 pr-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Link
                          href={`/star/${d.source_id}`}
                          className="inline-flex items-center gap-0.5 font-medium text-blue-700 hover:text-blue-900 hover:underline"
                        >
                          <span>Open</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </Link>
                      </td>
                    </tr>

                    {isOpen ? (
                      <tr className="bg-zinc-50/60">
                        <td colSpan={10} className="px-4 py-4 sm:px-6">
                          <div className="space-y-4">
                            <div className="overflow-x-auto rounded border border-zinc-200 bg-white p-2">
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
                                  <dt className="text-zinc-500">TUWE</dt>
                                  <dd className="font-medium text-zinc-900">
                                    {fmtNum(d.tuwe_single, 2)} →{" "}
                                    {fmtNum(d.tuwe_orbit, 2)}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-zinc-500">LOTO max σ</dt>
                                  <dd className="font-medium text-zinc-900">
                                    {fmtNum(d.loto_max_sigma, 2)}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-zinc-500">SIMBAD</dt>
                                  <dd className="font-medium text-zinc-900">
                                    {simbad.detail ?? simbad.label}
                                  </dd>
                                </div>
                              </dl>

                              <div className="flex shrink-0 items-center gap-3 text-xs">
                                <Link
                                  href={`/star/${d.source_id}`}
                                  className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-3 py-1.5 font-medium text-white hover:bg-blue-800"
                                >
                                  <span>Full dossier</span>
                                  <ArrowUpRight className="h-3.5 w-3.5" />
                                </Link>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
