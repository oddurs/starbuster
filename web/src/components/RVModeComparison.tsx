import { fmtNum } from "@/lib/format";
import type { RVModeSearch } from "@/lib/types";

const REASONS: Record<string, string> = {
  rv_input_changed_since_search:
    "The velocity data changed after the search. The old ranking is hidden.",
  rv_input_unavailable_since_search:
    "The velocity file is unavailable. The old ranking cannot be checked.",
  no_converged_modes: "No velocity fit converged. No periods were ranked.",
  no_epoch_rv: "No individual radial velocities are available for this search.",
  insufficient_distinct_epochs:
    "The search needs at least eight distinct velocity epochs.",
  constant_velocities:
    "All measured velocities are equal. No periods were ranked.",
};

export function RVModeComparison({ result }: { result: RVModeSearch }) {
  const { config, modes = [], trials = [], predictions = [] } = result;
  const converged = trials.filter(
    (trial) => trial.status === "converged"
  ).length;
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
    <div className="space-y-3 text-sm leading-6 text-zinc-600">
      {result.status !== "scored" || !best ? (
        <p>
          {REASONS[result.reason ?? ""] ??
            (result.status === "excluded"
              ? "No velocity comparison was run for this source."
              : "The velocity search failed. No period ranking is available.")}
        </p>
      ) : (
        <>
          <p className="max-w-3xl text-xs leading-5 text-zinc-600 tnum">
            The search used {result.n_rv} radial velocities without astrometry
            and applied no blend filter or outlier clipping.
            {config ? (
              <>
                {" "}
                Bounds: {fmtNum(config.min_period)} to{" "}
                {fmtNum(config.max_period)} days, limit {config.top_k} starts.
              </>
            ) : null}
            {trials.length > 0 ? (
              <>
                {" "}
                {converged} of {trials.length} fits converged.
              </>
            ) : null}{" "}
            This limited search can miss aliases.
          </p>

          <div className="max-w-3xl overflow-x-auto rounded-md border border-zinc-200">
            <table className="w-full border-collapse text-right text-xs tnum">
              <caption className="sr-only">
                Distinct velocity fits ranked by full-likelihood BIC
              </caption>
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                  <th scope="col" className="px-3.5 py-2 text-left font-medium">
                    Period (d)
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Eccentricity
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Jitter (km/s)
                  </th>
                  <th scope="col" className="px-3.5 py-2 font-medium">
                    ΔBIC
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 bg-white">
                {modes.map((mode) => (
                  <tr key={mode.trial_index} className="hover:bg-zinc-50/70">
                    <th
                      scope="row"
                      className="px-3.5 py-2 text-left font-medium text-zinc-900"
                    >
                      {fmtNum(mode.period_days, 4)}
                      {mode.active_bounds.length > 0 ? (
                        <span className="block text-[11px] font-normal text-amber-800">
                          {mode.active_bounds.join(", ")} at limit
                        </span>
                      ) : null}
                    </th>
                    <td className="px-3 py-2 text-zinc-700">
                      {fmtNum(mode.eccentricity, 3)}
                    </td>
                    <td className="px-3 py-2 text-zinc-700">
                      {fmtNum(mode.jitter_kms, 3)}
                    </td>
                    <td className="px-3.5 py-2 font-medium text-zinc-900">
                      {fmtNum(mode.delta_bic)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="max-w-3xl text-xs leading-5 text-zinc-500 tnum">
            ΔBIC subtracts the best retained orbit&apos;s BIC from each
            full-likelihood BIC; lower is better. Constant-velocity ΔBIC:{" "}
            {fmtNum(best.dbic_vs_const)}. Each fit estimates extra velocity
            jitter and does not assign probabilities across competing periods.
          </p>

          {modes.length > 1 && largestGap ? (
            <p className="max-w-3xl text-xs leading-5 text-zinc-600 tnum">
              Largest separation between the two leading fits on the sampled
              grid occurs at day {fmtNum(largestGap.t_days, 3)} from J2017.5
              (TCB): {fmtNum(largestGap.rv_kms[0])} vs{" "}
              {fmtNum(largestGap.rv_kms[1])} km/s (gap{" "}
              {fmtNum(largestGap.top_two_gap_kms)} km/s, excluding prediction
              uncertainty).
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
