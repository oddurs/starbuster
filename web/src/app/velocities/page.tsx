import type { Metadata } from "next";
import Link from "next/link";
import { RVModeComparison } from "@/components/RVModeComparison";
import { fmtNum } from "@/lib/format";
import { loadLiveCatalog } from "@/lib/results";
import { WORKBENCH_COPY } from "@/lib/copy";
import {
  Badge,
  Callout,
  EmptyState,
  MetricStrip,
  SectionHeader,
  type MetricStripItem,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: WORKBENCH_COPY.velocities.title,
  description: WORKBENCH_COPY.velocities.lead,
};

export default function VelocityPage() {
  const { discoveries, rejected, summary } = loadLiveCatalog();
  const catalog = [...discoveries, ...rejected];
  const rows = catalog.flatMap(({ source_id, passed, mode, rv_modes }) => {
    if (!rv_modes || rv_modes.status === "excluded") return [];
    return [
      {
        source_id,
        passed,
        mode,
        result: rv_modes,
        gap: rv_modes.modes?.[1]?.delta_bic,
      },
    ];
  });
  rows.sort(
    (a, b) => (a.gap ?? Number.MAX_VALUE) - (b.gap ?? Number.MAX_VALUE)
  );
  const errors = rows.filter(({ result }) => result.status === "error").length;
  const ranked = rows.length - errors;
  const excluded = catalog.filter(
    (row) => row.rv_modes?.status === "excluded"
  ).length;
  const missing = catalog.length - rows.length - excluded;

  const metrics: MetricStripItem[] = [
    {
      label: "Screened sources",
      value: catalog.length,
      detail:
        summary.queuedTotal > 0
          ? `${summary.queuedTotal} queued outside this list`
          : "All catalog targets screened",
    },
    {
      label: "RV period rankings",
      value: ranked,
      detail: "Sorted by smallest top-two ΔBIC gap",
    },
    {
      label: "Excluded from RV search",
      value: excluded,
      detail: "Insufficient or absent epoch RVs",
    },
    {
      label: "Search errors / unrecorded",
      value: errors + missing,
      tone: errors > 0 ? "warn" : "default",
      detail: `${errors} errors · ${missing} unrecorded`,
    },
  ];

  return (
    <div className="space-y-8">
      <SectionHeader
        as="h1"
        title={WORKBENCH_COPY.velocities.title}
        description={WORKBENCH_COPY.velocities.lead}
        meta={
          <>
            <Link href="/catalog" className="editorial-link">
              Candidate catalog
            </Link>
            <Link href="/research" className="editorial-link">
              Research releases
            </Link>
            <Link href="/publications" className="editorial-link">
              Publications
            </Link>
          </>
        }
      />

      <MetricStrip items={metrics} bordered="bottom" columns={4} />

      {WORKBENCH_COPY.velocities.caveat ? (
        <Callout tone="neutral" title="Interpretation of RV-only ΔBIC gaps">
          {WORKBENCH_COPY.velocities.caveat}
        </Callout>
      ) : null}

      {rows.length > 0 ? (
        <section aria-label="Ranked RV period alternatives" className="space-y-4">
          <SectionHeader
            as="h2"
            title={`Scored targets (${rows.length})`}
            description="Smallest gaps between the two leading RV periods appear first. Open any row to inspect retained period modes and maximum velocity divergence epochs."
          />

          <div className="overflow-hidden rounded-md border border-zinc-200 bg-white">
            <div className="hidden grid-cols-[2fr_repeat(3,1fr)] gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 text-right text-xs font-medium text-zinc-600 sm:grid">
              <span className="text-left">Gaia DR4 source</span>
              <span>Best period (d)</span>
              <span>Next period (d)</span>
              <span>Top-two ΔBIC</span>
            </div>

            <div className="divide-y divide-zinc-200">
              {rows.map(({ source_id, passed, mode, result, gap }) => (
                <details key={source_id} id={source_id} className="group">
                  <summary className="cursor-pointer list-none px-4 py-3 transition-colors hover:bg-zinc-50">
                    <span className="grid grid-cols-3 items-center gap-2 text-right text-xs text-zinc-800 tnum sm:grid-cols-[2fr_repeat(3,1fr)]">
                      <span className="col-span-3 text-left sm:col-span-1">
                        <code className="font-code text-xs font-medium text-blue-700 group-hover:underline">
                          {source_id}
                        </code>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                          <Badge
                            tone={
                              mode === "error"
                                ? "fail"
                                : passed
                                  ? "pass"
                                  : "neutral"
                            }
                          >
                            {mode === "error"
                              ? "Primary fit error"
                              : passed
                                ? "Primary passed"
                                : "Primary rejected"}
                          </Badge>
                          {result.status === "error" ? (
                            <Badge tone="fail">RV search error</Badge>
                          ) : null}
                        </span>
                      </span>
                      <span>
                        <span className="block text-[11px] text-zinc-500 sm:hidden">
                          Best (d)
                        </span>
                        {fmtNum(result.modes?.[0]?.period_days, 4)}
                      </span>
                      <span>
                        <span className="block text-[11px] text-zinc-500 sm:hidden">
                          Next (d)
                        </span>
                        {fmtNum(result.modes?.[1]?.period_days, 4)}
                      </span>
                      <span className="font-medium text-zinc-950">
                        <span className="block text-[11px] font-normal text-zinc-500 sm:hidden">
                          ΔBIC
                        </span>
                        {fmtNum(gap)}
                      </span>
                    </span>
                  </summary>
                  <div className="border-t border-zinc-200 bg-zinc-50/50 px-4 py-4">
                    <RVModeComparison result={result} />
                    {passed ? (
                      <Link
                        href={`/star/${source_id}`}
                        className="mt-3 inline-block text-xs font-medium text-blue-700 hover:underline"
                      >
                        Open primary fit dossier
                      </Link>
                    ) : null}
                  </div>
                </details>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <EmptyState
          tone="unavailable"
          title="No radial-velocity rankings recorded"
          description={WORKBENCH_COPY.velocities.emptyState}
          codeDetail="results/discoveries.json"
        />
      )}
    </div>
  );
}
