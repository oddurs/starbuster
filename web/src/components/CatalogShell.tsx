"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { RefreshCw } from "lucide-react";
import type { CatalogPayload } from "@/lib/types";
import { WORKBENCH_COPY } from "@/lib/copy";
import {
  syncUrlParams,
  type DiscoveryExplorerFilters,
  type PopulationFigureKey,
} from "@/lib/url-state";
import {
  Button,
  ButtonLink,
  Callout,
  MetricStrip,
  SectionHeader,
  Tabs,
  type MetricStripItem,
  type TabItem,
} from "@/components/ui";
import { PeriodEccentricityPlot } from "@/components/charts/PeriodEccentricityPlot";
import { ExportBar } from "./ExportBar";
import { DiscoveryExplorer } from "./DiscoveryExplorer";
import { NichePipelineSection } from "./NicheBreakdown";
import { MetricGlossary } from "./MetricGlossary";

function PopulationChartPlaceholder({
  title,
  label,
  aspectClass,
}: {
  title: string;
  label: string;
  aspectClass: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="overflow-hidden rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)]"
    >
      <div className="min-h-[76px] px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="text-sm font-semibold leading-5 text-[var(--ink-secondary,#52525b)]">
          {title}
        </div>
        <div className="mt-1.5 text-xs text-[var(--ink-muted,#71717a)]">
          Preparing interactive figure
        </div>
      </div>
      <div className="flex min-h-[60px] items-center border-y border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs leading-5 text-[var(--ink-muted,#71717a)] sm:h-[60px] sm:px-5 sm:py-0">
        {label}
      </div>
      <div className="px-2 pt-3 pb-2 sm:px-4">
        <div
          className={`w-full bg-[var(--bg-canvas,#ffffff)] ${aspectClass}`}
        />
      </div>
      <div className="min-h-[64px] border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 sm:px-5" />
    </div>
  );
}

const MassPeriodDiagram = dynamic(
  () =>
    import("@/components/charts/MassPeriodDiagram").then(
      (mod) => mod.MassPeriodDiagram
    ),
  {
    loading: () => (
      <PopulationChartPlaceholder
        title="Figure 2. Companion mass vs orbital period"
        label="Loading companion mass vs period diagram..."
        aspectClass="aspect-[620/398]"
      />
    ),
  }
);

const SkyMapPlot = dynamic(
  () =>
    import("@/components/charts/SkyMapPlot").then((mod) => mod.SkyMapPlot),
  {
    loading: () => (
      <PopulationChartPlaceholder
        title="Figure 3. All-sky distribution (ICRS J2000)"
        label="Loading all-sky distribution plot..."
        aspectClass="aspect-[640/362]"
      />
    ),
  }
);

const POPULATION_TABS: TabItem<PopulationFigureKey>[] = [
  {
    value: "period-ecc",
    label: "Period vs eccentricity",
    controlsId: "pop-panel-period-ecc",
  },
  {
    value: "mass-period",
    label: "Companion mass vs period",
    controlsId: "pop-panel-mass-period",
  },
  {
    value: "sky-map",
    label: "All-sky distribution",
    controlsId: "pop-panel-sky-map",
  },
];

interface CatalogShellProps {
  initialCatalog: CatalogPayload;
  initialFigure?: PopulationFigureKey;
  initialFilters?: DiscoveryExplorerFilters;
  bibtexText?: string | null;
  latexText?: string | null;
  hasBibtex?: boolean;
  hasLatex?: boolean;
}

export function CatalogShell({
  initialCatalog,
  initialFigure = "period-ecc",
  initialFilters,
  bibtexText = null,
  latexText = null,
  hasBibtex = false,
  hasLatex = false,
}: CatalogShellProps) {
  const [catalog, setCatalog] = useState<CatalogPayload>(initialCatalog);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [activeFigure, setActiveFigure] =
    useState<PopulationFigureKey>(initialFigure);
  const prevInitialFigureRef = useRef<PopulationFigureKey>(initialFigure);
  const lastSyncedFigureRef = useRef<PopulationFigureKey>(initialFigure);
  const prefetchedChartsRef = useRef(false);

  const warmChartChunks = () => {
    if (prefetchedChartsRef.current) return;
    prefetchedChartsRef.current = true;
    void import("@/components/charts/MassPeriodDiagram");
    void import("@/components/charts/SkyMapPlot");
  };

  useEffect(() => {
    if (prevInitialFigureRef.current !== initialFigure) {
      prevInitialFigureRef.current = initialFigure;
      lastSyncedFigureRef.current = initialFigure;
      setActiveFigure(initialFigure);
    }
  }, [initialFigure]);

  useEffect(() => {
    if (activeFigure === lastSyncedFigureRef.current) return;
    lastSyncedFigureRef.current = activeFigure;
    syncUrlParams({ fig: activeFigure }, { fig: "period-ecc" });
  }, [activeFigure]);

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
        err instanceof Error ? err.message : "Failed to refresh catalog data."
      );
    } finally {
      setRefreshing(false);
    }
  };

  const verificationCounts = useMemo(() => {
    let pass = 0;
    let warn = 0;
    let fail = 0;
    let pending = 0;
    for (const d of catalog.discoveries) {
      const st = d.verification?.overall_status;
      if (st === "PASS") pass += 1;
      else if (st === "WARN") warn += 1;
      else if (st === "FAIL" || st === "ERROR") fail += 1;
      else pending += 1;
    }
    return { pass, warn, fail, pending };
  }, [catalog.discoveries]);

  const metrics: MetricStripItem[] = [
    {
      label: "Vetted orbits",
      value: catalog.summary.passed,
      detail: `${catalog.summary.tiers.GOLD} gold · ${catalog.summary.tiers.VERIFIED} verified · ${catalog.summary.tiers.PROVISIONAL} provisional`,
    },
    {
      label: "Screened targets",
      value: `${catalog.summary.screened} / ${catalog.summary.totalTargets}`,
      detail: `${catalog.summary.totalNiches} niches · ${catalog.summary.queuedTotal} queued`,
    },
    {
      label: "Ten-pillar verification",
      value: `${verificationCounts.pass} pass`,
      tone: verificationCounts.fail > 0 ? "default" : "pass",
      detail: `${verificationCounts.warn} warn · ${verificationCounts.fail} fail${verificationCounts.pending > 0 ? ` · ${verificationCounts.pending} pending` : ""}`,
    },
    {
      label: "Without SIMBAD binary flag",
      value: catalog.summary.unpublishedInSimbad,
      detail: "Cross-matched against SIMBAD and DR4 NSS",
    },
  ];

  return (
    <div className="space-y-8">
      <SectionHeader
        as="h1"
        title={WORKBENCH_COPY.catalog.title}
        description={WORKBENCH_COPY.catalog.lead}
        meta={
          catalog.latestFittedAt ? (
            <span>Latest fit {catalog.latestFittedAt.slice(0, 10)}</span>
          ) : undefined
        }
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={handleRefresh}
              disabled={refreshing}
            >
              <RefreshCw
                aria-hidden="true"
                className={`h-3.5 w-3.5 text-zinc-500 ${refreshing ? "motion-safe:animate-spin" : ""}`}
              />
              <span className="inline-grid text-left">
                <span
                  aria-hidden={refreshing}
                  className={`col-start-1 row-start-1 ${refreshing ? "invisible" : ""}`}
                >
                  Refresh catalog
                </span>
                <span
                  aria-hidden={!refreshing}
                  className={`col-start-1 row-start-1 ${refreshing ? "" : "invisible"}`}
                >
                  Refreshing
                </span>
              </span>
            </Button>
            <ButtonLink href="/submission" size="sm" variant="secondary">
              Submission bundle
            </ButtonLink>
          </>
        }
      />

      {refreshError ? (
        <Callout tone="fail" title="Catalog refresh failed">
          Could not reload <code className="font-code">/api/discoveries</code>:{" "}
          {refreshError}. Showing the previously loaded snapshot.
        </Callout>
      ) : null}

      <MetricStrip items={metrics} bordered="bottom" columns={4} />

      {WORKBENCH_COPY.catalog.caveat ? (
        <Callout tone="neutral" title="Screening tier vs ten-pillar verification">
          {WORKBENCH_COPY.catalog.caveat}
        </Callout>
      ) : null}

      {/* Interactive Population Figures */}
      <section aria-label="Population figures" className="space-y-4">
        <SectionHeader
          as="h2"
          title="Population figures"
          description="Live Gaia DR4 orbit population plotted from the current catalog. Select any candidate marker to inspect coordinates or open its dossier."
          actions={
            <div
              onPointerEnter={warmChartChunks}
              onFocusCapture={warmChartChunks}
            >
              <Tabs
                items={POPULATION_TABS}
                value={activeFigure}
                onChange={setActiveFigure}
                variant="segmented"
                ariaLabel="Population figure selector"
              />
            </div>
          }
        />

        {activeFigure === "period-ecc" ? (
          <div id="pop-panel-period-ecc" role="tabpanel">
            <PeriodEccentricityPlot
              discoveries={catalog.discoveries}
              rejected={catalog.rejected}
              figureNumber={1}
            />
          </div>
        ) : null}

        {activeFigure === "mass-period" ? (
          <div id="pop-panel-mass-period" role="tabpanel">
            <MassPeriodDiagram
              discoveries={catalog.discoveries}
              figureNumber={2}
            />
          </div>
        ) : null}

        {activeFigure === "sky-map" ? (
          <div id="pop-panel-sky-map" role="tabpanel">
            <SkyMapPlot
              discoveries={catalog.discoveries}
              rejected={catalog.rejected}
              figureNumber={3}
            />
          </div>
        ) : null}
      </section>

      <DiscoveryExplorer
        discoveries={catalog.discoveries}
        initialFilters={initialFilters}
      />

      <ExportBar
        bibtexText={bibtexText}
        latexText={latexText}
        hasBibtex={hasBibtex}
        hasLatex={hasLatex}
      />

      <MetricGlossary collapsible defaultOpen={false} id="metric-glossary" />

      <div id="niches">
        <NichePipelineSection
          niches={catalog.niches}
          rejected={catalog.rejected}
        />
      </div>
    </div>
  );
}
