import type { EclipseMotion } from "@/lib/types";
import {
  Callout,
  DataTable,
  DataTableBody,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
  GlossaryTerm,
  SectionHeader,
} from "@/components/ui";

const MODEL_LABELS: Record<string, string> = {
  orbit: "Orbit alone",
  moving: "Variable orbital light (VIMO)",
  static: "Orbit + static blend",
  drifting: "Orbit + drifting blend",
  scan: "Orbit + scan-angle bias",
};

export function EclipseMotionComparison({ result }: { result: EclipseMotion }) {
  const rows = Object.entries(result.models ?? {});
  const orbitBic = result.models?.orbit?.all?.bic;
  const excluded =
    result.reason === "no_epoch_astrometry"
      ? "Epoch astrometry is unavailable; eclipse motion was not tested."
      : "No cached eclipse light-curve model is available; eclipse motion was not tested.";

  return (
    <section
      id="eclipse-motion"
      className="space-y-4 border-t border-[var(--border-default)] pt-6"
    >
      <SectionHeader
        as="h2"
        title={
          <>
            Eclipse motion (<GlossaryTerm term="vimo" />) comparison
          </>
        }
        description="Chronological time-block cross-validation comparing an orbit-only model against eclipse-coupled photocentre shifts, static or drifting blends, and scan-angle bias."
      />

      {result.status === "excluded" ? (
        <p className="text-xs leading-5 text-[var(--ink-muted)]">{excluded}</p>
      ) : (
        <>
          <p className="max-w-3xl text-xs leading-5 text-[var(--ink-secondary)]">
            Fits use a fixed geometric Gaia light curve. Each time block is
            predicted from fits to the remaining blocks. This checks internal
            predictive skill within one source; the light curve is not
            independent confirmation.
          </p>

          {result.status === "error" ? (
            <Callout tone="fail" title="Incomplete eclipse-motion comparison">
              {rows.length
                ? "One or more model comparisons failed; partial results remain visible below."
                : "The eclipse-motion comparison could not be completed."}{" "}
              A missing value is not a passing check.
            </Callout>
          ) : null}

          {rows.length > 0 ? (
            <DataTable
              caption="Eclipse-motion models and withheld-epoch prediction errors"
              minWidthClassName="min-w-[540px]"
              className="text-xs tnum"
            >
              <DataTableHead>
                <tr>
                  <DataTableHeaderCell>Model</DataTableHeaderCell>
                  <DataTableHeaderCell numeric>
                    Held-out RMS (mas)
                  </DataTableHeaderCell>
                  <DataTableHeaderCell numeric>Fit ΔBIC</DataTableHeaderCell>
                  <DataTableHeaderCell numeric>
                    Completed blocks
                  </DataTableHeaderCell>
                </tr>
              </DataTableHead>
              <DataTableBody>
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
                    <DataTableRow key={name} interactive>
                      <th
                        scope="row"
                        className="px-3 py-2.5 text-left align-top font-medium text-[var(--ink-primary)]"
                      >
                        {MODEL_LABELS[name] ?? name}
                        {row.all?.active_bounds?.length ? (
                          <span className="mt-0.5 block text-[11px] font-normal text-[var(--tone-warn-ink)]">
                            Fit reaches a parameter bound
                          </span>
                        ) : null}
                      </th>
                      <DataTableNumericCell>
                        {typeof row.pooled_rms_mas === "number"
                          ? row.pooled_rms_mas.toFixed(4)
                          : "Unavailable"}
                      </DataTableNumericCell>
                      <DataTableNumericCell muted>
                        {delta === null ? "Unavailable" : delta.toFixed(1)}
                      </DataTableNumericCell>
                      <DataTableNumericCell muted>
                        {complete}/{result.n_folds ?? "—"}
                      </DataTableNumericCell>
                    </DataTableRow>
                  );
                })}
              </DataTableBody>
            </DataTable>
          ) : null}

          {rows.length > 0 ? (
            <p className="max-w-3xl text-xs leading-5 text-[var(--ink-muted)]">
              Lower held-out RMS indicates better out-of-sample prediction.
              Positive ΔBIC favors the listed model over an orbit alone across
              all epochs. This diagnostic has no calibrated promotion threshold
              and does not identify individual companion stars.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
