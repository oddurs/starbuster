import type { Metadata } from "next";
import { buildArchitectureSnapshot } from "@/lib/architecture";
import { WORKBENCH_COPY } from "@/lib/copy";
import {
  ButtonLink,
  EmptyState,
  GlossaryTerm,
  MetricStrip,
  SectionHeader,
  type MetricStripItem,
} from "@/components/ui";
import { ArchitectureObserver } from "@/components/ArchitectureObserver";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: WORKBENCH_COPY.architecture.title,
  description: WORKBENCH_COPY.architecture.lead,
};

export default function ArchitecturePage() {
  const snapshot = buildArchitectureSnapshot();

  const metrics: MetricStripItem[] = [
    {
      label: "Pipeline stages",
      value: snapshot.stages.length,
      detail: "Ingest through scholarly review",
    },
    {
      label: "Python modules",
      value: snapshot.totalModules,
      detail: `${snapshot.totalLines.toLocaleString()} lines in starnoodle/`,
    },
    {
      label: "Audited candidates",
      value: snapshot.nVettedWithVerification,
      detail: "Checked across ten verification pillars",
    },
    {
      label: "Verification checks",
      value: snapshot.pillars.length,
      detail: (
        <>
          <GlossaryTerm term="unavailable_vs_fail">Unavailable</GlossaryTerm>{" "}
          tracked separately from Fail
        </>
      ),
    },
  ];

  return (
    <div className="space-y-8">
      <SectionHeader
        as="h1"
        title={WORKBENCH_COPY.architecture.title}
        description={WORKBENCH_COPY.architecture.lead}
        actions={
          <ButtonLink href="/methods" size="sm" variant="secondary">
            Calibration benchmarks
          </ButtonLink>
        }
      />

      {snapshot.totalModules === 0 && snapshot.stages.length === 0 ? (
        <EmptyState
          tone="unavailable"
          title="Architecture telemetry unavailable"
          description={WORKBENCH_COPY.architecture.emptyState}
        />
      ) : (
        <>
          <MetricStrip items={metrics} bordered="bottom" columns={4} />
          <ArchitectureObserver snapshot={snapshot} />
        </>
      )}
    </div>
  );
}
