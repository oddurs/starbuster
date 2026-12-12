import type { EclipseMotion } from "@/lib/types";

const MODEL_LABELS: Record<string, string> = {
  orbit: "Orbit alone",
  moving: "Variable orbital light",
  static: "Orbit + static blend",
  drifting: "Orbit + drifting blend",
  scan: "Orbit + scan-angle bias",
};

export function EclipseMotionComparison({ result }: { result: EclipseMotion }) {
  const rows = Object.entries(result.models ?? {});
  const orbitBic = result.models?.orbit?.all?.bic;
  const excluded = result.reason === "no_epoch_astrometry"
    ? "Epoch astrometry is unavailable for this comparison."
    : "No cached eclipse light-curve model is available. Eclipse motion has not been tested.";

  return (
    <section id="eclipse-motion" className="mb-6 border-t border-slate-700 py-5">
      <h2 className="text-lg font-semibold text-slate-100">Eclipse motion</h2>
      {result.status === "excluded" ? (
        <p className="mt-2 text-sm text-slate-300">{excluded}</p>
      ) : (
        <>
          <p className="mt-2 max-w-3xl text-sm text-slate-300">
            Fits use a fixed Gaia light curve. Each time block is predicted from fits to the other blocks.
            This checks prediction within one source; the light curve is not independent confirmation.
          </p>
          {result.status === "error" ? (
            <p className="mt-2 text-sm text-slate-300">
              {rows.length ? "Some comparisons failed. Partial results remain visible." : "The comparison could not be completed."}
              {" "}A missing value is not a passing check.
            </p>
          ) : null}
          {rows.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <caption className="sr-only">Eclipse-motion models and withheld-epoch prediction errors</caption>
                <thead className="border-b border-slate-700 text-slate-300">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">Model</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Held-out RMS (mas)</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Fit ΔBIC</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Completed blocks</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([name, row]) => {
                    const delta = typeof orbitBic === "number" && typeof row.all?.bic === "number"
                      ? orbitBic - row.all.bic : null;
                    const complete = row.folds.filter((fold) => fold.status === "scored").length;
                    return (
                      <tr key={name} className="border-b border-slate-800 text-slate-200">
                        <th scope="row" className="px-3 py-3 font-normal">
                          {MODEL_LABELS[name] ?? name}
                          {row.all?.active_bounds?.length ? <span className="block text-xs text-slate-300">Fit reaches a parameter bound</span> : null}
                        </th>
                        <td className="px-3 py-3 text-right">{typeof row.pooled_rms_mas === "number" ? row.pooled_rms_mas.toFixed(4) : "Unavailable"}</td>
                        <td className="px-3 py-3 text-right">{delta === null ? "Unavailable" : delta.toFixed(1)}</td>
                        <td className="px-3 py-3 text-right">{complete}/{result.n_folds ?? "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
          {rows.length ? <p className="mt-3 max-w-3xl text-sm text-slate-300">
            Lower held-out RMS is better. Positive ΔBIC favors the fitted model over an orbit alone on all epochs.
            The search has no calibrated promotion threshold and does not identify the individual stars.
          </p> : null}
        </>
      )}
    </section>
  );
}
