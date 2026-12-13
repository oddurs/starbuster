import { fmtNum } from "@/lib/format";
import type { RVModeSearch } from "@/lib/types";
import {
  Callout,
  DataTable,
  DataTableBody,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
} from "@/components/ui";

const REASONS: Record<string, string> = {
  rv_input_changed_since_search:
    "The velocity data changed after the search. The earlier ranking is hidden.",
  rv_input_unavailable_since_search:
    "The velocity file is unavailable. The earlier ranking cannot be verified.",
  no_converged_modes: "No velocity fit converged. No periods were ranked.",
  no_epoch_rv:
    "No individual epoch radial velocities are available for this search.",
  insufficient_distinct_epochs:
    "The RV period search requires at least eight distinct velocity epochs.",
  constant_velocities:
    "All measured radial velocities are equal. No periods were ranked.",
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
    <div className="space-y-3 text-xs leading-5 text-zinc-600">
      {result.status !== "scored" || !best ? (
        <Callout
          tone={result.status === "error" ? "fail" : "neutral"}
          title={
            result.status === "error"
              ? "RV period search did not complete"
              : "RV period ranking unavailable"
          }
        >
          {REASONS[result.reason ?? ""] ??
            (result.status === "excluded"
              ? "No radial-velocity mode comparison was run for this source."
              : "The radial-velocity search failed. No period ranking is available.")}
        </Callout>
      ) : (
        <>
          <p className="max-w-3xl text-xs leading-5 text-zinc-600 tnum">
            Fitted on {result.n_rv} Gaia DR4 epoch radial velocities without
            astrometry, blend filtering, or outlier clipping.
            {config ? (
              <>
                {" "}
                Search bounds: {fmtNum(config.min_period)} to{" "}
                {fmtNum(config.max_period)} d ({config.top_k} starts).
              </>
            ) : null}
            {trials.length > 0 ? (
              <>
                {" "}
                {converged} of {trials.length} starts converged.
              </>
            ) : null}{" "}
            This bounded search can miss distant period aliases.
          </p>

          <DataTable
            caption="Distinct radial-velocity orbital fits ranked by full-likelihood BIC"
            containerClassName="max-w-3xl"
            minWidthClassName="min-w-[440px]"
            className="text-xs tnum"
          >
            <DataTableHead>
              <tr>
                <DataTableHeaderCell>Period (d)</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Eccentricity</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Jitter (km/s)</DataTableHeaderCell>
                <DataTableHeaderCell numeric>ΔBIC</DataTableHeaderCell>
              </tr>
            </DataTableHead>
            <DataTableBody>
              {modes.map((mode) => (
                <DataTableRow key={mode.trial_index} interactive>
                  <th
                    scope="row"
                    className="px-3 py-2 text-left align-top font-medium text-zinc-900"
                  >
                    {fmtNum(mode.period_days, 4)}
                    {mode.active_bounds.length > 0 ? (
                      <span className="mt-0.5 block text-[11px] font-normal text-amber-900">
                        {mode.active_bounds.join(", ")} at parameter bound
                      </span>
                    ) : null}
                  </th>
                  <DataTableNumericCell muted>
                    {fmtNum(mode.eccentricity, 3)}
                  </DataTableNumericCell>
                  <DataTableNumericCell muted>
                    {fmtNum(mode.jitter_kms, 3)}
                  </DataTableNumericCell>
                  <DataTableNumericCell className="font-medium text-zinc-950">
                    {fmtNum(mode.delta_bic)}
                  </DataTableNumericCell>
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>

          <p className="max-w-3xl text-xs leading-5 text-zinc-500 tnum">
            ΔBIC subtracts the best retained orbit&apos;s BIC from each
            full-likelihood BIC; lower is better. Constant-velocity ΔBIC:{" "}
            {fmtNum(best.dbic_vs_const)}. Each fit estimates extra velocity
            jitter and does not assign posterior probabilities across competing
            periods.
          </p>

          {modes.length > 1 && largestGap ? (
            <p className="max-w-3xl text-xs leading-5 text-zinc-700 tnum">
              Maximum predicted separation between the two leading periods on
              the sampled grid occurs at day {fmtNum(largestGap.t_days, 3)} from
              J2017.5 (TCB): {fmtNum(largestGap.rv_kms[0])} vs{" "}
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
