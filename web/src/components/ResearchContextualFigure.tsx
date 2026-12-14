"use client";

import dynamic from "next/dynamic";
import type { PillarAggregate } from "@/lib/architecture";
import type { CompanionFigure } from "@/lib/companion-papers";
import type { Discovery, RejectedCandidate } from "@/lib/types";
import type { BenchmarkPullEntry } from "@/components/charts/BenchmarkPullChart";
import type { CompletenessData } from "@/components/charts/CompletenessMatrixPlot";

function ChartLoadingPlaceholder({
  label,
  aspectClass,
  minHeightClass = "min-h-[540px]",
  readoutHeightClass = "min-h-[44px] sm:h-[44px]",
}: {
  label: string;
  aspectClass?: string;
  minHeightClass?: string;
  readoutHeightClass?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] ${aspectClass ? "" : minHeightClass}`}
    >
      <div className="min-h-[68px] px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="text-xs font-medium text-[var(--ink-muted)]">
          Preparing figure
        </div>
      </div>
      <div
        className={`flex items-center border-y border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-2 text-xs leading-5 text-[var(--ink-muted)] sm:px-5 sm:py-0 ${readoutHeightClass}`}
      >
        {label}
      </div>
      <div className="px-2 pt-3 pb-2 sm:px-4">
        <div
          className={
            aspectClass
              ? `w-full bg-[var(--bg-canvas)] ${aspectClass}`
              : "min-h-[360px] w-full bg-[var(--bg-canvas)]"
          }
        />
      </div>
      <div className="min-h-[56px] border-t border-[var(--border-default)] bg-[var(--bg-subtle)]/60 px-4 py-3 sm:px-5" />
    </div>
  );
}

const PeriodEccentricityPlot = dynamic(
  () =>
    import("@/components/charts/PeriodEccentricityPlot").then(
      (mod) => mod.PeriodEccentricityPlot
    ),
  {
    loading: () => (
      <ChartLoadingPlaceholder
        label="Loading period–eccentricity diagram..."
        aspectClass="aspect-[620/382]"
        readoutHeightClass="min-h-[60px] sm:h-[60px]"
      />
    ),
  }
);

const BenchmarkPullChart = dynamic(
  () =>
    import("@/components/charts/BenchmarkPullChart").then(
      (mod) => mod.BenchmarkPullChart
    ),
  {
    loading: () => (
      <ChartLoadingPlaceholder
        label="Loading benchmark pull diagram..."
        minHeightClass="min-h-[480px]"
        readoutHeightClass="min-h-[58px] sm:h-[58px]"
      />
    ),
  }
);

const CompletenessMatrixPlot = dynamic(
  () =>
    import("@/components/charts/CompletenessMatrixPlot").then(
      (mod) => mod.CompletenessMatrixPlot
    ),
  {
    loading: () => (
      <ChartLoadingPlaceholder
        label="Loading completeness matrix..."
        minHeightClass="min-h-[540px]"
      />
    ),
  }
);

const PillarAuditChart = dynamic(
  () =>
    import("@/components/charts/PillarAuditChart").then(
      (mod) => mod.PillarAuditChart
    ),
  {
    loading: () => (
      <ChartLoadingPlaceholder
        label="Loading verification audit chart..."
        minHeightClass="min-h-[540px]"
      />
    ),
  }
);

const SkyMapPlot = dynamic(
  () =>
    import("@/components/charts/SkyMapPlot").then((mod) => mod.SkyMapPlot),
  {
    loading: () => (
      <ChartLoadingPlaceholder
        label="Loading sky distribution map..."
        aspectClass="aspect-[640/362]"
        readoutHeightClass="min-h-[60px] sm:h-[60px]"
      />
    ),
  }
);

const CompanionFigureGallery = dynamic(
  () =>
    import("@/components/CompanionFigureGallery").then(
      (mod) => mod.CompanionFigureGallery
    ),
  {
    loading: () => (
      <ChartLoadingPlaceholder
        label="Loading companion vector figures..."
        minHeightClass="min-h-[540px]"
      />
    ),
  }
);

export type ResearchContextualFigureSpec =
  | {
      kind: "companion-figures";
      figures: CompanionFigure[];
      reportTitlesBySlug: Record<string, string>;
    }
  | {
      kind: "period-ecc";
      discoveries: Discovery[];
      rejected: RejectedCandidate[];
      title: string;
      note: string;
    }
  | {
      kind: "benchmark-pulls";
      benchmarks: BenchmarkPullEntry[];
      title: string;
      note: string;
    }
  | {
      kind: "completeness";
      completeness: CompletenessData;
      title: string;
      note: string;
    }
  | {
      kind: "pillar-audit";
      pillars: PillarAggregate[];
      totalAudited: number;
      title: string;
      note: string;
    }
  | {
      kind: "sky-map";
      discoveries: Discovery[];
      rejected: RejectedCandidate[];
      title: string;
    };

export function ResearchContextualFigure({
  spec,
}: {
  spec: ResearchContextualFigureSpec;
}) {
  switch (spec.kind) {
    case "companion-figures":
      return (
        <section
          aria-labelledby="contextual-companion-figures-heading"
          className="space-y-4"
        >
          <div className="space-y-1">
            <h2
              id="contextual-companion-figures-heading"
              className="text-base font-semibold text-[var(--ink-primary)]"
            >
              Checked companion report figures ({spec.figures.length})
            </h2>
            <p className="max-w-3xl text-xs leading-5 text-[var(--ink-secondary)]">
              SHA-256 verified vector figures from the three unsubmitted
              companion reports covering cohort screening, ten-pillar checks,
              and Gaia DR4/DR3 prior-work overlap. Select any figure to inspect
              full screen or download SVG, PNG, PDF, and JSON source arrays.
            </p>
          </div>
          <CompanionFigureGallery
            figures={spec.figures}
            reportTitlesBySlug={spec.reportTitlesBySlug}
            layout="single"
          />
        </section>
      );

    case "period-ecc":
      return (
        <section aria-label="Contextual catalog figure" className="space-y-2">
          <PeriodEccentricityPlot
            discoveries={spec.discoveries}
            rejected={spec.rejected}
            figureNumber={1}
            title={spec.title}
          />
          <p className="text-xs leading-5 text-[var(--ink-muted)]">
            {spec.note}
          </p>
        </section>
      );

    case "benchmark-pulls":
      return (
        <section aria-label="Contextual benchmark figure" className="space-y-2">
          <BenchmarkPullChart
            benchmarks={spec.benchmarks}
            figureNumber={1}
            title={spec.title}
          />
          <p className="text-xs leading-5 text-[var(--ink-muted)]">
            {spec.note}
          </p>
        </section>
      );

    case "completeness":
      return (
        <section
          aria-label="Contextual completeness figure"
          className="space-y-2"
        >
          <CompletenessMatrixPlot
            completeness={spec.completeness}
            figureNumber={1}
            title={spec.title}
          />
          <p className="text-xs leading-5 text-[var(--ink-muted)]">
            {spec.note}
          </p>
        </section>
      );

    case "pillar-audit":
      return (
        <section
          aria-label="Contextual verification matrix figure"
          className="space-y-2"
        >
          <PillarAuditChart
            pillars={spec.pillars}
            totalAudited={spec.totalAudited}
            figureNumber={1}
            title={spec.title}
          />
          <p className="text-xs leading-5 text-[var(--ink-muted)]">
            {spec.note}
          </p>
        </section>
      );

    case "sky-map":
      return (
        <section aria-label="Contextual sky map figure" className="space-y-2">
          <SkyMapPlot
            discoveries={spec.discoveries}
            rejected={spec.rejected}
            figureNumber={1}
            title={spec.title}
          />
        </section>
      );
  }
}
