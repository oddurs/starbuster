"use client";

import { useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import type { CatalogPayload } from "@/lib/types";
import { ExportBar } from "./ExportBar";
import { DiscoveryExplorer } from "./DiscoveryExplorer";
import { NichePipelineSection } from "./NicheBreakdown";

interface CatalogShellProps {
  initialCatalog: CatalogPayload;
}

export function CatalogShell({ initialCatalog }: CatalogShellProps) {
  const [catalog, setCatalog] = useState<CatalogPayload>(initialCatalog);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const handleRefresh = async () => {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const res = await fetch("/api/discoveries", { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const next = (await res.json()) as CatalogPayload;
      setCatalog(next);
    } catch (err) {
      setRefreshError(
        err instanceof Error ? err.message : "Failed to refresh data"
      );
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <header className="space-y-3 border-b border-zinc-200 pb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
              Orbital catalog
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-6 text-zinc-600">
              Gaia DR4 astrometric, joint radial-velocity, and
              hierarchical-triple candidates vetted with null-model ΔBIC,
              transit unit weight error, leave-one-transit-out stability, and
              ten-pillar evidence checks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {catalog.latestFittedAt ? (
              <span className="text-zinc-500 tnum">
                Latest fit {catalog.latestFittedAt.slice(0, 10)}
              </span>
            ) : null}
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-zinc-500 ${refreshing ? "animate-spin" : ""}`}
              />
              <span>{refreshing ? "Refreshing" : "Refresh"}</span>
            </button>
            {refreshError ? (
              <span className="text-red-700">Error: {refreshError}</span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-1 text-xs text-zinc-600 tnum">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              <strong className="font-semibold text-zinc-950">
                {catalog.summary.passed}
              </strong>{" "}
              passed ({catalog.summary.tiers.GOLD} gold,{" "}
              {catalog.summary.tiers.VERIFIED} verified,{" "}
              {catalog.summary.tiers.PROVISIONAL} provisional)
            </span>
            <span>
              <strong className="font-semibold text-zinc-950">
                {catalog.summary.screened}
              </strong>{" "}
              of {catalog.summary.totalTargets} screened across{" "}
              {catalog.summary.totalNiches} niches
            </span>
            <span>
              <strong className="font-semibold text-zinc-950">
                {catalog.summary.queuedTotal}
              </strong>{" "}
              queued
            </span>
            <span>
              <strong className="font-semibold text-zinc-950">
                {catalog.summary.unpublishedInSimbad}
              </strong>{" "}
              without SIMBAD binary flag
            </span>
          </div>
          <div className="flex items-center gap-4">
            <Link
              href="/papers"
              className="font-medium text-blue-700 hover:underline"
            >
              Papers and reports
            </Link>
            <Link
              href="/architecture"
              className="font-medium text-blue-700 hover:underline"
            >
              Engine architecture
            </Link>
          </div>
        </div>
      </header>

      <DiscoveryExplorer discoveries={catalog.discoveries} />

      <ExportBar />

      <div id="niches">
        <NichePipelineSection
          niches={catalog.niches}
          rejected={catalog.rejected}
        />
      </div>
    </div>
  );
}
