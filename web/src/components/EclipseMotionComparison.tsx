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
  const excluded =
    result.reason === "no_epoch_astrometry"
      ? "Epoch astrometry is unavailable for this comparison."
      : "No cached eclipse light-curve model is available. Eclipse motion has not been tested.";

  return (
    <section
      id="eclipse-motion"
      className="space-y-3 border-t border-zinc-200 pt-6"
    >
      <h2 className="text-base font-semibold tracking-tight text-zinc-950">
        Eclipse motion
      </h2>
      {result.status === "excluded" ? (
        <p className="text-sm leading-6 text-zinc-600">{excluded}</p>
      ) : (
        <>
          <p className="max-w-3xl text-sm leading-6 text-zinc-600">
            Fits use a fixed Gaia light curve. Each time block is predicted from
            fits to the other blocks. This checks prediction within one source;
            the light curve is not independent confirmation.
          </p>
          {result.status === "error" ? (
            <p className="text-sm text-red-700">
              {rows.length
                ? "Some comparisons failed. Partial results remain visible."
                : "The comparison could not be completed."}{" "}
              A missing value is not a passing check.
            </p>
          ) : null}
          {rows.length ? (
            <div className="overflow-x-auto rounded-md border border-zinc-200">
              <table className="w-full border-collapse text-left text-xs tnum">
                <caption className="sr-only">
                  Eclipse-motion models and withheld-epoch prediction errors
                </caption>
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                    <th scope="col" className="px-3.5 py-2.5 font-medium">
                      Model
                    </th>
                    <th
                      scope="col"
                      className="px-3.5 py-2.5 text-right font-medium"
                    >
                      Held-out RMS (mas)
                    </th>
                    <th
                      scope="col"
                      className="px-3.5 py-2.5 text-right font-medium"
                    >
                      Fit ΔBIC
                    </th>
                    <th
                      scope="col"
                      className="px-3.5 py-2.5 text-right font-medium"
                    >
                      Completed blocks
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 bg-white">
                  {rows.map(([name, row]) => {
                    const delta =
                      typeof orbitBic === "number" &&
                      typeof row.all?.bic === "number"
                        ? orbitBic - row.all.bic
                        : null;
                    const complete = row.folds.filter(
                      (fold) => fold.status === "scored"
                    ).length;
                    return (
                      <tr key={name} className="hover:bg-zinc-50/70">
                        <th
                          scope="row"
                          className="px-3.5 py-2.5 font-medium text-zinc-900"
                        >
                          {MODEL_LABELS[name] ?? name}
                          {row.all?.active_bounds?.length ? (
                            <span className="block text-[11px] font-normal text-amber-800">
                              Fit reaches a parameter bound
                            </span>
                          ) : null}
                        </th>
                        <td className="px-3.5 py-2.5 text-right text-zinc-900">
                          {typeof row.pooled_rms_mas === "number"
                            ? row.pooled_rms_mas.toFixed(4)
                            : "Unavailable"}
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-zinc-700">
                          {delta === null ? "Unavailable" : delta.toFixed(1)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-zinc-600">
                          {complete}/{result.n_folds ?? "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
          {rows.length ? (
            <p className="max-w-3xl text-xs leading-5 text-zinc-500">
              Lower held-out RMS is better. Positive ΔBIC favors the fitted
              model over an orbit alone on all epochs. The search has no
              calibrated promotion threshold and does not identify individual
              stars.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
