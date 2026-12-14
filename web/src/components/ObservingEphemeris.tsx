import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { Discovery } from "@/lib/types";
import {
  ASTROMETRIC_DEGENERACY_NOTE,
  GAIA_DR4_EPOCH_BJD,
  PHOTOCENTER_K1_NOTE,
  computeObservingEphemeris,
  type EphemerisWindow,
} from "@/lib/ephemeris";
import { fmtNum } from "@/lib/format";
import {
  Badge,
  ButtonLink,
  Callout,
  CopyButton,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
  SectionHeader,
} from "@/components/ui";

export interface ObservingEphemerisProps {
  discovery: Discovery;
  referenceBjd: number;
}

function formatDaysAhead(days: number): string {
  if (!Number.isFinite(days)) return "";
  if (days < 0.05) return "Today";
  if (days < 1) return `In ${Math.max(1, Math.round(days * 24))} h`;
  if (days < 10) return `In ${days.toFixed(1)} d`;
  return `In ${Math.round(days)} d`;
}

export function ObservingEphemeris({
  discovery,
  referenceBjd,
}: ObservingEphemerisProps) {
  const ephem = computeObservingEphemeris(discovery, referenceBjd);

  if (!ephem.isValid || !ephem.nextPeriastron || !ephem.nextQuadratures) {
    return null;
  }

  const windows: EphemerisWindow[] = [
    ephem.nextPeriastron,
    ephem.nextQuadratures[0],
    ephem.nextQuadratures[1],
  ];

  const rv = ephem.rvAmplitude;
  const hostG =
    discovery.stellar_params?.phot_g_mean_mag ??
    discovery.metadata.phot_g_mean_mag;
  const hostBpRp =
    discovery.stellar_params?.bp_rp ?? discovery.metadata.bp_rp;
  const periodDays = discovery.period;

  return (
    <section
      id="observing-ephemeris"
      aria-label="Observing ephemeris"
      className="space-y-4 border-t border-[var(--border-default)] pt-6"
    >
      <SectionHeader
        as="h2"
        title="Observing ephemeris"
        description={`Upcoming periastron and quadrature windows propagated from Gaia DR4 J2017.5 (BJD ${GAIA_DR4_EPOCH_BJD.toFixed(3)}) relative to ${ephem.referenceUtc}.`}
        actions={
          <ButtonLink href="/planner" variant="secondary" size="sm">
            <span>Follow-up planner</span>
            <ArrowUpRight
              aria-hidden="true"
              className="h-3.5 w-3.5 text-[var(--ink-muted)]"
            />
          </ButtonLink>
        }
      />

      {/* Pointing coordinates, brightness, and velocity swing */}
      <dl className="grid grid-cols-1 gap-4 border-b border-[var(--border-default)] pb-4 sm:grid-cols-3 tnum">
        <div className="min-w-0">
          <dt className="text-xs font-medium text-[var(--ink-muted)]">
            ICRS coordinates (sexagesimal)
          </dt>
          <dd className="mt-1 flex flex-wrap items-center gap-2">
            <code className="font-code text-xs font-medium text-[var(--ink-primary)]">
              {ephem.raSexagesimal} {ephem.decSexagesimal}
            </code>
            {ephem.coordinatesCopyText ? (
              <CopyButton
                text={ephem.coordinatesCopyText}
                label="Copy"
                copiedLabel="Copied"
                ariaLabel={`Copy sexagesimal coordinates ${ephem.coordinatesCopyText}`}
                size="sm"
                variant="secondary"
                className="no-print h-6 px-2 text-[11px]"
              />
            ) : null}
          </dd>
          {ephem.observatory ? (
            <dd className="mt-1 text-xs text-[var(--ink-muted)]">
              {ephem.observatory.hemisphere} sky · {ephem.observatory.label}
            </dd>
          ) : null}
        </div>

        <div className="min-w-0">
          <dt className="text-xs font-medium text-[var(--ink-muted)]">
            Optical brightness
          </dt>
          <dd className="mt-1 text-base font-semibold text-[var(--ink-primary)]">
            G = {fmtNum(hostG, 2)} mag
          </dd>
          <dd className="mt-1 text-xs text-[var(--ink-muted)]">
            Gaia mean G-band
            {typeof hostBpRp === "number" && Number.isFinite(hostBpRp)
              ? ` · BP − RP = ${fmtNum(hostBpRp, 2)}`
              : ""}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-xs font-medium text-[var(--ink-muted)]">
            Peak-to-peak RV swing (2·K₁)
          </dt>
          <dd className="mt-1 flex flex-wrap items-baseline gap-1.5 text-base font-semibold text-[var(--ink-primary)]">
            <span>
              {rv.peakToPeakKms !== null
                ? `${rv.isPredictedFromPhotocenter ? "≥ " : ""}${rv.peakToPeakKms.toFixed(2)} km/s`
                : "—"}
            </span>
            {rv.isPredictedFromPhotocenter ? (
              <Badge tone="neutral">Photocenter</Badge>
            ) : (
              <Badge tone="accent">Fitted RV</Badge>
            )}
          </dd>
          <dd className="mt-1 text-xs text-[var(--ink-muted)]">
            {rv.k1Kms !== null
              ? rv.isPredictedFromPhotocenter
                ? `Predicted K₁ ≥ ${rv.k1Kms.toFixed(2)} km/s (lower bound)`
                : `Fitted K₁ = ${rv.k1Kms.toFixed(2)} km/s${
                    rv.gammaKms !== null
                      ? ` · γ = ${rv.gammaKms.toFixed(1)} km/s`
                      : ""
                  }`
              : "RV amplitude unavailable"}
          </dd>
        </div>
      </dl>

      {/* Mobile 390px stacked window list */}
      <ul
        aria-label="Upcoming observing windows"
        className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)] bg-[var(--bg-canvas)] text-xs tnum md:hidden"
      >
        {windows.map((win) => {
          const wideUncertainty =
            win.sigmaDays !== null &&
            periodDays > 0 &&
            win.sigmaDays > 0.1 * periodDays;
          return (
            <li key={`${win.kind}-${win.cycleCount}`} className="py-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-[var(--ink-primary)]">
                  {win.label}
                </span>
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {formatDaysAhead(win.daysFromReference)}
                </span>
              </div>
              <div className="mt-1 font-medium text-[var(--ink-primary)]">
                {win.utc}
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-[var(--ink-secondary)]">
                <div>
                  <span className="text-[var(--ink-muted)]">BJD: </span>
                  {win.bjd.toFixed(4)}
                </div>
                <div>
                  <span className="text-[var(--ink-muted)]">Uncertainty: </span>
                  <span
                    className={
                      wideUncertainty
                        ? "font-medium text-[var(--tone-warn-ink)]"
                        : undefined
                    }
                  >
                    {win.sigmaLabel}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--ink-muted)]">Cycle: </span>n ={" "}
                  {win.cycleCount}
                </div>
                <div>
                  <span className="text-[var(--ink-muted)]">True anomaly: </span>
                  ν = {win.trueAnomalyDeg.toFixed(1)}°
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Desktop fixed-layout ephemeris table */}
      <div className="hidden md:block">
        <DataTable
          caption="Upcoming periastron and quadrature windows for spectroscopic follow-up"
          minWidthClassName="min-w-[680px]"
          className="table-fixed text-xs tnum"
        >
          <DataTableHead>
            <tr>
              <DataTableHeaderCell className="w-[24%]">
                Event window
              </DataTableHeaderCell>
              <DataTableHeaderCell className="w-[27%]">
                UTC epoch
              </DataTableHeaderCell>
              <DataTableHeaderCell numeric className="w-[18%]">
                BJD
              </DataTableHeaderCell>
              <DataTableHeaderCell numeric className="w-[17%]">
                Epoch σ_t
              </DataTableHeaderCell>
              <DataTableHeaderCell numeric className="w-[14%]">
                Cycle (n)
              </DataTableHeaderCell>
            </tr>
          </DataTableHead>
          <DataTableBody>
            {windows.map((win) => {
              const wideUncertainty =
                win.sigmaDays !== null &&
                periodDays > 0 &&
                win.sigmaDays > 0.1 * periodDays;
              return (
                <DataTableRow key={`${win.kind}-${win.cycleCount}`}>
                  <DataTableCell>
                    <div className="font-medium text-[var(--ink-primary)]">
                      {win.label}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                      ν = {win.trueAnomalyDeg.toFixed(1)}° · M ={" "}
                      {win.meanAnomalyDeg.toFixed(1)}°
                    </div>
                  </DataTableCell>
                  <DataTableCell>
                    <div className="font-medium text-[var(--ink-primary)]">
                      {win.utc}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                      {formatDaysAhead(win.daysFromReference)}
                    </div>
                  </DataTableCell>
                  <DataTableNumericCell muted>
                    {win.bjd.toFixed(4)}
                  </DataTableNumericCell>
                  <DataTableNumericCell>
                    <span
                      className={
                        wideUncertainty
                          ? "font-medium text-[var(--tone-warn-ink)]"
                          : "text-[var(--ink-secondary)]"
                      }
                    >
                      {win.sigmaLabel}
                    </span>
                    {wideUncertainty ? (
                      <div className="mt-0.5 text-[11px] text-[var(--tone-warn-ink)]">
                        &gt;10% phase drift
                      </div>
                    ) : null}
                  </DataTableNumericCell>
                  <DataTableNumericCell muted>
                    n = {win.cycleCount}
                  </DataTableNumericCell>
                </DataTableRow>
              );
            })}
          </DataTableBody>
        </DataTable>
      </div>

      {/* Explicit astrometry-only physics caveats or concise propagation note */}
      {ephem.hasOmegaDegeneracy ? (
        <Callout tone="neutral" title="Astrometry-only ephemeris caveats">
          <p>
            {ASTROMETRIC_DEGENERACY_NOTE}. {PHOTOCENTER_K1_NOTE}
            {discovery.mode === "triple"
              ? " The outer acceleration term in this hierarchical triple fit also adds a secular radial-velocity trend."
              : ""}{" "}
            Compare all targets and download telescope-ready starlists in the{" "}
            <Link href="/planner" className="editorial-link">
              follow-up target planner
            </Link>
            .
          </p>
        </Callout>
      ) : (
        <p className="text-xs leading-5 text-[var(--ink-muted)] tnum">
          Propagated from T_p = BJD {ephem.tpBjd.toFixed(4)} (J2017.5 +{" "}
          {fmtNum(discovery.t_periastron, 2)} d) with linear error propagation
          σ_t = √(σ_Tp² + (n·σ_P)²). Quadrature windows guide radial-velocity
          follow-up scheduling and do not constitute confirmation; inspect all
          48 targets in the{" "}
          <Link href="/planner" className="editorial-link">
            follow-up planner
          </Link>
          .
        </p>
      )}
    </section>
  );
}
