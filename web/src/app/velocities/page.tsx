import Link from "next/link";
import { RVModeComparison } from "@/components/RVModeComparison";
import { fmtNum } from "@/lib/format";
import { loadLiveCatalog } from "@/lib/results";

export const dynamic = "force-dynamic";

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
  const excluded = catalog.filter(
    (row) => row.rv_modes?.status === "excluded"
  ).length;
  const missing = catalog.length - rows.length - excluded;

  return (
    <div className="space-y-8">
      <header className="border-b border-zinc-200 pb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
          Radial-velocity alternatives
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm leading-6 text-zinc-600 tnum">
          The catalog contains {catalog.length} screened sources. The velocity
          search ranked fits for {rows.length - errors}, excluded {excluded},
          and failed for {errors}.
          {missing > 0 ? <> No outcome was recorded for {missing}.</> : null}
          {summary.queuedTotal > 0 ? (
            <> The {summary.queuedTotal} queued targets are outside this list.</>
          ) : null}
        </p>
      </header>

      {rows.length > 0 ? (
        <section className="space-y-4">
          <p className="max-w-3xl text-xs leading-5 text-zinc-500">
            The smallest gaps appear first. ΔBIC compares the two lowest
            Bayesian information criterion values for each source. Open a row to
            inspect all retained fits. Primary screening decisions remain
            unchanged.
          </p>

          <div className="rounded-md border border-zinc-200 bg-white">
            <div className="hidden grid-cols-[2fr_repeat(3,1fr)] gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 text-right text-xs font-medium text-zinc-600 sm:grid">
              <span className="text-left">Gaia DR4 source</span>
              <span>Best period (d)</span>
              <span>Next period (d)</span>
              <span>ΔBIC</span>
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
                        <span className="mt-0.5 block text-[11px] text-zinc-500">
                          {mode === "error"
                            ? "Primary fit error"
                            : passed
                              ? "Primary passed"
                              : "Primary rejected"}
                          {result.status === "error"
                            ? " · RV search error"
                            : null}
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
                  <div className="border-t border-zinc-100 bg-zinc-50/50 px-4 py-4">
                    <RVModeComparison result={result} />
                    {passed ? (
                      <Link
                        href={`/star/${source_id}`}
                        className="mt-3 inline-block text-xs font-medium text-blue-700 hover:underline"
                      >
                        View primary fit dossier
                      </Link>
                    ) : null}
                  </div>
                </details>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <p className="rounded-md border border-zinc-200 bg-zinc-50 p-6 text-sm text-zinc-600">
          This catalog contains no radial-velocity rankings.
        </p>
      )}
    </div>
  );
}
