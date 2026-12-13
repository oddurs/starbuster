import Link from "next/link";
import { Download } from "lucide-react";
import {
  loadCalibrationJson,
  loadMethodsSummaryMd,
  loadProvenanceJson,
} from "@/lib/paper";
import { MarkdownArticle } from "@/components/MarkdownArticle";
import { benchmarkStatus, stressOutcome } from "@/lib/format";
import { StatusPill, verificationTone, formatStatusLabel } from "@/components/StatusPill";

export const dynamic = "force-dynamic";

function num(v: unknown, digits = 2): string {
  if (typeof v === "number" && Number.isFinite(v)) return v.toFixed(digits);
  return "—";
}

function signedNum(v: unknown, digits = 2): string {
  if (typeof v === "number" && Number.isFinite(v)) {
    return `${v >= 0 ? "+" : ""}${v.toFixed(digits)}`;
  }
  return "—";
}

function pct(v: unknown): string {
  if (typeof v === "number" && Number.isFinite(v)) {
    return `${(v * 100).toFixed(1)}%`;
  }
  return "—";
}

function completenessTone(rate: number): string {
  if (rate >= 0.85) return "bg-blue-700 text-white";
  if (rate >= 0.6) return "bg-blue-200 text-blue-950";
  if (rate >= 0.3) return "bg-blue-50 text-blue-900";
  return "bg-zinc-100 text-zinc-600";
}

export default function MethodsPage() {
  const calibration = loadCalibrationJson();
  const provenance = loadProvenanceJson();
  const methodsMd = loadMethodsSummaryMd();

  const benchmarks = Array.isArray(calibration?.benchmarks)
    ? (calibration.benchmarks as Record<string, unknown>[])
    : [];

  const far = (calibration?.far ?? null) as Record<string, unknown> | null;
  const farByClass =
    far && typeof far.by_class === "object" && far.by_class !== null
      ? Object.entries(far.by_class as Record<string, Record<string, unknown>>)
      : [];

  const adversarial = (calibration?.adversarial ?? null) as Record<
    string,
    unknown
  > | null;
  const adversarialCases = Array.isArray(adversarial?.cases)
    ? (adversarial.cases as Record<string, unknown>[])
    : [];

  const completeness = (calibration?.completeness ?? null) as Record<
    string,
    unknown
  > | null;
  const completenessCells = Array.isArray(completeness?.cells)
    ? (completeness.cells as Record<string, unknown>[])
    : [];
  const bySnr =
    completeness &&
    typeof completeness.by_snr === "object" &&
    completeness.by_snr !== null
      ? Object.entries(completeness.by_snr as Record<string, number>)
      : [];
  const byPeriod =
    completeness &&
    typeof completeness.by_period_d === "object" &&
    completeness.by_period_d !== null
      ? Object.entries(completeness.by_period_d as Record<string, number>)
      : [];

  const provenanceMeta = (provenance ?? {}) as Record<string, unknown>;
  const dataRelease = (provenanceMeta.data_release ?? null) as Record<
    string,
    unknown
  > | null;
  const systematics = (calibration?.systematics ??
    (provenanceMeta.metadata as Record<string, unknown> | undefined)
      ?.systematics ??
    null) as Record<string, unknown> | null;

  return (
    <div className="space-y-10">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-zinc-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
            Calibration and methods
          </h1>
          <p className="mt-1.5 max-w-3xl text-sm leading-6 text-zinc-600">
            Benchmark z-score recovery against published Gaia DR4 NSS orbits,
            empirical null false-alarm bounds, adversarial failure checks,
            injection-recovery completeness, and systematics provenance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/export/calibration"
            download="starnoodle_calibration.json"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <Download className="h-3.5 w-3.5 text-zinc-400" />
            <span className="font-code text-[11px]">calibration.json</span>
          </a>
          <a
            href="/api/export/provenance"
            download="starnoodle_provenance.json"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <Download className="h-3.5 w-3.5 text-zinc-400" />
            <span className="font-code text-[11px]">provenance.json</span>
          </a>
        </div>
      </header>

      {/* 1. Benchmarks */}
      <section className="space-y-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-950">
              Gaia DR4 NSS benchmarks ({benchmarks.length} orbits)
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Pull z-scores between local fits and published Gaia
              DR4 non-single-star orbital parameters. A verification pass requires
              complete check coverage. Older reports may omit coverage.
            </p>
          </div>
          {calibration?.generated_at_utc ? (
            <span className="text-xs text-zinc-500 tnum">
              Calibrated {String(calibration.generated_at_utc).slice(0, 10)}
            </span>
          ) : null}
        </div>

        {benchmarks.length === 0 ? (
          <p className="rounded-md border border-zinc-200 bg-zinc-50 p-5 text-xs text-zinc-600">
            Calibration benchmark data is not yet available.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-zinc-200">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs tnum">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                  <th className="px-3.5 py-2.5 font-medium">Benchmark</th>
                  <th className="px-3.5 py-2.5 font-medium">Source ID</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">P (d)</th>
                  <th className="px-3 py-2.5 text-right font-medium">z(P)</th>
                  <th className="px-3 py-2.5 text-right font-medium">z(e)</th>
                  <th className="px-3 py-2.5 text-right font-medium">z(a0)</th>
                  <th className="px-3 py-2.5 text-right font-medium">z(i)</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">
                    Max |z|
                  </th>
                  <th className="px-3.5 py-2.5 text-right font-medium">
                    RMS (mas)
                  </th>
                  <th className="px-3.5 py-2.5 text-right font-medium">
                    Verification
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 bg-white">
                {benchmarks.map((b, idx) => {
                  const pulls = (b.pulls ?? {}) as Record<string, unknown>;
                  const maxZ = b.max_pull_sigma;
                  const status = benchmarkStatus(b);
                  return (
                    <tr
                      key={String(b.source_id ?? b.key ?? idx)}
                      className="hover:bg-zinc-50/70"
                    >
                      <td className="px-3.5 py-2.5 font-medium text-zinc-900">
                        {String(b.name ?? b.key ?? `benchmark-${idx + 1}`)}
                      </td>
                      <td className="font-code px-3.5 py-2.5 text-[11px] text-zinc-600">
                        {String(b.source_id ?? "—")}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-zinc-800">
                        {num(b.period, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-zinc-600">
                        {signedNum(pulls.period, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-zinc-600">
                        {signedNum(pulls.eccentricity, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-zinc-600">
                        {signedNum(pulls.semi_major_axis, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-zinc-600">
                        {signedNum(pulls.inclination, 2)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold text-zinc-950">
                        {num(maxZ, 2)}σ
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-zinc-600">
                        {num(b.rms_mas, 3)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <StatusPill tone={verificationTone(status)}>
                          {formatStatusLabel(status)}
                        </StatusPill>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 2. Adversarial & FAR Stress Tests */}
      <div className="grid grid-cols-1 gap-8 border-t border-zinc-200 pt-8 lg:grid-cols-2">
        {adversarial ? (
          <section className="space-y-3">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                Adversarial artifact checks
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 tnum">
                Rejected {String(adversarial.n_rejected ?? 0)} of{" "}
                {String(adversarial.n_adversarial ?? adversarialCases.length)}{" "}
                synthetic Gaia DR4 failure modes. {String(adversarial.n_failed ?? "Unknown")} fit errors.
              </p>
            </div>
            <div className="overflow-x-auto rounded-md border border-zinc-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                    <th className="px-3 py-2 font-medium">Case</th>
                    <th className="px-3 py-2 font-medium">Verdict</th>
                    <th className="px-3 py-2 font-medium">Trigger</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 bg-white">
                  {adversarialCases.map((c, idx) => {
                    const verdict = stressOutcome(c);
                    const failedChecks = Array.isArray(c.failed_pillars)
                      ? (c.failed_pillars as string[]).join(", ") || String(c.error_type ?? "—")
                      : String(c.trigger ?? c.detail ?? "—");
                    return (
                      <tr key={idx}>
                        <td className="px-3 py-2 font-medium text-zinc-900">
                          {String(c.name ?? c.case ?? `Case ${idx + 1}`)}
                        </td>
                        <td className="px-3 py-2">
                          <StatusPill tone={verdict.tone}>
                            {verdict.label}
                          </StatusPill>
                        </td>
                        <td className="font-code px-3 py-2 text-[11px] text-zinc-600">
                          {failedChecks}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {far ? (
          <section className="space-y-3">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                Null false-alarm rate
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 tnum">
                {String(far.n_false_positives ?? "—")} false positives across{" "}
                {String(far.n_null ?? "—")} null trials (95% upper bound{" "}
                {pct(far.far_upper_95cl ?? far.far_upper_95 ?? far.upper_bound_95)}).{" "}
                {typeof far.n_failed === "number"
                  ? `${far.n_failed} failed trials count as alerts in the bound.`
                  : "Failure counts were not recorded in this archive."}{" "}
                Repeated scan cadences limit the result to this simulation.
              </p>
            </div>
            {farByClass.length > 0 ? (
              <div className="overflow-x-auto rounded-md border border-zinc-200">
                <table className="w-full border-collapse text-left text-xs tnum">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                      <th className="px-3 py-2 font-medium">Null class</th>
                      <th className="px-3 py-2 text-right font-medium">
                        Trials
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        False alarms
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 bg-white">
                    {farByClass.map(([cls, info]) => (
                      <tr key={cls}>
                        <td className="font-code px-3 py-2 text-zinc-900">
                          {cls}
                        </td>
                        <td className="px-3 py-2 text-right text-zinc-700">
                          {String(info.n_trials ?? info.n ?? "—")}
                        </td>
                        <td className="px-3 py-2 text-right text-zinc-700">
                          {String(info.n_false_positives ?? info.fp ?? "—")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      {/* 3. Injection-Recovery Completeness */}
      {completeness ? (
        <section className="space-y-4 border-t border-zinc-200 pt-8">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-950">
              Injection-recovery completeness
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 tnum">
              Recovered {String(completeness.n_recovered ?? "—")} of{" "}
              {String(completeness.n_injections ?? completeness.n_injected ?? "—")} synthetic orbits injected
              into real Gaia DR4 scan cadences (
              {pct(completeness.overall ?? completeness.overall_rate ?? completeness.recovery_rate)}).
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {bySnr.length > 0 ? (
              <div>
                <h3 className="mb-2 text-xs font-semibold text-zinc-900">
                  Recovery rate by signal-to-noise
                </h3>
                <div className="grid grid-cols-3 gap-2 text-xs tnum">
                  {bySnr.map(([snr, rate]) => (
                    <div
                      key={snr}
                      className={`rounded-md border border-zinc-200 px-3 py-2.5 ${completenessTone(rate)}`}
                    >
                      <div className="opacity-80">SNR {snr}</div>
                      <div className="mt-0.5 text-sm font-semibold">
                        {pct(rate)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {byPeriod.length > 0 ? (
              <div>
                <h3 className="mb-2 text-xs font-semibold text-zinc-900">
                  Recovery rate by orbital period
                </h3>
                <div className="grid grid-cols-3 gap-2 text-xs tnum">
                  {byPeriod.map(([per, rate]) => (
                    <div
                      key={per}
                      className={`rounded-md border border-zinc-200 px-3 py-2.5 ${completenessTone(rate)}`}
                    >
                      <div className="opacity-80">{per} d</div>
                      <div className="mt-0.5 text-sm font-semibold">
                        {pct(rate)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {completenessCells.length > 0 ? (
            <details>
              <summary className="cursor-pointer text-xs font-medium text-zinc-600 hover:text-zinc-950">
                Inspect full period × eccentricity × SNR grid ({completenessCells.length} cells)
              </summary>
              <div className="mt-3 overflow-x-auto rounded-md border border-zinc-200">
                <table className="w-full border-collapse text-left text-xs tnum">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                      <th className="px-3 py-2 font-medium">Period (d)</th>
                      <th className="px-3 py-2 font-medium">Eccentricity</th>
                      <th className="px-3 py-2 font-medium">SNR</th>
                      <th className="px-3 py-2 text-right font-medium">
                        Recovered
                      </th>
                      <th className="px-3 py-2 text-right font-medium">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 bg-white">
                    {completenessCells.map((cell, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2 text-zinc-800">
                          {String(cell.period_d ?? "—")}
                        </td>
                        <td className="px-3 py-2 text-zinc-800">
                          {String(cell.eccentricity ?? "—")}
                        </td>
                        <td className="px-3 py-2 text-zinc-800">
                          {String(cell.snr ?? "—")}
                        </td>
                        <td className="px-3 py-2 text-right text-zinc-700">
                          {String(cell.n_recovered ?? "—")}/
                          {String(cell.n_trials ?? "—")}
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-zinc-900">
                          {pct(cell.completeness ?? cell.rate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ) : null}
        </section>
      ) : null}

      {/* 4. Systematics & Data Release */}
      {systematics || dataRelease ? (
        <section className="grid grid-cols-1 gap-8 border-t border-zinc-200 pt-8 md:grid-cols-2">
          {systematics ? (
            <div>
              <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                Systematics budget
              </h2>
              <dl className="mt-3 divide-y divide-zinc-200 text-xs tnum">
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-zinc-500">Parallax sensitivity scale</dt>
                  <dd>{num(systematics.parallax_sys_sigma_mas, 3)} mas</dd>
                </div>
                <div className="py-2">
                  <dt>Limitations</dt>
                  <dd className="mt-1 text-zinc-600">
                    The EDR3 reference scale gives no DR4 zero-point correction.
                    No source-specific bound on perspective acceleration is available.
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}

          {dataRelease ? (
            <div>
              <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                Reference frame and endpoints
              </h2>
              <dl className="mt-3 divide-y divide-zinc-200 text-xs">
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-zinc-500">Release / Epoch</dt>
                  <dd className="text-zinc-900 tnum">
                    {String(dataRelease.release ?? "Gaia DR4")} ·{" "}
                    {String(dataRelease.reference_epoch ?? "J2017.5")}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-zinc-500">Frame / Time scale</dt>
                  <dd className="text-zinc-900">
                    {String(dataRelease.reference_frame ?? "ICRS")} ·{" "}
                    {String(dataRelease.time_scale ?? "TCB")}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-zinc-500">TAP endpoint</dt>
                  <dd className="font-code text-[11px] text-zinc-700">
                    {String(dataRelease.tap_endpoint ?? "—")}
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 5. Methods Summary Markdown */}
      {methodsMd ? (
        <section className="border-t border-zinc-200 pt-8">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-base font-semibold tracking-tight text-zinc-950">
              Methods summary
            </h2>
            <Link
              href="/papers"
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Read all reports in library
            </Link>
          </div>
          <div className="max-w-[68ch]">
            <MarkdownArticle markdown={methodsMd} stripFirstH1 />
          </div>
        </section>
      ) : null}
    </div>
  );
}
