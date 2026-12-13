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
  MetricStrip,
  SectionHeader,
  Tabs,
  type MetricStripItem,
  type TabItem,
} from "@/components/ui";
import { PillarAuditChart } from "@/components/charts";

type SubsystemFilter = "all" | ModuleSubsystem;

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
      {/* Interactive 7-Stage Pipeline Flow */}
      <section aria-label="Pipeline stages" className="space-y-4">
        <SectionHeader
          as="h2"
          title="Execution pipeline"
          description="Select a stage to inspect its inputs, vetting thresholds, live catalog counts, and owning Python modules."
        />

        {/* Stage Selector Strip */}
        <ol className="flex gap-2 overflow-x-auto pb-1 lg:grid lg:grid-cols-7 lg:overflow-visible lg:pb-0">
          {snapshot.stages.map((stage) => {
            const active = stage.id === activeStage?.id;
            const headlineMetric = stage.metrics[0];
            return (
              <li key={stage.id} className="w-44 shrink-0 lg:w-auto">
                <button
                  type="button"
                  onClick={() => setSelectedStageId(stage.id)}
                  aria-pressed={active}
                  className={`flex h-full w-full flex-col justify-between rounded-md border p-3 text-left transition-colors ${
                    active
                      ? "border-blue-700 bg-blue-50/70 text-zinc-950"
                      : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
                  }`}
                >
                  <div>
                    <div className="text-xs font-medium text-zinc-500 tnum">
                      Stage {stage.order}
                    </div>
                    <div className="mt-1 text-xs font-semibold leading-snug text-zinc-950">
                      {stage.name}
                    </div>
                  </div>
                  {headlineMetric ? (
                    <div className="mt-3 border-t border-zinc-200/80 pt-2 text-xs tnum">
                      <span className="font-semibold text-zinc-900">
                        {headlineMetric.value}
                      </span>{" "}
                      <span className="text-zinc-500">
                        {headlineMetric.label.toLowerCase()}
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
              <code className="font-code text-zinc-700">
                starnoodle/verify.py
              </code>
              . UNAVAILABLE marks missing archive or external coverage and is
              never counted as PASS.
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

            <DataTable
              caption="Ten-pillar verification outcome counts across vetted catalog candidates"
              minWidthClassName="min-w-[660px]"
              className="text-xs tnum"
            >
              <DataTableHead>
                <tr>
                  <DataTableHeaderCell>Verification check</DataTableHeaderCell>
                  <DataTableHeaderCell numeric>
                    <span className="text-emerald-800">Pass</span>
                  </DataTableHeaderCell>
                  <DataTableHeaderCell numeric>
                    <span className="text-amber-900">Warn</span>
                  </DataTableHeaderCell>
                  <DataTableHeaderCell numeric>
                    <span className="text-red-800">Fail</span>
                  </DataTableHeaderCell>
                  <DataTableHeaderCell numeric>Unavailable</DataTableHeaderCell>
                  <DataTableHeaderCell numeric>Error</DataTableHeaderCell>
                  <DataTableHeaderCell className="w-40">
                    Outcome split
                  </DataTableHeaderCell>
                </tr>
              </DataTableHead>
              <DataTableBody>
                {snapshot.pillars.map((p) => {
                  const denom = Math.max(
                    p.pass +
                      p.warn +
                      p.fail +
                      p.unavailable +
                      p.notApplicable +
                      p.error,
                    1
                  );
                  const passPct = (p.pass / denom) * 100;
                  const warnPct = (p.warn / denom) * 100;
                  const failPct = ((p.fail + p.error) / denom) * 100;
                  return (
                    <DataTableRow key={p.name} interactive>
                      <DataTableCell>
                        <div className="font-medium text-zinc-900">
                          {p.label}
                        </div>
                        <code className="font-code text-[11px] text-zinc-500">
                          {p.name}
                        </code>
                      </DataTableCell>
                      <DataTableNumericCell>
                        <span className="font-medium text-emerald-800">
                          {p.pass}
                        </span>
                      </DataTableNumericCell>
                      <DataTableNumericCell>
                        <span className="text-amber-900">{p.warn}</span>
                      </DataTableNumericCell>
                      <DataTableNumericCell>
                        <span className="text-red-800">{p.fail}</span>
                      </DataTableNumericCell>
                      <DataTableNumericCell>
                        <span className="text-zinc-500">
                          {p.unavailable + p.notApplicable}
                        </span>
                      </DataTableNumericCell>
                      <DataTableNumericCell>
                        <span className="text-zinc-500">{p.error}</span>
                      </DataTableNumericCell>
                      <DataTableCell>
                        <div className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
                          {passPct > 0 ? (
                            <div
                              style={{ width: `${passPct}%` }}
                              className="bg-emerald-600"
                            />
                          ) : null}
                          {warnPct > 0 ? (
                            <div
                              style={{ width: `${warnPct}%` }}
                              className="bg-amber-500"
                            />
                          ) : null}
                          {failPct > 0 ? (
                            <div
                              style={{ width: `${failPct}%` }}
                              className="bg-red-600"
                            />
                          ) : null}
                        </div>
                      </DataTableCell>
                    </DataTableRow>
                  );
                })}
              </DataTableBody>
            </DataTable>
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
