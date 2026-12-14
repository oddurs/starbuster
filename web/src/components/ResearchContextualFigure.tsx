"use client";

import dynamic from "next/dynamic";
import type { PillarAggregate } from "@/lib/architecture";
import type { CompanionFigure } from "@/lib/companion-papers";
import type { Discovery, RejectedCandidate } from "@/lib/types";
import type { BenchmarkPullEntry } from "@/components/charts/BenchmarkPullChart";
import type { CompletenessData } from "@/components/charts/CompletenessMatrixPlot";

function ChartLoadingPlaceholder({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[260px] items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-8 text-xs text-[var(--ink-muted)]"
    >
      {label}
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
      <ChartLoadingPlaceholder label="Loading period–eccentricity diagram..." />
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
      <ChartLoadingPlaceholder label="Loading benchmark pull diagram..." />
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
      <ChartLoadingPlaceholder label="Loading completeness matrix..." />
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
      <ChartLoadingPlaceholder label="Loading verification audit chart..." />
    ),
  }
);

const SkyMapPlot = dynamic(
  () =>
    import("@/components/charts/SkyMapPlot").then((mod) => mod.SkyMapPlot),
  {
    loading: () => (
      <ChartLoadingPlaceholder label="Loading sky distribution map..." />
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
      <ChartLoadingPlaceholder label="Loading companion vector figures..." />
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
