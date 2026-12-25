import type { Metadata } from "next";
import Link from "next/link";
import { Download, ExternalLink } from "lucide-react";
import {
  loadCalibrationJson,
  loadMethodsSummaryMd,
  loadProvenanceJson,
} from "@/lib/paper";
import { WORKBENCH_COPY } from "@/lib/copy";
import { benchmarkStatus, stressOutcome } from "@/lib/format";
import { MarkdownArticle } from "@/components/MarkdownArticle";
import {
  Badge,
  ButtonLink,
  Callout,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableCodeCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
  EmptyState,
  MetricStrip,
  SectionHeader,
  formatStatusLabel,
  verificationTone,
  type MetricStripItem,
} from "@/components/ui";
import {
  BenchmarkPullChart,
  type BenchmarkPullEntry,
} from "@/components/charts/BenchmarkPullChart";
import {
  CompletenessMatrixPlot,
  type CompletenessCell,
  type CompletenessData,
} from "@/components/charts/CompletenessMatrixPlot";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: WORKBENCH_COPY.methods.title,
  description: WORKBENCH_COPY.methods.lead,
};

function num(v: unknown, digits = 2): string {
  if (typeof v === "number" && Number.isFinite(v)) return v.toFixed(digits);
  return "—";
}

function asOptionalNum(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function asNullableNum(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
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

function mapBenchmarkPullEntries(
  rawBenchmarks: Record<string, unknown>[]
): BenchmarkPullEntry[] {
  return rawBenchmarks.map((b, idx) => {
    const rawPulls =
      b.pulls && typeof b.pulls === "object"
        ? (b.pulls as Record<string, unknown>)
        : {};
    return {
      key: typeof b.key === "string" ? b.key : undefined,
      name: String(b.name ?? b.key ?? `Benchmark ${idx + 1}`),
      source_id: String(b.source_id ?? ""),
      period: asOptionalNum(b.period),
      max_pull_sigma: asNullableNum(b.max_pull_sigma),
      rms_mas: asNullableNum(b.rms_mas),
      verification_status: benchmarkStatus(b),
      pulls: {
        period: asNullableNum(rawPulls.period),
        eccentricity: asNullableNum(rawPulls.eccentricity),
        semi_major_axis: asNullableNum(rawPulls.semi_major_axis),
        inclination: asNullableNum(rawPulls.inclination),
      },
    };
  });
}

function mapCompletenessData(
  raw: Record<string, unknown> | null
): CompletenessData | null {
  if (!raw) return null;
  const rawCells = Array.isArray(raw.cells)
    ? (raw.cells as Record<string, unknown>[])
    : [];
  const cells: CompletenessCell[] = rawCells
    .filter(
      (c) => typeof c.period_d === "number" && typeof c.snr === "number"
    )
    .map((c) => ({
      period_d: c.period_d as number,
      snr: c.snr as number,
      eccentricity: asOptionalNum(c.eccentricity),
      n_trials: typeof c.n_trials === "number" ? c.n_trials : 0,
      n_recovered: typeof c.n_recovered === "number" ? c.n_recovered : 0,
      completeness: asOptionalNum(c.completeness),
      rate: asOptionalNum(c.rate),
    }));

  return {
    n_injections: asOptionalNum(raw.n_injections),
    n_injected: asOptionalNum(raw.n_injected),
    n_recovered: typeof raw.n_recovered === "number" ? raw.n_recovered : 0,
    overall: asOptionalNum(raw.overall),
    overall_rate: asOptionalNum(raw.overall_rate ?? raw.recovery_rate),
    by_snr:
      raw.by_snr && typeof raw.by_snr === "object"
        ? (raw.by_snr as Record<string, number>)
        : undefined,
    by_period_d:
      raw.by_period_d && typeof raw.by_period_d === "object"
        ? (raw.by_period_d as Record<string, number>)
        : undefined,
    cells,
  };
}

export default function MethodsPage() {
  const calibration = loadCalibrationJson();
  const provenance = loadProvenanceJson();
  const methodsMd = loadMethodsSummaryMd();

  const benchmarks = Array.isArray(calibration?.benchmarks)
    ? (calibration.benchmarks as Record<string, unknown>[])
    : [];
  const benchmarkPullEntries = mapBenchmarkPullEntries(benchmarks);

  const far = (calibration?.far ?? null) as Record<string, unknown> | null;
  const farUpper95 =
    far?.far_upper_95cl ?? far?.far_upper_95 ?? far?.upper_bound_95;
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
  const completenessData = mapCompletenessData(completeness);
  const completenessCells = Array.isArray(completeness?.cells)
    ? (completeness.cells as Record<string, unknown>[])
    : [];
  const completenessInjected =
    completeness?.n_injections ?? completeness?.n_injected ?? "—";
  const completenessRate =
    completeness?.overall ??
    completeness?.overall_rate ??
    completeness?.recovery_rate;

  const provenanceMeta = (provenance ?? {}) as Record<string, unknown>;
  const dataRelease = (provenanceMeta.data_release ?? null) as Record<
    string,
    unknown
  > | null;
  const systematics = (calibration?.systematics ??
    (provenanceMeta.metadata as Record<string, unknown> | undefined)
      ?.systematics ??
    null) as Record<string, unknown> | null;

  let maxBenchmarkZ: number | null = null;
  for (const b of benchmarkPullEntries) {
    if (typeof b.max_pull_sigma === "number") {
      maxBenchmarkZ =
        maxBenchmarkZ === null
          ? Math.abs(b.max_pull_sigma)
          : Math.max(maxBenchmarkZ, Math.abs(b.max_pull_sigma));
    }
  }
  const hasBenchmarkPulls = benchmarkPullEntries.some(
    (b) =>
      b.max_pull_sigma !== null ||
      b.pulls.period !== null ||
      b.pulls.eccentricity !== null ||
      b.pulls.semi_major_axis !== null ||
      b.pulls.inclination !== null
  );
  const nBenchmarksVerifiedPass = benchmarks.filter(
    (b) => benchmarkStatus(b) === "PASS"
  ).length;
  const nAdversarialFailed =
    typeof adversarial?.n_failed === "number" ? adversarial.n_failed : null;
  const nFarFailed =
    typeof far?.n_failed === "number" ? far.n_failed : null;

  const liveCalibrationCaveat =
    far &&
    typeof far.n_false_positives === "number" &&
    typeof far.n_null === "number"
      ? `Synthetic null trials (${far.n_false_positives}/${far.n_null} alerts, ${pct(farUpper95)} one-sided 95% upper bound${
          nFarFailed !== null && nFarFailed > 0
            ? `, including ${nFarFailed} fit ${nFarFailed === 1 ? "error" : "errors"} counted as alerts`
            : ""
        }) test repeated Gaia DR4 scan cadences for primary astrometric vetting only and do not establish a survey-wide false-discovery rate.`
      : WORKBENCH_COPY.methods.caveat;

  const metrics: MetricStripItem[] = calibration
    ? [
        {
          label: "DR4 NSS benchmarks",
          value: `${benchmarks.length} orbits`,
          tone:
            nBenchmarksVerifiedPass === benchmarks.length &&
            benchmarks.length > 0
              ? "pass"
              : maxBenchmarkZ !== null && maxBenchmarkZ >= 3
                ? "warn"
                : "default",
          detail:
            benchmarks.length === 0
              ? "No benchmark rows"
              : maxBenchmarkZ !== null
                ? `Max pull ${maxBenchmarkZ.toFixed(2)}σ · ${nBenchmarksVerifiedPass}/${benchmarks.length} verified`
                : `Pull comparison unavailable · ${nBenchmarksVerifiedPass}/${benchmarks.length} verified`,
        },
        {
          label: "Synthetic null trials",
          value: `${String(far?.n_false_positives ?? "—")} / ${String(far?.n_null ?? "—")}`,
          detail:
            nFarFailed !== null && nFarFailed > 0
              ? `95% upper bound ${pct(farUpper95)} (${nFarFailed} fit ${nFarFailed === 1 ? "error" : "errors"})`
              : `95% upper bound ${pct(farUpper95)}`,
        },
        {
          label: "Adversarial checks",
          value: `${String(adversarial?.n_rejected ?? "—")} / ${String(adversarial?.n_adversarial ?? adversarialCases.length)}`,
          tone:
            nAdversarialFailed !== null && nAdversarialFailed > 0
              ? "warn"
              : "pass",
          detail:
            nAdversarialFailed !== null
              ? `${nAdversarialFailed} fit ${nAdversarialFailed === 1 ? "error" : "errors"}`
              : "Synthetic failure modes rejected",
        },
        {
          label: "Injection recovery",
          value: pct(completenessRate),
          detail: `${String(completeness?.n_recovered ?? "—")} of ${String(completenessInjected)} synthetic orbits`,
        },
      ]
    : [];

  return (
    <div className="space-y-10">
      {/* Header */}
      <SectionHeader
        as="h1"
        title={WORKBENCH_COPY.methods.title}
        description={WORKBENCH_COPY.methods.lead}
        meta={
          calibration?.generated_at_utc ? (
            <span>
              Calibrated {String(calibration.generated_at_utc).slice(0, 10)}
            </span>
          ) : undefined
        }
        actions={
          <>
            <ButtonLink
              href="/api/export/calibration"
              download="starnoodle_calibration.json"
              size="sm"
              variant="secondary"
            >
              <Download
                aria-hidden="true"
                className="h-3.5 w-3.5 text-zinc-500"
              />
              <span className="font-code text-[11px]">calibration.json</span>
            </ButtonLink>
            <ButtonLink
              href="/api/export/provenance"
              download="starbuster_provenance.json"
              size="sm"
              variant="secondary"
            >
              <Download
                aria-hidden="true"
                className="h-3.5 w-3.5 text-zinc-500"
              />
              <span className="font-code text-[11px]">provenance.json</span>
            </ButtonLink>
          </>
        }
      />

      {!calibration ? (
        <EmptyState
          tone="unavailable"
          title="Calibration outputs unavailable"
          description={WORKBENCH_COPY.methods.emptyState}
          codeDetail="results/paper/calibration.json"
        />
      ) : (
        <>
          <MetricStrip items={metrics} bordered="bottom" columns={4} />

          {liveCalibrationCaveat ? (
            <Callout
              tone="neutral"
              title="Calibration scope"
              actions={
                <>
                  <ButtonLink
                    href="/publications/companion-validation-report"
                    size="sm"
                    variant="secondary"
                  >
                    Validation companion report
                  </ButtonLink>
                  <ButtonLink
                    href="/api/paper-bundle/pdfs/stjarna-validation.pdf?inline=1"
                    target="_blank"
                    rel="noopener noreferrer"
                    external
                    size="sm"
                    variant="secondary"
                  >
                    <span>stjarna-validation.pdf</span>
                    <ExternalLink
                      strokeWidth={1.6}
                      aria-hidden="true"
                      className="h-3.5 w-3.5 text-[var(--ink-muted)]"
                    />
                  </ButtonLink>
                </>
              }
            >
              {liveCalibrationCaveat}
            </Callout>
          ) : null}

          {/* 1. Benchmarks */}
          <section className="space-y-4">
            <SectionHeader
              as="h2"
              title={`Gaia DR4 NSS benchmarks (${benchmarks.length} orbits)`}
              description={
                hasBenchmarkPulls
                  ? "Pull z-scores between local fits and published Gaia DR4 non-single-star orbital parameters. A verification pass requires complete check coverage."
                  : "Local fits and verification coverage for published Gaia DR4 non-single-star reference systems. Parameter pull z-scores were not recorded in this calibration snapshot, so pull columns are omitted."
              }
            />

            {benchmarks.length === 0 ? (
              <EmptyState
                compact
                tone="unavailable"
                title="No benchmark orbits recorded"
                description="Export calibration benchmarks to populate pull comparisons."
              />
            ) : (
              <>
                <BenchmarkPullChart
                  benchmarks={benchmarkPullEntries}
                  figureNumber={1}
                />

                <DataTable
                  caption="Gaia DR4 NSS benchmark orbital parameter pull residuals and verification coverage"
                  minWidthClassName={
                    hasBenchmarkPulls ? "min-w-[760px]" : "min-w-[560px]"
                  }
                  className="text-xs tnum"
                >
                  <DataTableHead>
                    <tr>
                      <DataTableHeaderCell>Benchmark</DataTableHeaderCell>
                      <DataTableHeaderCell>Source ID</DataTableHeaderCell>
                      <DataTableHeaderCell numeric>P (d)</DataTableHeaderCell>
                      {hasBenchmarkPulls ? (
                        <>
                          <DataTableHeaderCell numeric>z(P)</DataTableHeaderCell>
                          <DataTableHeaderCell numeric>z(e)</DataTableHeaderCell>
                          <DataTableHeaderCell numeric>z(a₀)</DataTableHeaderCell>
                          <DataTableHeaderCell numeric>z(i)</DataTableHeaderCell>
                          <DataTableHeaderCell numeric>
                            Max |z|
                          </DataTableHeaderCell>
                        </>
                      ) : null}
                      <DataTableHeaderCell numeric>
                        RMS (mas)
                      </DataTableHeaderCell>
                      <DataTableHeaderCell align="right">
                        Verification
                      </DataTableHeaderCell>
                    </tr>
                  </DataTableHead>
                  <DataTableBody>
                    {benchmarks.map((b, idx) => {
                      const pulls = (b.pulls ?? {}) as Record<string, unknown>;
                      const maxZ = b.max_pull_sigma;
                      const status = benchmarkStatus(b);
                      return (
                        <DataTableRow
                          key={String(b.source_id ?? b.key ?? idx)}
                          interactive
                        >
                          <DataTableCell className="font-medium text-[var(--ink-primary)]">
                            {String(b.name ?? b.key ?? `Benchmark ${idx + 1}`)}
                          </DataTableCell>
                          <DataTableCodeCell muted>
                            {String(b.source_id ?? "—")}
                          </DataTableCodeCell>
                          <DataTableNumericCell>
                            {num(b.period, 2)}
                          </DataTableNumericCell>
                          {hasBenchmarkPulls ? (
                            <>
                              <DataTableNumericCell muted>
                                {signedNum(pulls.period, 2)}
                              </DataTableNumericCell>
                              <DataTableNumericCell muted>
                                {signedNum(pulls.eccentricity, 2)}
                              </DataTableNumericCell>
                              <DataTableNumericCell muted>
                                {signedNum(pulls.semi_major_axis, 2)}
                              </DataTableNumericCell>
                              <DataTableNumericCell muted>
                                {signedNum(pulls.inclination, 2)}
                              </DataTableNumericCell>
                              <DataTableNumericCell className="font-semibold text-[var(--ink-primary)]">
                                {typeof maxZ === "number" &&
                                Number.isFinite(maxZ)
                                  ? `${maxZ.toFixed(2)}σ`
                                  : "—"}
                              </DataTableNumericCell>
                            </>
                          ) : null}
                          <DataTableNumericCell muted>
                            {num(b.rms_mas, 3)}
                          </DataTableNumericCell>
                          <DataTableCell align="right" nowrap>
                            <Badge tone={verificationTone(status)}>
                              {formatStatusLabel(status)}
                            </Badge>
                          </DataTableCell>
                        </DataTableRow>
                      );
                    })}
                  </DataTableBody>
                </DataTable>
              </>
            )}
          </section>

          {/* 2. Adversarial & FAR Stress Tests */}
          <div className="grid grid-cols-1 gap-8 border-t border-[var(--border-default)] pt-8 lg:grid-cols-2">
            {adversarial ? (
              <section className="space-y-3">
                <SectionHeader
                  as="h2"
                  title="Adversarial artifact checks"
                  description={`Rejected ${String(adversarial.n_rejected ?? 0)} of ${String(adversarial.n_adversarial ?? adversarialCases.length)} synthetic Gaia DR4 failure modes. ${
                    nAdversarialFailed !== null
                      ? `${nAdversarialFailed} fit ${nAdversarialFailed === 1 ? "error" : "errors"}.`
                      : "Fit error count unavailable."
                  }`}
                />
                <DataTable
                  caption="Adversarial synthetic failure modes tested against ten-pillar verification"
                  className="text-xs"
                >
                  <DataTableHead>
                    <tr>
                      <DataTableHeaderCell>Case</DataTableHeaderCell>
                      <DataTableHeaderCell>Verdict</DataTableHeaderCell>
                      <DataTableHeaderCell>Trigger</DataTableHeaderCell>
                    </tr>
                  </DataTableHead>
                  <DataTableBody>
                    {adversarialCases.map((c, idx) => {
                      const verdict = stressOutcome(c);
                      const triggers = Array.isArray(c.failed_pillars)
                        ? (c.failed_pillars as string[]).join(", ") ||
                          String(c.error_type ?? "—")
                        : String(c.trigger ?? c.detail ?? "—");
                      return (
                        <DataTableRow key={String(c.name ?? idx)} interactive>
                          <DataTableCell>
                            <div className="font-code text-[11px] font-medium text-zinc-900">
                              {String(c.name ?? c.case ?? `case_${idx + 1}`)}
                            </div>
                            {c.description ? (
                              <div className="mt-0.5 text-[11px] text-zinc-500">
                                {String(c.description)}
                              </div>
                            ) : null}
                          </DataTableCell>
                          <DataTableCell nowrap>
                            <Badge tone={verdict.tone}>{verdict.label}</Badge>
                          </DataTableCell>
                          <DataTableCodeCell muted nowrap={false}>
                            {triggers}
                          </DataTableCodeCell>
                        </DataTableRow>
                      );
                    })}
                  </DataTableBody>
                </DataTable>
              </section>
            ) : null}

            {far ? (
              <section className="space-y-3">
                <SectionHeader
                  as="h2"
                  title="Null false-alarm rate"
                  description={`${String(far.n_false_positives ?? "—")} false positives across ${String(far.n_null ?? "—")} null trials (95% upper bound ${pct(farUpper95)}). ${
                    typeof far.n_failed === "number"
                      ? `${far.n_failed} failed trials count as alerts in the bound.`
                      : "Failure counts were not recorded in this archive."
                  } Repeated scan cadences limit the result to this simulation.`}
                />
                {farByClass.length > 0 ? (
                  <DataTable
                    caption="Null trial breakdown by synthetic non-orbital astrometric class"
                    className="text-xs tnum"
                  >
                    <DataTableHead>
                      <tr>
                        <DataTableHeaderCell>Null class</DataTableHeaderCell>
                        <DataTableHeaderCell numeric>Trials</DataTableHeaderCell>
                        <DataTableHeaderCell numeric>
                          False alarms
                        </DataTableHeaderCell>
                      </tr>
                    </DataTableHead>
                    <DataTableBody>
                      {farByClass.map(([cls, info]) => (
                        <DataTableRow key={cls} interactive>
                          <DataTableCodeCell className="text-zinc-900">
                            {cls}
                          </DataTableCodeCell>
                          <DataTableNumericCell muted>
                            {String(info.n_trials ?? info.n ?? "—")}
                          </DataTableNumericCell>
                          <DataTableNumericCell muted>
                            {String(info.n_false_positives ?? info.fp ?? "—")}
                          </DataTableNumericCell>
                        </DataTableRow>
                      ))}
                    </DataTableBody>
                  </DataTable>
                ) : null}
              </section>
            ) : null}
          </div>

          {/* 3. Injection-Recovery Completeness */}
          {completeness && completenessData ? (
            <section className="space-y-4 border-t border-zinc-200 pt-8">
              <SectionHeader
                as="h2"
                title="Injection-recovery completeness"
                description={`Recovered ${String(completeness.n_recovered ?? "—")} of ${String(completenessInjected)} synthetic orbits injected into real Gaia DR4 scan cadences (${pct(completenessRate)} overall).`}
              />

              <CompletenessMatrixPlot
                completeness={completenessData}
                figureNumber={2}
              />

              {completenessCells.length > 0 ? (
                <details>
                  <summary className="cursor-pointer text-xs font-medium text-zinc-600 hover:text-zinc-950">
                    Inspect full period × eccentricity × SNR grid (
                    {completenessCells.length} cells)
                  </summary>
                  <div className="mt-3">
                    <DataTable
                      caption="Full injection-recovery grid by period, eccentricity, and signal-to-noise ratio"
                      className="text-xs tnum"
                    >
                      <DataTableHead>
                        <tr>
                          <DataTableHeaderCell numeric>
                            Period (d)
                          </DataTableHeaderCell>
                          <DataTableHeaderCell numeric>
                            Eccentricity
                          </DataTableHeaderCell>
                          <DataTableHeaderCell numeric>SNR</DataTableHeaderCell>
                          <DataTableHeaderCell numeric>
                            Recovered
                          </DataTableHeaderCell>
                          <DataTableHeaderCell numeric>
                            Rate
                          </DataTableHeaderCell>
                        </tr>
                      </DataTableHead>
                      <DataTableBody>
                        {completenessCells.map((cell, idx) => (
                          <DataTableRow key={idx} interactive>
                            <DataTableNumericCell>
                              {String(cell.period_d ?? "—")}
                            </DataTableNumericCell>
                            <DataTableNumericCell muted>
                              {typeof cell.eccentricity === "number"
                                ? cell.eccentricity.toFixed(2)
                                : "—"}
                            </DataTableNumericCell>
                            <DataTableNumericCell muted>
                              {String(cell.snr ?? "—")}
                            </DataTableNumericCell>
                            <DataTableNumericCell muted>
                              {String(cell.n_recovered ?? "—")}/
                              {String(cell.n_trials ?? "—")}
                            </DataTableNumericCell>
                            <DataTableNumericCell className="font-medium text-zinc-900">
                              {pct(cell.completeness ?? cell.rate)}
                            </DataTableNumericCell>
                          </DataTableRow>
                        ))}
                      </DataTableBody>
                    </DataTable>
                  </div>
                </details>
              ) : null}
            </section>
          ) : null}
        </>
      )}

      {/* 4. Systematics & Data Release */}
      {systematics || dataRelease ? (
        <section className="grid grid-cols-1 gap-8 border-t border-zinc-200 pt-8 md:grid-cols-2">
          {systematics ? (
            <div>
              <h2 className="text-base font-semibold text-zinc-950">
                Systematics budget
              </h2>
              <dl className="mt-3 divide-y divide-zinc-200 text-xs tnum">
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-zinc-500">Parallax sensitivity scale</dt>
                  <dd className="text-zinc-900">
                    {num(systematics.parallax_sys_sigma_mas, 3)} mas
                  </dd>
                </div>
                <div className="py-2">
                  <dt className="text-zinc-500">Limitations</dt>
                  <dd className="mt-1 text-zinc-600">
                    The EDR3 reference scale gives no DR4 zero-point correction.
                    No source-specific bound on perspective acceleration is
                    available.
                  </dd>
                </div>
                {systematics.parallax_zero_point_ref ? (
                  <div className="flex justify-between gap-4 py-2">
                    <dt className="text-zinc-500">Zero-point reference</dt>
                    <dd className="text-right text-zinc-700">
                      {String(systematics.parallax_zero_point_ref)}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          ) : null}

          {dataRelease ? (
            <div>
              <h2 className="text-base font-semibold text-zinc-950">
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
                  <dd className="font-code break-all text-right text-[11px] text-zinc-700">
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
        <section className="space-y-4 border-t border-zinc-200 pt-8">
          <SectionHeader
            as="h2"
            title="Methods summary"
            description="Formulation, solver specification, and calibration narrative from the exported methods summary."
            actions={
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <Link
                  href="/publications/companion-validation-report"
                  className="font-medium text-[var(--accent)] hover:underline"
                >
                  Validation report
                </Link>
                <a
                  href="/api/paper-bundle/pdfs/stjarna-validation.pdf?inline=1"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
                >
                  <span>stjarna-validation.pdf</span>
                  <ExternalLink
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className="h-3 w-3"
                  />
                </a>
                <Link
                  href="/publications"
                  className="font-medium text-[var(--accent)] hover:underline"
                >
                  Publications hub
                </Link>
                <Link
                  href="/papers"
                  className="font-medium text-[var(--accent)] hover:underline"
                >
                  Full report library
                </Link>
              </div>
            }
          />
          <div className="max-w-[68ch]">
            <MarkdownArticle markdown={methodsMd} stripFirstH1 />
          </div>
        </section>
      ) : null}
    </div>
  );
}
