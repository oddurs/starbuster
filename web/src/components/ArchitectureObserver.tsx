"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type {
  ArchitectureSnapshot,
  ModuleSubsystem,
} from "@/lib/architecture";

type SubsystemFilter = "all" | ModuleSubsystem;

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

  return (
    <div className="space-y-12">
      {/* Interactive 7-Stage Pipeline Flow */}
      <section aria-label="Pipeline stages" className="space-y-4">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-zinc-950">
            Execution pipeline
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Select a stage to inspect its inputs, thresholds, live catalog
            counts, and owning Python modules.
          </p>
        </div>

        {/* Stage Selector Strip */}
        <ol className="flex gap-2 overflow-x-auto pb-1 lg:grid lg:grid-cols-7 lg:overflow-visible lg:pb-0">
          {snapshot.stages.map((stage) => {
            const active = stage.id === activeStage.id;
            const headlineMetric = stage.metrics[0];
            return (
              <li key={stage.id} className="w-44 shrink-0 lg:w-auto">
                <button
                  type="button"
                  onClick={() => setSelectedStageId(stage.id)}
                  aria-pressed={active}
                  className={`flex h-full w-full flex-col justify-between rounded-md border p-3 text-left transition-colors ${
                    active
                      ? "border-blue-600 bg-blue-50/50 text-zinc-950"
                      : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
                  }`}
                >
                  <div>
                    <div className="text-xs font-medium text-zinc-400 tnum">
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
          <div className="rounded-md border border-zinc-200 bg-white p-5 sm:p-6">
            <div className="flex flex-col gap-3 border-b border-zinc-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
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
                href={activeStage.actionHref}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 hover:underline"
              >
                <span>{activeStage.actionLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* Live Stage Metrics Row */}
            <dl className="grid grid-cols-2 gap-4 border-b border-zinc-200 py-4 sm:grid-cols-4">
              {activeStage.metrics.map((metric) => (
                <div key={metric.label}>
                  <dt className="text-xs text-zinc-500">{metric.label}</dt>
                  <dd className="mt-1 text-lg font-semibold text-zinc-950 tnum">
                    {metric.value}
                  </dd>
                </div>
              ))}
            </dl>

            {/* Inputs, Outputs, Rules, and Owning Modules */}
            <div className="grid grid-cols-1 gap-6 pt-5 lg:grid-cols-2">
              <div className="space-y-4">
                <div className="space-y-2 text-xs">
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
        className="space-y-3"
      >
        <div>
          <h2 className="text-base font-semibold tracking-tight text-zinc-950">
            Ten-pillar verification engine distribution
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Live check outcomes across {snapshot.nVettedWithVerification} vetted
            catalog candidates from{" "}
            <code className="font-code text-zinc-700">starnoodle/verify.py</code>
            . Unavailable checks are never counted as passes.
          </p>
        </div>

        <div className="overflow-x-auto rounded-md border border-zinc-200">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs tnum">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <th className="px-3.5 py-2.5 font-medium">Check</th>
                <th className="px-3 py-2.5 text-right font-medium text-emerald-800">
                  Pass
                </th>
                <th className="px-3 py-2.5 text-right font-medium text-amber-800">
                  Warn
                </th>
                <th className="px-3 py-2.5 text-right font-medium text-red-800">
                  Fail
                </th>
                <th className="px-3 py-2.5 text-right font-medium text-zinc-600">
                  Unavailable
                </th>
                <th className="px-3 py-2.5 text-right font-medium text-zinc-600">
                  Error
                </th>
                <th className="w-40 px-3.5 py-2.5 font-medium">Coverage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 bg-white">
              {snapshot.pillars.map((p) => {
                const denom = Math.max(
                  p.pass + p.warn + p.fail + p.unavailable + p.notApplicable + p.error,
                  1
                );
                const passPct = (p.pass / denom) * 100;
                const warnPct = (p.warn / denom) * 100;
                const failPct = ((p.fail + p.error) / denom) * 100;
                return (
                  <tr key={p.name} className="hover:bg-zinc-50/70">
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium text-zinc-900">{p.label}</div>
                      <code className="font-code text-[11px] text-zinc-500">
                        {p.name}
                      </code>
                    </td>
                    <td className="px-3 py-2.5 text-right font-medium text-emerald-700">
                      {p.pass}
                    </td>
                    <td className="px-3 py-2.5 text-right text-amber-700">
                      {p.warn}
                    </td>
                    <td className="px-3 py-2.5 text-right text-red-700">
                      {p.fail}
                    </td>
                    <td className="px-3 py-2.5 text-right text-zinc-500">
                      {p.unavailable + p.notApplicable}
                    </td>
                    <td className="px-3 py-2.5 text-right text-zinc-500">
                      {p.error}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Complete Codebase Module Map */}
      <section aria-label="Python engine module inventory" className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-950">
              Engine module map
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 tnum">
              {snapshot.totalModules} Python modules ·{" "}
              {snapshot.totalLines.toLocaleString()} lines read directly from{" "}
              <code className="font-code text-zinc-700">starnoodle/</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ["all", "All", subsystemCounts.all],
                ["sources", "Sources", subsystemCounts.sources],
                ["solvers", "Solvers", subsystemCounts.solvers],
                ["verification", "Verification", subsystemCounts.verification],
                ["pipeline", "Catalog", subsystemCounts.pipeline],
              ] as Array<[SubsystemFilter, string, number]>
            ).map(([key, label, count]) => {
              const active = subsystem === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSubsystem(key)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors tnum ${
                    active
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  }`}
                >
                  {label}{" "}
                  <span className={active ? "text-zinc-300" : "text-zinc-400"}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-x-auto rounded-md border border-zinc-200">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs tnum">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <th className="px-3.5 py-2.5 font-medium">Module</th>
                <th className="px-3 py-2.5 font-medium">Subsystem</th>
                <th className="px-3 py-2.5 text-right font-medium">Lines</th>
                <th className="px-3 py-2.5 text-right font-medium">Defs</th>
                <th className="px-3.5 py-2.5 font-medium">Responsibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 bg-white">
              {visibleModules.map((mod) => (
                <tr key={mod.relPath} className="hover:bg-zinc-50/70">
                  <td className="px-3.5 py-2">
                    <code className="font-code text-zinc-900">
                      {mod.relPath}
                    </code>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-zinc-600">
                    {mod.subsystemLabel}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-700">
                    {mod.lines.toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-500">
                    {mod.functions + mod.classes}
                  </td>
                  <td className="px-3.5 py-2 text-zinc-600">{mod.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
