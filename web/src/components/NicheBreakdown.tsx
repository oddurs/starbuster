"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { NicheBreakdown, RejectedCandidate } from "@/lib/types";
import { NICHE_DESCRIPTIONS, fmtNum, formatNicheLabel } from "@/lib/format";
import {
  Button,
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
  SectionHeader,
} from "@/components/ui";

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
      <SectionHeader
        as="h2"
        title="Search niches and screening coverage"
        description={`Progress across ${niches.length} Gaia DR4 target-selection niches (${totals.total} queued or screened sources).`}
        actions={
          <div className="flex items-center gap-4 text-xs text-zinc-600">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-xs bg-emerald-600"
              />
              Passed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-xs bg-zinc-400"
              />
              Rejected
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-xs bg-zinc-200"
              />
              Queued
            </span>
          </div>
        }
      />

      {niches.length === 0 ? (
        <EmptyState
          compact
          tone="unavailable"
          title="No search niche statistics recorded"
          description="Target-selection summaries appear here once a screening run completes."
        />
      ) : (
        <DataTable
          caption="Gaia DR4 target-selection niches with passed, rejected, and queued counts"
          minWidthClassName="min-w-[660px]"
          className="text-xs tnum"
        >
          <DataTableHead>
            <tr>
              <DataTableHeaderCell>Niche</DataTableHeaderCell>
              <DataTableHeaderCell numeric>Total</DataTableHeaderCell>
              <DataTableHeaderCell numeric>Screened</DataTableHeaderCell>
              <DataTableHeaderCell numeric>Passed</DataTableHeaderCell>
              <DataTableHeaderCell numeric>Rejected</DataTableHeaderCell>
              <DataTableHeaderCell numeric>Queued</DataTableHeaderCell>
              <DataTableHeaderCell className="w-40">
                Progress
              </DataTableHeaderCell>
            </tr>
          </DataTableHead>
          <DataTableBody>
            {niches.map((n) => {
              const denom = Math.max(n.total, 1);
              const passedPct = (n.passed / denom) * 100;
              const rejectedPct = (n.rejected / denom) * 100;
              return (
                <DataTableRow key={n.name} interactive>
                  <DataTableCell>
                    <div className="text-xs font-medium text-[var(--ink-primary)]">
                      {formatNicheLabel(n.name)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                      {NICHE_DESCRIPTIONS[n.name] ?? "Gaia DR4 search sample"}
                    </div>
                  </DataTableCell>
                  <DataTableNumericCell>{n.total}</DataTableNumericCell>
                  <DataTableNumericCell muted>{n.screened}</DataTableNumericCell>
                  <DataTableNumericCell>
                    <span className="font-medium text-emerald-800">
                      {n.passed}
                    </span>
                  </DataTableNumericCell>
                  <DataTableNumericCell muted>{n.rejected}</DataTableNumericCell>
                  <DataTableNumericCell>
                    <span className="text-zinc-500">{n.queued}</span>
                  </DataTableNumericCell>
                  <DataTableCell>
                    <div className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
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
                  </DataTableCell>
                </DataTableRow>
              );
            })}
          </DataTableBody>
          <tfoot>
            <tr className="border-t border-zinc-200 bg-zinc-50 font-medium text-zinc-900">
              <td className="px-3 py-2.5">Total</td>
              <td className="px-3 py-2.5 text-right">{totals.total}</td>
              <td className="px-3 py-2.5 text-right">{totals.screened}</td>
              <td className="px-3 py-2.5 text-right text-emerald-800">
                {totals.passed}
              </td>
              <td className="px-3 py-2.5 text-right">{totals.rejected}</td>
              <td className="px-3 py-2.5 text-right text-zinc-600">
                {totals.queued}
              </td>
              <td className="px-3 py-2.5 text-zinc-500">
                {totals.total > 0
                  ? `${((totals.screened / totals.total) * 100).toFixed(0)}% screened`
                  : "—"}
              </td>
            </tr>
          </tfoot>
        </DataTable>
      )}

      {/* Collapsible Rejected Targets Log */}
      {rejected.length > 0 ? (
        <div className="space-y-3">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setShowRejected((v) => !v)}
            aria-expanded={showRejected}
            className="-ml-2 text-zinc-700"
          >
            {showRejected ? (
              <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            <span className="tnum">
              {showRejected ? "Hide" : "Show"} rejected primary fits (
              {rejected.length})
            </span>
          </Button>

          {showRejected ? (
            <DataTable
              caption="Screened Gaia DR4 targets rejected by primary orbit vetting cuts"
              minWidthClassName="min-w-[680px]"
              className="text-xs tnum"
            >
              <DataTableHead>
                <tr>
                  <DataTableHeaderCell>Gaia DR4 source ID</DataTableHeaderCell>
                  <DataTableHeaderCell>Niche</DataTableHeaderCell>
                  <DataTableHeaderCell numeric>Period (d)</DataTableHeaderCell>
                  <DataTableHeaderCell numeric>Eccentricity</DataTableHeaderCell>
                  <DataTableHeaderCell numeric>
                    <GlossaryTerm term="dbic_j" />
                  </DataTableHeaderCell>
                  <DataTableHeaderCell>Rejection reasons</DataTableHeaderCell>
                </tr>
              </DataTableHead>
              <DataTableBody>
                {rejected.map((r) => (
                  <DataTableRow key={r.source_id} interactive>
                    <DataTableCodeCell>{r.source_id}</DataTableCodeCell>
                    <DataTableCell muted>
                      {formatNicheLabel(r.niche)}
                    </DataTableCell>
                    <DataTableNumericCell muted>
                      {fmtNum(r.period, 1)}
                    </DataTableNumericCell>
                    <DataTableNumericCell muted>
                      {fmtNum(r.eccentricity, 3)}
                    </DataTableNumericCell>
                    <DataTableNumericCell muted>
                      {fmtNum(r.dbic_vs_jerk, 1)}
                    </DataTableNumericCell>
                    <DataTableCell muted className="text-[11px]">
                      {(r.reasons ?? []).join("; ") || "—"}
                    </DataTableCell>
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
