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
    return [{ source_id, passed, mode, result: rv_modes, gap: rv_modes.modes?.[1]?.delta_bic }];
  });
  rows.sort((a, b) => (a.gap ?? Number.MAX_VALUE) - (b.gap ?? Number.MAX_VALUE));
  const errors = rows.filter(({ result }) => result.status === "error").length;
  const excluded = catalog.filter((row) => row.rv_modes?.status === "excluded").length;
  const missing = catalog.length - rows.length - excluded;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <Link href="/" className="text-sm text-sky-300 underline underline-offset-4">
        Back to catalog
      </Link>
      <h1 className="mt-5 text-2xl font-semibold text-slate-100 sm:text-3xl">
        Radial-velocity alternatives
      </h1>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-300">
        The catalog contains {catalog.length} screened sources. The velocity search
        ranked fits for {rows.length - errors}, excluded {excluded} and failed for {errors}.
        {missing > 0 ? <> No outcome was recorded for {missing}.</> : null}
        {summary.queuedTotal > 0 ? <> The {summary.queuedTotal} queued targets are outside this list.</> : null}
      </p>
      {rows.length > 0 ? (
        <>
          <p className="mt-3 mb-6 max-w-3xl text-sm leading-relaxed text-slate-300">
            The smallest gaps appear first. ΔBIC compares the two lowest Bayesian
            information criterion values for each source. Open a row to see all retained
            fits. The primary screening decision stays unchanged.
          </p>
          <div className="hidden grid-cols-[2fr_repeat(3,1fr)] gap-2 pb-2 pl-4 pr-2 text-right text-sm font-medium text-slate-300 sm:grid">
            <span className="text-left">Gaia DR4 source</span>
            <span>Best period (d)</span>
            <span>Next period (d)</span>
            <span>ΔBIC</span>
          </div>
          {rows.map(({ source_id, passed, mode, result, gap }) => (
            <details key={source_id} id={source_id} className="border-t border-slate-700 text-sm">
              <summary className="cursor-pointer text-sky-300 hover:text-sky-200">
                <span className="inline-grid w-[calc(100%-1.5rem)] grid-cols-3 items-center gap-2 py-3 text-right align-middle text-slate-200 tabular-nums sm:grid-cols-[2fr_repeat(3,1fr)]">
                  <span className="col-span-3 text-left sm:col-span-1">
                    <span className="font-mono text-sky-300">{source_id}</span>
                    <span className="mt-1 block text-xs text-slate-300">
                      {mode === "error" ? "Primary fit error" : passed ? "Primary passed" : "Primary rejected"}
                      {result.status === "error" ? " · RV search error" : null}
                    </span>
                  </span>
                  <span>
                    <span className="block text-xs text-slate-300 sm:hidden">Best (d)</span>
                    {fmtNum(result.modes?.[0]?.period_days, 4)}
                  </span>
                  <span>
                    <span className="block text-xs text-slate-300 sm:hidden">Next (d)</span>
                    {fmtNum(result.modes?.[1]?.period_days, 4)}
                  </span>
                  <span>
                    <span className="block text-xs text-slate-300 sm:hidden">ΔBIC</span>
                    {fmtNum(gap)}
                  </span>
                </span>
              </summary>
              <div className="pb-5 sm:pl-4">
                <RVModeComparison result={result} />
                {passed ? (
                  <Link href={`/star/${source_id}`} className="mt-3 inline-block text-sky-300 underline underline-offset-4">
                    View primary fit
                  </Link>
                ) : null}
              </div>
            </details>
          ))}
        </>
      ) : (
        <p className="mt-6 border-t border-slate-700 pt-5 text-sm text-slate-300">
          This catalog contains no radial-velocity rankings.
        </p>
      )}
    </main>
  );
}
