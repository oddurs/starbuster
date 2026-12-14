"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type {
  ArchitectureSnapshot,
  ModuleSubsystem,
} from "@/lib/architecture";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableCodeCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
  EmptyState,
  GlossaryTerm,
  MetricStrip,
  SectionHeader,
  Tabs,
  type MetricStripItem,
  type TabItem,
} from "@/components/ui";
import { PillarAuditChart } from "@/components/charts/PillarAuditChart";

type SubsystemFilter = "all" | ModuleSubsystem;

const STAGE_SHORT_TITLES: Record<string, string> = {
  ingest: "Target harvest",
  "primary-solver": "Primary solvers",
  branches: "Diagnostic branches",
  posteriors: "Posteriors",
  verify: "Verification",
  qualification: "Qualification gate",
  export: "Drafts & export",
  scholarly: "Scholarly review",
};

function formatStageMetricLabel(label: string): string {
  if (/^(RV|ESS|SVG|NSS|DR4|BIC|LOTO|TUWE|SHA)\b/.test(label)) {
    return label;
  }
  return label.charAt(0).toLowerCase() + label.slice(1);
}

function resolveWorkbenchStageHref(href: string): string {
  if (href === "/") return "/catalog";
  if (href.startsWith("/#")) return `/catalog${href.slice(1)}`;
  return href;
}

export function ArchitectureObserver({
  snapshot,
}: {
  snapshot: ArchitectureSnapshot;
}) {
  const [selectedStageId, setSelectedStageId] = useState<string>(
    snapshot.stages[0]?.id ?? "ingest"
  );
  const [subsystem, setSubsystem] = useState<SubsystemFilter>("all");

  const activeStage =
    snapshot.stages.find((s) => s.id === selectedStageId) ?? snapshot.stages[0];

  const moduleByPath = useMemo(
    () => new Map(snapshot.modules.map((m) => [m.relPath, m])),
    [snapshot.modules]
  );

  const visibleModules = useMemo(() => {
    if (subsystem === "all") return snapshot.modules;
    return snapshot.modules.filter((m) => m.subsystem === subsystem);
  }, [snapshot.modules, subsystem]);

  const subsystemCounts = useMemo(() => {
    const counts = {
      all: snapshot.modules.length,
      sources: 0,
      solvers: 0,
      verification: 0,
      pipeline: 0,
    };
    for (const m of snapshot.modules) counts[m.subsystem] += 1;
    return counts;
  }, [snapshot.modules]);

  const subsystemTabs: TabItem<SubsystemFilter>[] = useMemo(
    () => [
      { value: "all", label: "All", count: subsystemCounts.all },
      { value: "sources", label: "Sources", count: subsystemCounts.sources },
      { value: "solvers", label: "Solvers", count: subsystemCounts.solvers },
      {
        value: "verification",
        label: "Verification",
        count: subsystemCounts.verification,
      },
      { value: "pipeline", label: "Catalog", count: subsystemCounts.pipeline },
    ],
    [subsystemCounts]
  );

  const activeStageMetrics: MetricStripItem[] = activeStage
    ? activeStage.metrics.map((m) => ({
        label: m.label,
        value: m.value,
      }))
    : [];

  return (
    <div className="space-y-12">
      {/* Interactive 8-Stage Pipeline Flow */}
      <section aria-label="Pipeline stages" className="space-y-4">
        <SectionHeader
          as="h2"
          title="Execution pipeline"
          description="Select a stage to inspect its inputs, vetting thresholds, live catalog counts, and owning Python modules."
        />

        {/* Stage Selector Strip (horizontal snap rail on mobile, balanced 4x2 grid on lg+) */}
        <ol className="flex snap-x snap-mandatory gap-2.5 overflow-x-auto pb-2 lg:grid lg:grid-cols-4 lg:overflow-visible lg:pb-0">
          {snapshot.stages.map((stage) => {
            const active = stage.id === activeStage?.id;
            const headlineMetric = stage.metrics[0];
            const shortTitle = STAGE_SHORT_TITLES[stage.id] ?? stage.name;
            return (
              <li
                key={stage.id}
                className="w-44 shrink-0 snap-start lg:w-auto"
              >
                <button
                  type="button"
                  onClick={() => setSelectedStageId(stage.id)}
                  aria-pressed={active}
                  title={stage.name}
                  className={`flex h-full w-full cursor-pointer flex-col justify-between rounded-[var(--radius-md)] border p-3 text-left transition-colors ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--ink-primary)]"
                      : "border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  <div>
                    <div className="text-xs font-medium text-[var(--ink-muted)] tnum">
                      Stage {stage.order}
                    </div>
                    <div className="mt-1 text-xs font-semibold leading-snug text-[var(--ink-primary)]">
                      {shortTitle}
                    </div>
                  </div>
                  {headlineMetric ? (
                    <div className="mt-2.5 border-t border-[var(--border-default)] pt-2 text-xs leading-snug tnum">
                      <span className="font-semibold text-[var(--ink-primary)]">
                        {headlineMetric.value}
                      </span>{" "}
                      <span className="text-[var(--ink-muted)]">
                        {formatStageMetricLabel(headlineMetric.label)}
                      </span>
                    </div>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ol>

        {/* Active Stage Specification Panel */}
        {activeStage ? (
          <div className="space-y-5 border-y border-zinc-200 py-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="max-w-2xl">
                <div className="text-xs font-medium text-zinc-500 tnum">
                  Stage {activeStage.order} of {snapshot.stages.length}
                </div>
                <h3 className="mt-1 text-base font-semibold text-zinc-950">
                  {activeStage.name}
                </h3>
                <p className="mt-1 text-sm leading-6 text-zinc-600">
                  {activeStage.role}
                </p>
              </div>
              <Link
                href={resolveWorkbenchStageHref(activeStage.actionHref)}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 hover:underline"
              >
                <span>{activeStage.actionLabel}</span>
                <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
              </Link>
            </div>

            <MetricStrip
              items={activeStageMetrics}
              bordered="top-bottom"
              columns={4}
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-4">
                <div className="space-y-2 text-xs leading-5">
                  <div>
                    <span className="font-medium text-zinc-900">Inputs: </span>
                    <span className="text-zinc-600">{activeStage.inputs}</span>
                  </div>
                  <div>
                    <span className="font-medium text-zinc-900">Outputs: </span>
                    <span className="text-zinc-600">{activeStage.outputs}</span>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-zinc-900">
                    Design rules and thresholds
                  </h4>
                  <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs leading-5 text-zinc-600">
                    {activeStage.rules.map((rule, idx) => (
                      <li key={idx}>{rule}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-zinc-900">
                  Owning Python modules
                </h4>
                <div className="mt-2 divide-y divide-zinc-200 border-y border-zinc-200">
                  {activeStage.modulePaths.map((relPath) => {
                    const mod = moduleByPath.get(relPath);
                    return (
                      <div
                        key={relPath}
                        className="flex flex-col gap-0.5 py-2.5 text-xs"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <code className="font-code font-medium text-zinc-900">
                            {relPath}
                          </code>
                          {mod ? (
                            <span className="shrink-0 text-zinc-500 tnum">
                              {mod.lines} lines
                            </span>
                          ) : null}
                        </div>
                        {mod ? (
                          <div className="text-zinc-500">{mod.summary}</div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* Ten-Pillar Verification Engine Matrix */}
      <section
        id="pillar-matrix"
        aria-label="Ten-pillar verification distribution"
        className="space-y-4"
      >
        <SectionHeader
          as="h2"
          title="Ten-pillar verification distribution"
          description={
            <>
              Live check outcomes across {snapshot.nVettedWithVerification}{" "}
              vetted catalog candidates from{" "}
              <code className="font-code text-[var(--ink-secondary)]">
                starnoodle/verify.py
              </code>
              .{" "}
              <GlossaryTerm term="unavailable_vs_fail">
                Unavailable
              </GlossaryTerm>{" "}
              marks missing archive or external coverage and is never counted as
              Pass.
            </>
          }
        />

        {snapshot.pillars.length > 0 ? (
          <>
            <PillarAuditChart
              pillars={snapshot.pillars}
              totalAudited={snapshot.nVettedWithVerification}
              figureNumber={1}
            />

            <details className="pt-1">
              <summary className="cursor-pointer text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]">
                Inspect exact numeric counts by pillar ({snapshot.pillars.length}{" "}
                checks)
              </summary>
              <div className="mt-3">
                <DataTable
                  caption="Ten-pillar verification outcome counts across vetted catalog candidates"
                  minWidthClassName="min-w-[540px]"
                  className="text-xs tnum"
                >
                  <DataTableHead>
                    <tr>
                      <DataTableHeaderCell>
                        Verification check
                      </DataTableHeaderCell>
                      <DataTableHeaderCell numeric>
                        <span className="text-[var(--tone-pass-ink)]">
                          Pass
                        </span>
                      </DataTableHeaderCell>
                      <DataTableHeaderCell numeric>
                        <span className="text-[var(--tone-warn-ink)]">
                          Warn
                        </span>
                      </DataTableHeaderCell>
                      <DataTableHeaderCell numeric>
                        <span className="text-[var(--tone-fail-ink)]">
                          Fail
                        </span>
                      </DataTableHeaderCell>
                      <DataTableHeaderCell numeric>
                        Unavailable
                      </DataTableHeaderCell>
                      <DataTableHeaderCell numeric>Error</DataTableHeaderCell>
                    </tr>
                  </DataTableHead>
                  <DataTableBody>
                    {snapshot.pillars.map((p) => (
                      <DataTableRow key={p.name} interactive>
                        <DataTableCell>
                          <div className="font-medium text-[var(--ink-primary)]">
                            {p.label}
                          </div>
                          <code className="font-code text-[11px] text-[var(--ink-muted)]">
                            {p.name}
                          </code>
                        </DataTableCell>
                        <DataTableNumericCell>
                          <span className="font-medium text-[var(--tone-pass-ink)]">
                            {p.pass}
                          </span>
                        </DataTableNumericCell>
                        <DataTableNumericCell>
                          <span className="text-[var(--tone-warn-ink)]">
                            {p.warn}
                          </span>
                        </DataTableNumericCell>
                        <DataTableNumericCell>
                          <span className="text-[var(--tone-fail-ink)]">
                            {p.fail}
                          </span>
                        </DataTableNumericCell>
                        <DataTableNumericCell muted>
                          {p.unavailable + p.notApplicable}
                        </DataTableNumericCell>
                        <DataTableNumericCell muted>
                          {p.error}
                        </DataTableNumericCell>
                      </DataTableRow>
                    ))}
                  </DataTableBody>
                </DataTable>
              </div>
            </details>
          </>
        ) : (
          <EmptyState
            compact
            tone="unavailable"
            title="No verification pillar counts available"
            description="Run ten-pillar verification on catalog candidates to populate this audit."
          />
        )}
      </section>

      {/* Complete Codebase Module Map */}
      <section aria-label="Python engine module inventory" className="space-y-4">
        <SectionHeader
          as="h2"
          title="Engine module map"
          description={
            <>
              {snapshot.totalModules} Python modules ·{" "}
              {snapshot.totalLines.toLocaleString()} lines read directly from{" "}
              <code className="font-code text-zinc-700">starnoodle/</code>.
            </>
          }
          actions={
            <Tabs
              items={subsystemTabs}
              value={subsystem}
              onChange={setSubsystem}
              variant="segmented"
              ariaLabel="Filter modules by subsystem"
            />
          }
        />

        {visibleModules.length === 0 ? (
          <EmptyState
            compact
            title="No modules in this subsystem"
            description="Select another subsystem tab to inspect the repository module inventory."
          />
        ) : (
          <DataTable
            caption="Python module inventory under starnoodle/"
            minWidthClassName="min-w-[680px]"
            className="text-xs tnum"
          >
            <DataTableHead>
              <tr>
                <DataTableHeaderCell>Module</DataTableHeaderCell>
                <DataTableHeaderCell>Subsystem</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Lines</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Defs</DataTableHeaderCell>
                <DataTableHeaderCell>Responsibility</DataTableHeaderCell>
              </tr>
            </DataTableHead>
            <DataTableBody>
              {visibleModules.map((mod) => (
                <DataTableRow key={mod.relPath} interactive>
                  <DataTableCodeCell className="text-zinc-900">
                    {mod.relPath}
                  </DataTableCodeCell>
                  <DataTableCell muted nowrap>
                    {mod.subsystemLabel}
                  </DataTableCell>
                  <DataTableNumericCell muted>
                    {mod.lines.toLocaleString()}
                  </DataTableNumericCell>
                  <DataTableNumericCell>
                    <span className="text-zinc-500">
                      {mod.functions + mod.classes}
                    </span>
                  </DataTableNumericCell>
                  <DataTableCell muted>{mod.summary}</DataTableCell>
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>
        )}
      </section>
    </div>
  );
}
