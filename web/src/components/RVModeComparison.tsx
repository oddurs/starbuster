import { fmtNum } from "@/lib/format";
import type { RVModeSearch } from "@/lib/types";

const reasons: Record<string, string> = {
  rv_input_changed_since_search: "The velocity data changed after the search. The old ranking is hidden.",
  rv_input_unavailable_since_search: "The velocity file is unavailable. The old ranking cannot be checked.",
  no_converged_modes: "No velocity fit converged. No periods were ranked.",
  no_epoch_rv: "No individual radial velocities are available for this search.",
  insufficient_distinct_epochs: "The search needs at least eight distinct velocity epochs.",
  constant_velocities: "All measured velocities are equal. No periods were ranked.",
};

export function RVModeComparison({ result }: { result: RVModeSearch }) {
  const { config, modes = [], trials = [], predictions = [] } = result;
  const converged = trials.filter((trial) => trial.status === "converged").length;
  const best = modes[0];
  const largestGap = predictions.reduce<(typeof predictions)[number] | null>(
    (largest, point) =>
      point.top_two_gap_kms !== null &&
      point.top_two_gap_kms > (largest?.top_two_gap_kms ?? 0)
        ? point
        : largest,
    null
  );

  return (
    <div className="text-sm leading-relaxed text-slate-300">
      {result.status !== "scored" || !best ? (
        <p className="mt-2">
          {reasons[result.reason ?? ""] ?? (result.status === "excluded"
            ? "No velocity comparison was run for this source."
            : "The velocity search failed. No period ranking is available.")}
        </p>
      ) : (
        <>
          <p className="mt-2 max-w-3xl">
            The search used {result.n_rv} radial velocities without astrometry. It applied no blend filter or outlier clipping.
            {config ? (
              <> The search covered {fmtNum(config.min_period)} to {fmtNum(config.max_period)} days
                with a limit of {config.top_k} starting fits.</>
            ) : null}
            {trials.length > 0 ? <> {converged} of {trials.length} fits converged.</> : null}
            {" "}This limited search can miss aliases.
          </p>
          <div className="mt-4 max-w-3xl overflow-x-auto">
            <table className="w-full text-right text-sm tabular-nums">
              <caption className="sr-only">
                Distinct velocity fits ranked by full-likelihood BIC
              </caption>
              <thead className="border-b border-slate-700">
                <tr>
                  <th scope="col" className="py-2 pr-2 text-left font-medium">Period (d)</th>
                  <th scope="col" className="px-1 py-2 font-medium">Eccentricity</th>
                  <th scope="col" className="px-1 py-2 font-medium">Jitter (km/s)</th>
                  <th scope="col" className="py-2 pl-2 font-medium">ΔBIC</th>
                </tr>
              </thead>
              <tbody>
                {modes.map((mode) => (
                  <tr key={mode.trial_index} className="border-b border-slate-800 text-slate-200">
                    <th scope="row" className="py-2 pr-2 text-left font-normal">
                      {fmtNum(mode.period_days, 4)}
                      {mode.active_bounds.length > 0 ? (
                        <span className="block text-xs text-slate-300">{mode.active_bounds.join(", ")} at limit</span>
                      ) : null}
                    </th>
                    <td className="px-1 py-2">{fmtNum(mode.eccentricity, 3)}</td>
                    <td className="px-1 py-2">{fmtNum(mode.jitter_kms, 3)}</td>
                    <td className="py-2 pl-2">{fmtNum(mode.delta_bic)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 max-w-3xl">
            ΔBIC subtracts the best retained orbit’s BIC from each full-likelihood BIC.
            Lower is better. The constant-velocity model has ΔBIC {fmtNum(best.dbic_vs_const)}.
            Each fit estimates extra velocity scatter (jitter). The ranking does not
            give probabilities for competing periods.
          </p>
          {modes.length > 1 && largestGap ? (
            <p className="mt-3 max-w-3xl">
              The two leading fits differ most on the sampled grid at day{" "}
              {fmtNum(largestGap.t_days, 3)} from J2017.5 (TCB). They predict{" "}
              {fmtNum(largestGap.rv_kms[0])} and {fmtNum(largestGap.rv_kms[1])} km/s.
              The {fmtNum(largestGap.top_two_gap_kms)} km/s gap compares fitted curves
              and excludes prediction uncertainty.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
