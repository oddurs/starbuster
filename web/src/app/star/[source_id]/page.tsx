import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { getLiveDiscoveryById } from "@/lib/results";
import { findDraftForSourceId } from "@/lib/documents";
import type { Discovery, PosteriorInterval } from "@/lib/types";
import {
  extractSb1Diagnostics,
  fmtAliasDbic,
  fmtMass,
  fmtMassFunction,
  fmtNum,
  fmtValErr,
  formatClassification,
  formatMode,
  formatNssBadge,
  formatSimbadBadge,
  getSimbadUrl,
} from "@/lib/format";
import { CorrelationHeatmap } from "@/components/CorrelationHeatmap";
import { StarCitationTools } from "@/components/StarCitationTools";
import { StarNameEditor } from "@/components/StarNameEditor";
import { VerificationScorecard } from "@/components/VerificationScorecard";
import { EclipseMotionComparison } from "@/components/EclipseMotionComparison";
import { RVModeComparison } from "@/components/RVModeComparison";
import {
  StatusPill,
  formatStatusLabel,
  formatTierLabel,
  verificationTone,
} from "@/components/StatusPill";

export const dynamic = "force-dynamic";

interface ResolvedInterval {
  median: number;
  plus: number;
  minus: number;
}

function getPosteriorInterval(
  d: Discovery,
  keys: string[]
): ResolvedInterval | null {
  const post = d.posterior;
  if (!post || typeof post !== "object") return null;
  const map = (post.quantiles ??
    post.intervals ??
    post.percentiles ??
    null) as Record<string, PosteriorInterval> | null;
  if (!map) return null;

  for (const key of keys) {
    const entry = map[key];
    if (!entry || typeof entry !== "object") continue;
    const med =
      typeof entry.p50 === "number"
        ? entry.p50
        : typeof entry.median === "number"
          ? entry.median
          : typeof entry.q50 === "number"
            ? entry.q50
            : null;
    if (med === null || !Number.isFinite(med)) continue;

    const plus =
      typeof entry.plus === "number"
        ? entry.plus
        : typeof entry.hi === "number"
          ? entry.hi
          : typeof entry.p84 === "number"
            ? entry.p84 - med
            : typeof entry.q84 === "number"
              ? entry.q84 - med
              : null;
    const minus =
      typeof entry.minus === "number"
        ? entry.minus
        : typeof entry.lo === "number"
          ? entry.lo
          : typeof entry.p16 === "number"
            ? med - entry.p16
            : typeof entry.q16 === "number"
              ? med - entry.q16
              : null;

    if (
      plus !== null &&
      minus !== null &&
      Number.isFinite(plus) &&
      Number.isFinite(minus)
    ) {
      return {
        median: med,
        plus: Math.abs(plus),
        minus: Math.abs(minus),
      };
    }
  }
  return null;
}

function AsymmetricValue({
  interval,
  fallback,
  digits = 2,
  unit = "",
}: {
  interval: ResolvedInterval | null;
  fallback: string;
  digits?: number;
  unit?: string;
}) {
  if (!interval) return <>{fallback}</>;
  return (
    <span className="inline-flex items-baseline gap-1 tnum">
      <span>{interval.median.toFixed(digits)}</span>
      <span className="inline-flex flex-col text-[10px] leading-[1.05] text-zinc-500">
        <span>+{interval.plus.toFixed(digits)}</span>
        <span>−{interval.minus.toFixed(digits)}</span>
      </span>
      {unit ? <span className="text-zinc-500">{unit}</span> : null}
    </span>
  );
}

function ParamRow({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-zinc-200 py-2 text-xs last:border-b-0">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="text-right font-medium text-zinc-900 tnum">{value}</dd>
    </div>
  );
}

function formatLatexTerm(
  interval: ResolvedInterval | null,
  val: number | undefined,
  err: number | undefined,
  digits: number
): string {
  if (interval) {
    return `$${interval.median.toFixed(digits)}^{+${interval.plus.toFixed(digits)}}_{-${interval.minus.toFixed(digits)}}$`;
  }
  if (typeof val === "number" && typeof err === "number") {
    return `$${val.toFixed(digits)} \\pm ${err.toFixed(digits)}$`;
  }
  if (typeof val === "number") return `$${val.toFixed(digits)}$`;
  return `\\nodata`;
}

function buildStarLatexRow(d: Discovery): string {
  const pInt = getPosteriorInterval(d, ["period", "P"]);
  const eInt = getPosteriorInterval(d, ["eccentricity", "e"]);
  const a0Int = getPosteriorInterval(d, ["semi_major_axis", "a0"]);
  const iInt = getPosteriorInterval(d, ["inclination", "i"]);
  const m2Int = getPosteriorInterval(d, ["m2", "companion_mass"]);

  const cols = [
    `Gaia DR4 ${d.source_id}`,
    d.tier,
    formatLatexTerm(pInt, d.period, d.period_error, 2),
    formatLatexTerm(eInt, d.eccentricity, d.eccentricity_error, 3),
    formatLatexTerm(a0Int, d.semi_major_axis, d.semi_major_axis_error, 3),
    formatLatexTerm(iInt, d.inclination, d.inclination_error, 1),
    formatLatexTerm(m2Int, d.m2, d.m2_error, 3),
    `$${d.dbic_vs_jerk.toFixed(1)}$`,
  ];
  return `${cols.join(" & ")} \\\\`;
}

export default async function StarDetailPage(context: {
  params: Promise<{ source_id: string }>;
}) {
  const { source_id } = await context.params;
  const d = getLiveDiscoveryById(source_id);

  if (!d) {
    notFound();
  }

  const draft = findDraftForSourceId(d.source_id);
  const simbad = formatSimbadBadge(d);
  const simbadLink = getSimbadUrl(d);
  const nss = formatNssBadge(d);
  const sb1 = extractSb1Diagnostics(d);
  const plotApiUrl = `/api/plots/${d.source_id}`;

  const pInt = getPosteriorInterval(d, ["period", "P"]);
  const eInt = getPosteriorInterval(d, ["eccentricity", "e"]);
  const a0Int = getPosteriorInterval(d, ["semi_major_axis", "a0"]);
  const iInt = getPosteriorInterval(d, ["inclination", "i"]);
  const wInt = getPosteriorInterval(d, ["arg_periastron", "omega"]);
  const WInt = getPosteriorInterval(d, ["pos_ascending_node", "Omega"]);
  const t0Int = getPosteriorInterval(d, ["t_periastron", "T0"]);
  const m2Int = getPosteriorInterval(d, ["m2", "companion_mass"]);

  const aliasLabel =
    d.mode === "rv_only" ? "Primary RV alias ΔBIC" : "Astrometric alias ΔBIC";

  const post = d.posterior ?? null;
  const corrNames =
    post?.param_names ?? post?.parameters ?? post?.names ?? [];
  const corrMatrix = post?.corr_matrix ?? post?.correlation_matrix ?? [];
  const postEss =
    typeof post?.ess === "number"
      ? post.ess
      : typeof post?.ess_min === "number"
        ? post.ess_min
        : null;
  const postMethod = post?.method ?? post?.sampler ?? null;

  const sp = d.stellar_params ?? null;
  const hostG = sp?.phot_g_mean_mag ?? d.metadata.phot_g_mean_mag;
  const hostBpRp = sp?.bp_rp ?? d.metadata.bp_rp;
  const hostTeff = sp?.teff_gspphot ?? d.metadata.teff_gspphot;
  const hostLogg = sp?.logg_gspphot ?? null;
  const hostMh = sp?.mh_gspphot ?? null;
  const hostM1 = sp?.mass_flame ?? sp?.mass_gspphot ?? d.m1 ?? d.metadata.m1;
  const hostAg = sp?.ag_gspphot ?? null;
  const hostDist = sp?.distance_gspphot ?? null;
  const hostRuwe = sp?.ruwe ?? d.metadata.ruwe;
  const hostRv = sp?.radial_velocity ?? null;
  const hostRvErr = sp?.radial_velocity_error ?? null;

  const latexRow = buildStarLatexRow(d);

  return (
    <div className="space-y-8">
      {/* Breadcrumb & Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-2 text-xs text-zinc-500"
        >
          <Link
            href="/"
            className="inline-flex items-center gap-1 font-medium text-zinc-600 hover:text-zinc-950"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Catalog</span>
          </Link>
          <span className="text-zinc-300">/</span>
          <span className="font-code text-zinc-700">
            {d.designation ?? d.source_id}
          </span>
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          {draft ? (
            <Link
              href={draft.href}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
            >
              Read research draft
            </Link>
          ) : null}
          <StarCitationTools sourceId={d.source_id} latexRow={latexRow} />
          <a
            href={simbadLink.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <span>{simbadLink.label}</span>
            <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
          </a>
          <a
            href={plotApiUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <span>Raw SVG</span>
            <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
          </a>
        </div>
      </div>

      {/* Star Header */}
      <header className="border-b border-zinc-200 pb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
          Gaia DR4{" "}
          <code className="font-code font-semibold">{d.source_id}</code>
        </h1>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {d.designation ? (
            <StatusPill tone="accent">{d.designation}</StatusPill>
          ) : null}
          <StatusPill tone="neutral">{formatTierLabel(d.tier)}</StatusPill>
          {d.verification ? (
            <StatusPill
              tone={verificationTone(d.verification.overall_status)}
            >
              Verification:{" "}
              {formatStatusLabel(d.verification.overall_status)}
            </StatusPill>
          ) : null}
        </div>

        <StarNameEditor
          sourceId={d.source_id}
          initialName={d.custom_name ?? null}
        />

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600">
          <span>{formatClassification(d.classification)}</span>
          <span>{formatMode(d.mode)}</span>
          <span className="font-code text-zinc-500">{d.niche}</span>
          <span>DR4 NSS: {nss.label}</span>
          <span>SIMBAD: {simbad.detail ?? simbad.label}</span>
          {postEss !== null ? (
            <span className="tnum">Posterior ESS {Math.round(postEss)}</span>
          ) : null}
        </div>
      </header>

      {/* Primary Orbital Key Metrics Strip */}
      <dl className="grid grid-cols-2 gap-6 border-b border-zinc-200 pb-6 sm:grid-cols-3 lg:grid-cols-6 tnum">
        <div>
          <dt className="text-xs text-zinc-500">Period</dt>
          <dd className="mt-1 text-base font-semibold text-zinc-950">
            <AsymmetricValue
              interval={pInt}
              fallback={fmtValErr(d.period, d.period_error, 2, "d")}
              digits={2}
              unit="d"
            />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Eccentricity</dt>
          <dd className="mt-1 text-base font-semibold text-zinc-950">
            <AsymmetricValue
              interval={eInt}
              fallback={fmtValErr(d.eccentricity, d.eccentricity_error, 3)}
              digits={3}
            />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Photocenter a0</dt>
          <dd className="mt-1 text-base font-semibold text-zinc-950">
            <AsymmetricValue
              interval={a0Int}
              fallback={fmtValErr(
                d.semi_major_axis,
                d.semi_major_axis_error,
                3,
                "mas"
              )}
              digits={3}
              unit="mas"
            />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Inclination</dt>
          <dd className="mt-1 text-base font-semibold text-zinc-950">
            <AsymmetricValue
              interval={iInt}
              fallback={fmtValErr(d.inclination, d.inclination_error, 1, "°")}
              digits={1}
              unit="°"
            />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Companion mass</dt>
          <dd className="mt-1 text-base font-semibold text-zinc-950">
            <AsymmetricValue
              interval={m2Int}
              fallback={
                d.m2 !== null
                  ? `${fmtMass(d.m2)}${d.m2_error ? ` ± ${fmtMass(d.m2_error)}` : ""} Msun`
                  : "—"
              }
              digits={3}
              unit="Msun"
            />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">ΔBIC vs jerk</dt>
          <dd className="mt-1 text-base font-semibold text-zinc-950">
            {fmtNum(d.dbic_vs_jerk, 1)}
          </dd>
          <dd className="mt-0.5 text-[11px] text-zinc-500">
            TUWE {fmtNum(d.tuwe_single, 1)} → {fmtNum(d.tuwe_orbit, 2)}
          </dd>
        </div>
      </dl>

      {/* Diagnostic Orbit SVG (natively light-background) */}
      <section aria-label="Diagnostic orbit plot" className="space-y-2">
        <h2 className="text-base font-semibold tracking-tight text-zinc-950">
          Orbit and residual diagnostics
        </h2>
        <div className="overflow-x-auto rounded-md border border-zinc-200 bg-white p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={plotApiUrl}
            alt={`Multi-panel diagnostic orbit plot for Gaia DR4 ${d.source_id}`}
            className="h-auto w-full min-w-[680px]"
          />
        </div>
      </section>

      {/* Detailed Parameters (Two Clean Columns) */}
      <section className="grid grid-cols-1 gap-8 border-t border-zinc-200 pt-6 lg:grid-cols-2">
        <div>
          <h2 className="mb-2 text-sm font-semibold text-zinc-950">
            Orbital solution and vetting
          </h2>
          <dl>
            <ParamRow
              label="Argument of periastron (ω)"
              value={
                <AsymmetricValue
                  interval={wInt}
                  fallback={fmtValErr(
                    d.arg_periastron,
                    d.arg_periastron_error,
                    1,
                    "°"
                  )}
                  digits={1}
                  unit="°"
                />
              }
            />
            <ParamRow
              label="Ascending node (Ω)"
              value={
                <AsymmetricValue
                  interval={WInt}
                  fallback={fmtValErr(
                    d.pos_ascending_node,
                    d.pos_ascending_node_error,
                    1,
                    "°"
                  )}
                  digits={1}
                  unit="°"
                />
              }
            />
            <ParamRow
              label="Periastron epoch (T_p, BJD−J2017.5)"
              value={
                <AsymmetricValue
                  interval={t0Int}
                  fallback={fmtValErr(
                    d.t_periastron,
                    d.t_periastron_error,
                    2,
                    "d"
                  )}
                  digits={2}
                  unit="d"
                />
              }
            />
            <ParamRow
              label="Astrometric mass function f(M)"
              value={`${fmtMassFunction(d.mass_function)} Msun`}
            />
            <ParamRow
              label="RV semi-amplitude K1 / systemic γ"
              value={
                typeof d.semi_amplitude_kms === "number"
                  ? `${fmtNum(d.semi_amplitude_kms, 2)} / ${fmtNum(d.gamma_kms, 2)} km/s`
                  : "—"
              }
            />
            <ParamRow
              label="Transits / CCDs / RVs"
              value={`${d.n_transits} transits · ${d.n_ccd_kept}/${d.n_ccd_total} CCDs · ${d.n_rv ?? 0} RVs`}
            />
            <ParamRow
              label="Residual RMS / transit jitter"
              value={`${fmtNum(d.rms_mas, 3)} mas / ${fmtNum(d.jitter, 3)} mas`}
            />
            <ParamRow
              label="ΔBIC (single / accel / jerk)"
              value={`${fmtNum(d.dbic_vs_single, 1)} / ${fmtNum(d.dbic_vs_accel, 1)} / ${fmtNum(d.dbic_vs_jerk, 1)}`}
            />
            <ParamRow
              label={aliasLabel}
              value={fmtAliasDbic(d.alias_dbic)}
            />
            <ParamRow
              label="LOTO max shift / phase coverage"
              value={`${fmtNum(d.loto_max_sigma, 2)}σ · ${fmtNum(d.n_cycles, 2)} cycles · max gap ${fmtNum(d.max_phase_gap, 2)}`}
            />
          </dl>
        </div>

        <div>
          <h2 className="mb-2 text-sm font-semibold text-zinc-950">
            Host star and astrometric baseline
          </h2>
          <dl>
            <ParamRow
              label="Coordinates (RA, Dec)"
              value={`${fmtNum(d.metadata.ra, 5)}°, ${fmtNum(d.metadata.dec, 5)}°`}
            />
            <ParamRow
              label="Fitted parallax / distance"
              value={`${fmtValErr(d.parallax, d.parallax_error, 3, "mas")}${hostDist ? ` (${fmtNum(hostDist, 0)} pc)` : ""}`}
            />
            <ParamRow
              label="Proper motion (μα*, μδ)"
              value={`${fmtNum(d.pmra, 3)}, ${fmtNum(d.pmdec, 3)} mas/yr`}
            />
            <ParamRow
              label="Gaia G / BP − RP / A_G"
              value={`${fmtNum(hostG, 2)} mag · ${fmtNum(hostBpRp, 2)}${hostAg !== null ? ` · A_G ${fmtNum(hostAg, 2)}` : ""}`}
            />
            <ParamRow
              label="Gaia RUWE"
              value={fmtNum(hostRuwe, 2)}
            />
            <ParamRow
              label="Primary mass M1"
              value={hostM1 !== null ? `${fmtNum(hostM1, 2)} Msun` : "—"}
            />
            <ParamRow
              label="Teff / log g / [M/H]"
              value={`${hostTeff !== null ? `${fmtNum(hostTeff, 0)} K` : "—"} · ${fmtNum(hostLogg, 2)} · ${fmtNum(hostMh, 2)}`}
            />
            <ParamRow
              label="Gaia catalog RV"
              value={
                hostRv !== null
                  ? fmtValErr(hostRv, hostRvErr, 2, "km/s")
                  : "—"
              }
            />
            {sb1.hasSb1 ? (
              <ParamRow
                label="SB1 period / dilution ratio"
                value={`${fmtNum(sb1.sb1Period, 2)} d · ${fmtNum(sb1.dilutionRatio, 3)}`}
              />
            ) : null}
            <ParamRow
              label="Fitted timestamp"
              value={d.fitted_at ? d.fitted_at.slice(0, 19).replace("T", " ") + " UTC" : "—"}
            />
          </dl>
        </div>
      </section>

      {/* Ten-Pillar Verification Scorecard */}
      {d.verification ? (
        <VerificationScorecard verification={d.verification} />
      ) : null}

      {/* Eclipse Motion */}
      {d.eclipse_motion ? (
        <EclipseMotionComparison result={d.eclipse_motion} />
      ) : null}

      {/* Competing RV Modes */}
      {d.rv_modes ? (
        <section
          id="rv-alternatives"
          className="space-y-3 border-t border-zinc-200 pt-6"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-zinc-950">
              Radial-velocity alternatives
            </h2>
            <Link
              href={`/velocities#${d.source_id}`}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              View in RV table
            </Link>
          </div>
          <RVModeComparison result={d.rv_modes} />
        </section>
      ) : null}

      {/* Parameter Correlation Matrix */}
      {corrNames.length > 0 && corrMatrix.length > 0 ? (
        <CorrelationHeatmap
          paramNames={corrNames}
          matrix={corrMatrix}
          ess={postEss}
          method={postMethod}
        />
      ) : null}
    </div>
  );
}
