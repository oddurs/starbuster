"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { RefreshCw } from "lucide-react";
import type { CatalogPayload } from "@/lib/types";
import { WORKBENCH_COPY } from "@/lib/copy";
import {
  readEnumParam,
  readUrlParams,
  syncUrlParams,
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

function PopulationChartPlaceholder({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[320px] items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-8 text-xs text-[var(--ink-muted)]"
    >
      {label}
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
      <PopulationChartPlaceholder label="Loading companion mass vs period diagram..." />
    ),
  }
);

const SkyMapPlot = dynamic(
  () =>
    import("@/components/charts/SkyMapPlot").then((mod) => mod.SkyMapPlot),
  {
    loading: () => (
      <PopulationChartPlaceholder label="Loading all-sky distribution plot..." />
    ),
  }
);

type PopulationFigureKey = "period-ecc" | "mass-period" | "sky-map";

const POPULATION_FIGURE_KEYS: readonly PopulationFigureKey[] = [
  "period-ecc",
  "mass-period",
  "sky-map",
];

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
  bibtexText?: string | null;
  latexText?: string | null;
  hasBibtex?: boolean;
  hasLatex?: boolean;
}

export function CatalogShell({
  initialCatalog,
  bibtexText = null,
  latexText = null,
  hasBibtex = false,
  hasLatex = false,
}: CatalogShellProps) {
  const [catalog, setCatalog] = useState<CatalogPayload>(initialCatalog);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [activeFigure, setActiveFigure] =
    useState<PopulationFigureKey>("period-ecc");
  const [urlHydrated, setUrlHydrated] = useState(false);

  useEffect(() => {
    const params = readUrlParams();
    if (params) {
      setActiveFigure(
        readEnumParam(params, "fig", POPULATION_FIGURE_KEYS, "period-ecc")
      );
    }
    setUrlHydrated(true);
  }, []);

  useEffect(() => {
    if (!urlHydrated) return;
    syncUrlParams({ fig: activeFigure }, { fig: "period-ecc" });
  }, [urlHydrated, activeFigure]);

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
                className={`h-3.5 w-3.5 text-zinc-500 ${refreshing ? "animate-spin" : ""}`}
              />
              <span>{refreshing ? "Refreshing" : "Refresh catalog"}</span>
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
            <Tabs
              items={POPULATION_TABS}
              value={activeFigure}
              onChange={setActiveFigure}
              variant="segmented"
              ariaLabel="Population figure selector"
            />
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

      <DiscoveryExplorer discoveries={catalog.discoveries} />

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
