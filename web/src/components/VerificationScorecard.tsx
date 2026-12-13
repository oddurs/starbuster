import type { VerificationReport } from "@/lib/types";
import { fmtNum } from "@/lib/format";
import {
  Badge,
  Callout,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableRow,
  SectionHeader,
  formatStatusLabel,
  verificationTone,
} from "@/components/ui";

interface VerificationScorecardProps {
  verification: VerificationReport;
}

function signedFmt(v: number | null | undefined, digits = 3): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  return `${v >= 0 ? "+" : ""}${v.toFixed(digits)}`;
}

function formatSedLabel(code: string | null | undefined): string {
  if (!code) return "Unclassified";
  const map: Record<string, string> = {
    clean_photosphere_dark_consistent: "Clean photosphere (dark-consistent)",
    clean_photosphere: "Clean photosphere",
    optical_ir_blend_excess: "Optical or IR excess",
    xray_active_binary: "X-ray active binary",
    eclipsing_binary_detected: "Eclipsing binary detected",
    uv_excess_hot_wd_candidate: "UV excess (hot WD candidate)",
    incomplete_archive_coverage: "Incomplete archive coverage",
  };
  return map[code] ?? code.replace(/_/g, " ");
}

export function VerificationScorecard({
  verification: v,
}: VerificationScorecardProps) {
  const total = v.n_tested ?? v.n_pass + v.n_warn + v.n_fail;
  const unavailable = v.n_unavailable ?? 0;
  const errors = v.n_error ?? 0;
  const dark = v.dark_exclusion ?? null;
  const nb = v.neighbor_blend ?? null;
  const nss = v.nss_status ?? null;
  const mw = v.multiwavelength ?? null;
  const p2 = v.checks.find((c) => c.name === "scan_angle_psf") ?? null;
  const p9 = v.checks.find((c) => c.name === "rv_astro_consistency") ?? null;
  const p10 = v.checks.find((c) => c.name === "cmd_and_degeneracy") ?? null;
  const p2m = (p2?.metrics ?? {}) as Record<string, unknown>;
  const p9m = (p9?.metrics ?? {}) as Record<string, unknown>;
  const p10m = (p10?.metrics ?? {}) as Record<string, unknown>;
  const numOrNull = (val: unknown): number | null =>
    typeof val === "number" && Number.isFinite(val) ? val : null;

  return (
    <section
      id="evidence-checks"
      aria-label="Evidence checks"
      className="space-y-5 border-t border-zinc-200 pt-6"
    >
      <SectionHeader
        as="h2"
        title="Ten-pillar evidence checks"
        description="Independent tests for scan-law aliasing, scan-angle PSF harmonics, odd/even cross-validation, residual structure, luminosity dilution, Gaia neighbors, LOTO/ESS convergence, multi-wavelength SEDs, RV consistency, and CMD parallax degeneracy."
        actions={
          <div className="flex flex-wrap items-center gap-2 text-xs tnum">
            <Badge tone={verificationTone(v.overall_status)} size="md">
              {formatStatusLabel(v.overall_status)}
            </Badge>
            <span className="text-zinc-600">
              {v.n_pass}/{total} passed
              {v.n_warn > 0 ? ` · ${v.n_warn} warn` : ""}
              {v.n_fail > 0 ? ` · ${v.n_fail} fail` : ""}
              {unavailable > 0 ? ` · ${unavailable} unavailable` : ""}
              {errors > 0 ? ` · ${errors} error` : ""}
            </span>
          </div>
        }
      />

      {unavailable > 0 ? (
        <Callout tone="neutral">
          {unavailable === 1
            ? "1 check is marked Unavailable"
            : `${unavailable} checks are marked Unavailable`}{" "}
          because required archival data (such as a Gaia DR4 SB1 solution or
          external multi-wavelength match) is absent. Unavailable checks are
          tracked separately from Fail and never count as Pass.
        </Callout>
      ) : null}

      {/* Main Checks Table */}
      <DataTable
        caption="Ten-pillar verification checks, measured diagnostics, and pass thresholds"
        minWidthClassName="min-w-[700px]"
        className="text-xs tnum"
      >
        <DataTableHead>
          <tr>
            <DataTableHeaderCell>Check</DataTableHeaderCell>
            <DataTableHeaderCell>Status</DataTableHeaderCell>
            <DataTableHeaderCell>Measured</DataTableHeaderCell>
            <DataTableHeaderCell>Threshold</DataTableHeaderCell>
            <DataTableHeaderCell>Detail</DataTableHeaderCell>
          </tr>
        </DataTableHead>
        <DataTableBody>
          {v.checks.map((c) => (
            <DataTableRow key={c.name} interactive>
              <DataTableCell nowrap className="font-medium text-zinc-900">
                {c.label}
              </DataTableCell>
              <DataTableCell nowrap>
                <Badge tone={verificationTone(c.status)}>
                  {formatStatusLabel(c.status)}
                </Badge>
              </DataTableCell>
              <DataTableCell nowrap className="text-zinc-900">
                {c.value}
              </DataTableCell>
              <DataTableCell nowrap>
                <span className="text-zinc-500">{c.threshold}</span>
              </DataTableCell>
              <DataTableCell muted>{c.detail}</DataTableCell>
            </DataTableRow>
          ))}
        </DataTableBody>
      </DataTable>

      {/* Supporting Diagnostics */}
      <div className="grid grid-cols-1 gap-8 pt-2 md:grid-cols-3">
        {/* Dark-companion exclusion */}
        <div>
          <h3 className="text-xs font-semibold text-zinc-950">
            Dark-companion dilution
          </h3>
          {dark ? (
            <dl className="mt-2 divide-y divide-zinc-200 text-xs tnum">
              <div className="flex justify-between gap-2 py-1.5">
                <dt className="text-zinc-500">Single MS exclusion</dt>
                <dd className="font-medium text-zinc-900">
                  {signedFmt(dark.dark_sigma_single, 1)}σ
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1.5">
                <dt className="text-zinc-500">Inner binary MS exclusion</dt>
                <dd className="font-medium text-zinc-900">
                  {signedFmt(dark.dark_sigma_binary, 1)}σ
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1.5">
                <dt className="text-zinc-500">Dilution ratio (a₀/a₁)</dt>
                <dd className="text-zinc-900">
                  {fmtNum(dark.dilution_ratio, 3)} ±{" "}
                  {fmtNum(dark.sigma_dilution, 3)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1.5">
                <dt className="text-zinc-500">Expected (1× / 2× MS)</dt>
                <dd className="text-zinc-700">
                  {fmtNum(dark.expected_dil_single_ms, 2)} /{" "}
                  {fmtNum(dark.expected_dil_binary_ms, 2)} (q=
                  {fmtNum(dark.mass_ratio_q, 2)})
                </dd>
              </div>
            </dl>
          ) : (
            <p className="mt-2 text-xs leading-5 text-zinc-500">
              Requires a Gaia DR4 SB1 spectroscopic mass function and primary
              mass prior. Unavailable for orbits without SB1 dilution data.
            </p>
          )}
        </div>

        {/* Gaia 10" neighbor cone & NSS status */}
        <div>
          <h3 className="text-xs font-semibold text-zinc-950">
            Gaia {nb?.radius_arcsec ?? 10}&quot; neighbors and DR4 NSS
          </h3>
          <dl className="mt-2 divide-y divide-zinc-200 text-xs tnum">
            <div className="flex justify-between gap-2 py-1.5">
              <dt className="text-zinc-500">Blend risk</dt>
              <dd className="font-medium text-zinc-900">
                {nb
                  ? `${nb.blend_risk} (${nb.n_neighbors} sources)`
                  : "Unavailable"}
              </dd>
            </div>
            <div className="flex justify-between gap-2 py-1.5">
              <dt className="text-zinc-500">Nearest separation / ΔG</dt>
              <dd className="text-zinc-900">
                {nb && nb.nearest_sep_arcsec !== null
                  ? `${fmtNum(nb.nearest_sep_arcsec, 2)}" / ${signedFmt(nb.nearest_delta_g, 2)} mag`
                  : 'None within 10"'}
              </dd>
            </div>
            <div className="flex justify-between gap-2 py-1.5">
              <dt className="text-zinc-500">DR4 NSS status</dt>
              <dd className="font-code text-[11px] text-zinc-900">
                {nss?.publication_status ?? "UNKNOWN"}
              </dd>
            </div>
            <div className="flex justify-between gap-2 py-1.5">
              <dt className="text-zinc-500">Matched tables</dt>
              <dd className="font-code text-right text-[11px] text-zinc-700">
                {nss && nss.nss_tables.length > 0
                  ? nss.nss_tables.join(", ")
                  : "None"}
              </dd>
            </div>
          </dl>
        </div>

        {/* Multi-wavelength SED & RV/CMD summary */}
        <div>
          <h3 className="text-xs font-semibold text-zinc-950">
            Multi-wavelength, RV, and CMD checks
          </h3>
          <dl className="mt-2 divide-y divide-zinc-200 text-xs tnum">
            <div className="flex justify-between gap-2 py-1.5">
              <dt className="text-zinc-500">SED interpretation</dt>
              <dd className="text-right font-medium text-zinc-900">
                {formatSedLabel(mw?.sed_interpretation)}
              </dd>
            </div>
            <div className="flex justify-between gap-2 py-1.5">
              <dt className="text-zinc-500">RV ΔBIC / RMS over K₁</dt>
              <dd className="text-zinc-900">
                {numOrNull(p9m.rv_dbic_vs_const) !== null
                  ? `${fmtNum(numOrNull(p9m.rv_dbic_vs_const), 1)} / ${fmtNum(numOrNull(p9m.rv_rms_over_k1), 2)}`
                  : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2 py-1.5">
              <dt className="text-zinc-500">CMD ΔM_G / |corr(ϖ, a₀)|</dt>
              <dd className="text-zinc-900">
                {numOrNull(p10m.cmd_delta_mg) !== null
                  ? `${signedFmt(numOrNull(p10m.cmd_delta_mg), 2)} mag`
                  : "—"}
                {" / "}
                {numOrNull(p10m.corr_plx_a0) !== null
                  ? fmtNum(numOrNull(p10m.corr_plx_a0), 3)
                  : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2 py-1.5">
              <dt className="text-zinc-500">Rayleigh R_2ψ / 1-yr dist</dt>
              <dd className="text-zinc-900">
                {numOrNull(p2m.rayleigh_r2psi) !== null
                  ? fmtNum(numOrNull(p2m.rayleigh_r2psi), 3)
                  : "—"}
                {" / "}
                {numOrNull(p10m.one_year_frac) !== null
                  ? `${(numOrNull(p10m.one_year_frac)! * 100).toFixed(1)}%`
                  : "—"}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}
