"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { NicheBreakdown, RejectedCandidate } from "@/lib/types";
import { NICHE_DESCRIPTIONS, fmtNum } from "@/lib/format";

interface NichePipelineSectionProps {
  niches: NicheBreakdown[];
  rejected: RejectedCandidate[];
}

export function NichePipelineSection({
  niches,
  rejected,
}: NichePipelineSectionProps) {
  const [showRejected, setShowRejected] = useState(false);

  const totals = niches.reduce(
    (acc, n) => ({
      total: acc.total + n.total,
      screened: acc.screened + n.screened,
      passed: acc.passed + n.passed,
      rejected: acc.rejected + n.rejected,
      queued: acc.queued + n.queued,
    }),
    { total: 0, screened: 0, passed: 0, rejected: 0, queued: 0 }
  );

  return (
    <section aria-label="Search niches" className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-zinc-950">
            Search niches
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 tnum">
            Screening coverage across {niches.length} Gaia DR4 selection niches
            ({totals.total} targets total).
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-emerald-600" />
            Passed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-zinc-400" />
            Rejected
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-zinc-200" />
            Queued
          </span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-md border border-zinc-200">
        <table className="w-full min-w-[640px] border-collapse text-left text-xs tnum">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
              <th className="px-3.5 py-2.5 font-medium">Niche</th>
              <th className="px-3 py-2.5 text-right font-medium">Total</th>
              <th className="px-3 py-2.5 text-right font-medium">Screened</th>
              <th className="px-3 py-2.5 text-right font-medium">Passed</th>
              <th className="px-3 py-2.5 text-right font-medium">Rejected</th>
              <th className="px-3 py-2.5 text-right font-medium">Queued</th>
              <th className="w-40 px-3.5 py-2.5 font-medium">Progress</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 bg-white">
            {niches.map((n) => {
              const denom = Math.max(n.total, 1);
              const passedPct = (n.passed / denom) * 100;
              const rejectedPct = (n.rejected / denom) * 100;
              return (
                <tr key={n.name} className="hover:bg-zinc-50/70">
                  <td className="px-3.5 py-2.5">
                    <code className="font-code font-medium text-zinc-900">
                      {n.name}
                    </code>
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      {NICHE_DESCRIPTIONS[n.name] ?? "Gaia DR4 search sample"}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right text-zinc-900">
                    {n.total}
                  </td>
                  <td className="px-3 py-2.5 text-right text-zinc-700">
                    {n.screened}
                  </td>
                  <td className="px-3 py-2.5 text-right font-medium text-emerald-700">
                    {n.passed}
                  </td>
                  <td className="px-3 py-2.5 text-right text-zinc-600">
                    {n.rejected}
                  </td>
                  <td className="px-3 py-2.5 text-right text-zinc-500">
                    {n.queued}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
                      {passedPct > 0 ? (
                        <div
                          style={{ width: `${passedPct}%` }}
                          className="bg-emerald-600"
                        />
                      ) : null}
                      {rejectedPct > 0 ? (
                        <div
                          style={{ width: `${rejectedPct}%` }}
                          className="bg-zinc-400"
                        />
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-zinc-200 bg-zinc-50 font-medium text-zinc-900">
              <td className="px-3.5 py-2.5">Total</td>
              <td className="px-3 py-2.5 text-right">{totals.total}</td>
              <td className="px-3 py-2.5 text-right">{totals.screened}</td>
              <td className="px-3 py-2.5 text-right text-emerald-700">
                {totals.passed}
              </td>
              <td className="px-3 py-2.5 text-right">{totals.rejected}</td>
              <td className="px-3 py-2.5 text-right text-zinc-600">
                {totals.queued}
              </td>
              <td className="px-3.5 py-2.5 text-zinc-500">
                {totals.total > 0
                  ? `${((totals.screened / totals.total) * 100).toFixed(0)}% screened`
                  : "—"}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Collapsible Rejected Targets Log */}
      {rejected.length > 0 ? (
        <div>
          <button
            type="button"
            onClick={() => setShowRejected((v) => !v)}
            aria-expanded={showRejected}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-950"
          >
            {showRejected ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            <span className="tnum">
              {showRejected ? "Hide" : "Show"} rejected primary fits (
              {rejected.length})
            </span>
          </button>

          {showRejected ? (
            <div className="mt-3 overflow-x-auto rounded-md border border-zinc-200">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs tnum">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                    <th className="px-3 py-2 font-medium">Source ID</th>
                    <th className="px-3 py-2 font-medium">Niche</th>
                    <th className="px-3 py-2 text-right font-medium">P (d)</th>
                    <th className="px-3 py-2 text-right font-medium">e</th>
                    <th className="px-3 py-2 text-right font-medium">ΔBIC_j</th>
                    <th className="px-3 py-2 font-medium">Rejection reasons</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 bg-white">
                  {rejected.map((r) => (
                    <tr key={r.source_id} className="hover:bg-zinc-50/70">
                      <td className="font-code px-3 py-2 text-[11px] text-zinc-800">
                        {r.source_id}
                      </td>
                      <td className="font-code px-3 py-2 text-[11px] text-zinc-600">
                        {r.niche}
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-700">
                        {fmtNum(r.period, 1)}
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-700">
                        {fmtNum(r.eccentricity, 3)}
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-700">
                        {fmtNum(r.dbic_vs_jerk, 1)}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-zinc-600">
                        {(r.reasons ?? []).join("; ") || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
