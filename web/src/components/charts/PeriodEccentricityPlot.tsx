"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import type { Discovery, RejectedCandidate } from "@/lib/types";
import { fmtNum, formatMode } from "@/lib/format";
import {
  DV_COLORS,
  GAIA_REFERENCE_PERIODS,
  createLinearScale,
  createLogScale,
  diamondPath,
  downloadSvgElement,
  generateLinearTicks,
  generateLogMinorTicks,
  generateLogTicks,
  triangleUpPath,
} from "@/lib/charts";

export interface PeriodEccentricityPlotProps {
  discoveries: Discovery[];
  rejected?: RejectedCandidate[];
  defaultShowRejected?: boolean;
  figureNumber?: string | number;
  title?: string;
  showDownload?: boolean;
  className?: string;
  onSelectSource?: (sourceId: string) => void;
}

type ActivePoint =
  | { kind: "discovery"; item: Discovery }
  | { kind: "rejected"; item: RejectedCandidate };

const VIEW_W = 680;
const VIEW_H = 390;
const MARGIN = { top: 28, right: 24, bottom: 50, left: 56 };
const PLOT_W = VIEW_W - MARGIN.left - MARGIN.right;
const PLOT_H = VIEW_H - MARGIN.top - MARGIN.bottom;

const ECC_VETTING_CUT = 0.985;

function modeStyle(mode: string): {
  color: string;
  shape: "circle" | "diamond" | "triangle";
  label: string;
} {
  if (mode === "joint") {
    return { color: DV_COLORS.blue, shape: "circle", label: "Joint astro+RV" };
  }
  if (mode === "triple") {
    return { color: DV_COLORS.vermilion, shape: "triangle", label: "Orbit + accel" };
  }
  return { color: DV_COLORS.teal, shape: "diamond", label: "Astrometry" };
}

function verdictText(status: string | undefined): string {
  if (!status) return "Unaudited";
  const map: Record<string, string> = {
    PASS: "Pass",
    WARN: "Warn",
    FAIL: "Fail",
    UNAVAILABLE: "Unavailable",
    ERROR: "Error",
    NOT_APPLICABLE: "N/A",
  };
  return map[status] ?? status;
}

export function PeriodEccentricityPlot({
  discoveries,
  rejected = [],
  defaultShowRejected = false,
  figureNumber,
  title = "Orbital period and eccentricity distribution",
  showDownload = true,
  className = "",
  onSelectSource,
}: PeriodEccentricityPlotProps) {
  const router = useRouter();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [showRejected, setShowRejected] = useState(defaultShowRejected);
  const [active, setActive] = useState<ActivePoint | null>(null);

  const validDiscoveries = useMemo(
    () =>
      discoveries.filter(
        (d) =>
          typeof d.period === "number" &&
          Number.isFinite(d.period) &&
          d.period > 0 &&
          typeof d.eccentricity === "number" &&
          Number.isFinite(d.eccentricity)
      ),
    [discoveries]
  );

  const validRejected = useMemo(
    () =>
      rejected.filter(
        (r) =>
          typeof r.period === "number" &&
          Number.isFinite(r.period) &&
          r.period > 0 &&
          typeof r.eccentricity === "number" &&
          Number.isFinite(r.eccentricity)
      ),
    [rejected]
  );

  const omittedRejectedCount = rejected.length - validRejected.length;

  const modeCounts = useMemo(() => {
    const counts = { joint: 0, astro: 0, triple: 0 };
    for (const d of validDiscoveries) {
      if (d.mode === "joint") counts.joint += 1;
      else if (d.mode === "triple") counts.triple += 1;
      else counts.astro += 1;
    }
    return counts;
  }, [validDiscoveries]);

  const { xDomain, xScale, yScale, xTicks, xMinorTicks, yTicks } = useMemo(() => {
    const periods: number[] = validDiscoveries.map((d) => d.period);
    if (showRejected) {
      for (const r of validRejected) periods.push(r.period);
    }

    const minP = periods.length > 0 ? Math.min(...periods) : 10;
    const maxP = periods.length > 0 ? Math.max(...periods) : 3500;

    const domainMin = minP < 10 ? Math.pow(10, Math.floor(Math.log10(minP))) : 10;
    let domainMax = 5000;
    if (maxP > 5000) {
      domainMax = maxP > 30000 ? 100000 : maxP > 10000 ? 30000 : 10000;
    }

    const xS = createLogScale([domainMin, domainMax], [MARGIN.left, MARGIN.left + PLOT_W]);
    const yS = createLinearScale([0, 1.03], [MARGIN.top + PLOT_H, MARGIN.top]);

    return {
      xDomain: [domainMin, domainMax] as const,
      xScale: xS,
      yScale: yS,
      xTicks: generateLogTicks(domainMin, domainMax, [1, 3]),
      xMinorTicks: generateLogMinorTicks(domainMin, domainMax),
      yTicks: generateLinearTicks(0, 1.0, 0.2, 1),
    };
  }, [validDiscoveries, validRejected, showRejected]);

  const navigateToSource = (sourceId: string) => {
    if (onSelectSource) {
      onSelectSource(sourceId);
      return;
    }
    router.push(`/star/${sourceId}`);
  };

  const refLines = [
    {
      period: GAIA_REFERENCE_PERIODS.precessionDays,
      label: "63 d precession",
    },
    {
      period: GAIA_REFERENCE_PERIODS.yearDays,
      label: "1 yr alias",
    },
    {
      period: GAIA_REFERENCE_PERIODS.dr4BaselineDays,
      label: "DR4 5.5 yr",
    },
  ].filter((r) => r.period >= xDomain[0] && r.period <= xDomain[1]);

  const yCut = yScale(ECC_VETTING_CUT);

  if (validDiscoveries.length === 0 && (!showRejected || validRejected.length === 0)) {
    return (
      <figure
        className={`rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] p-4 sm:p-5 ${className}`}
      >
        <div className="text-sm font-semibold text-[var(--ink-primary,#18181b)]">
          {figureNumber !== undefined ? (
            <span className="mr-1.5 font-medium text-[var(--ink-muted,#71717a)] tnum">
              Figure {figureNumber}.
            </span>
          ) : null}
          {title}
        </div>
        <p className="mt-4 rounded border border-dashed border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-8 text-center text-xs text-[var(--ink-muted,#71717a)]">
          No fitted orbits with valid period and eccentricity are available to plot.
        </p>
        <figcaption className="mt-3 text-xs text-[var(--ink-muted,#71717a)] tnum">
          N = 0 passed candidates. Units: orbital period P in days (log scale), eccentricity e dimensionless.
        </figcaption>
      </figure>
    );
  }

  return (
    <figure
      className={`rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] ${className}`}
    >
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 px-4 pt-4 pb-3 sm:flex-row sm:items-start sm:justify-between sm:px-5 sm:pt-5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[var(--ink-primary,#18181b)]">
            {figureNumber !== undefined ? (
              <span className="mr-1.5 font-medium text-[var(--ink-muted,#71717a)] tnum">
                Figure {figureNumber}.
              </span>
            ) : null}
            {title}
          </h3>
          {/* Shape + color redundant legend */}
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--ink-secondary,#52525b)] tnum">
            <span className="inline-flex items-center gap-1.5">
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <circle cx="5" cy="5" r="3.8" fill={DV_COLORS.blue} />
              </svg>
              Joint astro+RV ({modeCounts.joint})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <path d={diamondPath(5, 5, 3.6)} fill={DV_COLORS.teal} />
              </svg>
              Astrometry ({modeCounts.astro})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <path d={triangleUpPath(5, 5.4, 3.5)} fill={DV_COLORS.vermilion} />
              </svg>
              Orbit + accel ({modeCounts.triple})
            </span>
            {showRejected && validRejected.length > 0 ? (
              <span className="inline-flex items-center gap-1.5">
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <circle
                    cx="5"
                    cy="5"
                    r="3.2"
                    fill="none"
                    stroke={DV_COLORS.neutral}
                    strokeWidth="1.4"
                  />
                </svg>
                Rejected ({validRejected.length})
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {validRejected.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowRejected((v) => !v)}
              aria-pressed={showRejected}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors tnum ${
                showRejected
                  ? "border-[var(--accent,#1d4ed8)] bg-[var(--accent-subtle,#eff6ff)] text-[var(--accent,#1d4ed8)]"
                  : "border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)]"
              }`}
            >
              {showRejected ? "Hide" : "Show"} rejected ({validRejected.length})
            </button>
          ) : null}

          {showDownload ? (
            <button
              type="button"
              onClick={() =>
                downloadSvgElement(svgRef.current, "stjarna-period-eccentricity.svg")
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)] hover:text-[var(--ink-primary,#18181b)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download SVG</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Fixed-layout Interactive Readout Bar (no floating tooltip clutter) */}
      <div
        aria-live="polite"
        className="border-y border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs tnum sm:px-5"
      >
        {active?.kind === "discovery" ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--ink-secondary,#52525b)]">
              <span className="font-semibold text-[var(--ink-primary,#18181b)]">
                {active.item.designation ?? "Candidate"}
              </span>
              <code className="font-code text-[11px] text-[var(--ink-muted,#71717a)]">
                {active.item.source_id}
              </code>
              <span>
                {active.item.simbad_id
                  ? active.item.simbad_id.replace(/\s+/g, " ").trim()
                  : "No SIMBAD match"}
              </span>
              <span>
                P = <strong className="font-medium text-[var(--ink-primary,#18181b)]">{fmtNum(active.item.period, 2)} d</strong>
              </span>
              <span>
                e = <strong className="font-medium text-[var(--ink-primary,#18181b)]">{fmtNum(active.item.eccentricity, 3)}</strong>
              </span>
              <span>
                a₀ = <strong className="font-medium text-[var(--ink-primary,#18181b)]">{fmtNum(active.item.semi_major_axis, 3)} mas</strong>
              </span>
              <span>
                ΔBIC_j = <strong className="font-medium text-[var(--ink-primary,#18181b)]">{fmtNum(active.item.dbic_vs_jerk, 1)}</strong>
              </span>
              <span>
                Verification:{" "}
                <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                  {verdictText(active.item.verification?.overall_status)}
                </strong>
              </span>
            </div>
            <Link
              href={`/star/${active.item.source_id}`}
              className="font-medium text-[var(--accent,#1d4ed8)] hover:underline"
            >
              Open dossier →
            </Link>
          </div>
        ) : active?.kind === "rejected" ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--ink-secondary,#52525b)]">
            <span className="font-semibold text-[var(--ink-primary,#18181b)]">
              Rejected primary fit
            </span>
            <code className="font-code text-[11px] text-[var(--ink-muted,#71717a)]">
              {active.item.source_id}
            </code>
            <span>{formatMode(active.item.mode)}</span>
            <span>
              P = <strong className="font-medium text-[var(--ink-primary,#18181b)]">{fmtNum(active.item.period, 2)} d</strong>
            </span>
            <span>
              e = <strong className="font-medium text-[var(--ink-primary,#18181b)]">{fmtNum(active.item.eccentricity, 3)}</strong>
            </span>
            <span>
              ΔBIC_j = <strong className="font-medium text-[var(--ink-primary,#18181b)]">{fmtNum(active.item.dbic_vs_jerk, 1)}</strong>
            </span>
            {active.item.reasons.length > 0 ? (
              <span className="text-[var(--ink-muted,#71717a)]">
                Cut: {active.item.reasons.slice(0, 2).join(", ")}
              </span>
            ) : null}
          </div>
        ) : (
          <span className="text-[var(--ink-muted,#71717a)]">
            Hover or focus a marker to inspect orbital parameters; click a passing candidate to open its dossier.
          </span>
        )}
      </div>

      {/* SVG Figure */}
      <div className="px-2 pt-3 pb-2 sm:px-4">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label={`${title}. Logarithmic orbital period versus eccentricity across ${validDiscoveries.length} passed orbits${showRejected ? ` and ${validRejected.length} rejected fits` : ""}.`}
          className="block h-auto w-full tnum"
        >
          {/* Plot background */}
          <rect
            x={MARGIN.left}
            y={MARGIN.top}
            width={PLOT_W}
            height={PLOT_H}
            fill={DV_COLORS.bgCanvas}
          />

          {/* Horizontal gridlines */}
          {yTicks.map((t) => {
            const y = yScale(t.value);
            return (
              <line
                key={`y-grid-${t.value}`}
                x1={MARGIN.left}
                x2={MARGIN.left + PLOT_W}
                y1={y}
                y2={y}
                stroke={DV_COLORS.grid}
                strokeWidth="0.8"
              />
            );
          })}

          {/* Vertical gridlines */}
          {xTicks.map((t) => {
            const x = xScale(t.value);
            return (
              <line
                key={`x-grid-${t.value}`}
                x1={x}
                x2={x}
                y1={MARGIN.top}
                y2={MARGIN.top + PLOT_H}
                stroke={DV_COLORS.grid}
                strokeWidth={t.major ? "0.9" : "0.6"}
                strokeDasharray={t.major ? undefined : "2 3"}
              />
            );
          })}

          {/* Reference period alias & baseline lines */}
          {refLines.map((ref) => {
            const x = xScale(ref.period);
            return (
              <g key={`ref-${ref.period}`}>
                <line
                  x1={x}
                  x2={x}
                  y1={MARGIN.top}
                  y2={MARGIN.top + PLOT_H}
                  stroke={DV_COLORS.axis}
                  strokeWidth="1"
                  strokeDasharray="4 3"
                  opacity="0.55"
                />
                <text
                  x={x}
                  y={MARGIN.top - 7}
                  textAnchor="middle"
                  fontSize="10"
                  fill={DV_COLORS.inkMuted}
                >
                  {ref.label}
                </text>
              </g>
            );
          })}

          {/* Horizontal e = 0.985 vetting cut */}
          <line
            x1={MARGIN.left}
            x2={MARGIN.left + PLOT_W}
            y1={yCut}
            y2={yCut}
            stroke={DV_COLORS.vermilion}
            strokeWidth="1"
            strokeDasharray="5 3"
            opacity="0.7"
          />
          <text
            x={MARGIN.left + PLOT_W - 6}
            y={yCut + 13}
            textAnchor="end"
            fontSize="10"
            fill={DV_COLORS.vermilion}
          >
            e = 0.985 cut
          </text>

          {/* Outer plot frame */}
          <rect
            x={MARGIN.left}
            y={MARGIN.top}
            width={PLOT_W}
            height={PLOT_H}
            fill="none"
            stroke={DV_COLORS.axis}
            strokeWidth="1"
          />

          {/* X minor ticks */}
          {xMinorTicks.map((val) => {
            const x = xScale(val);
            return (
              <line
                key={`x-minor-${val}`}
                x1={x}
                x2={x}
                y1={MARGIN.top + PLOT_H}
                y2={MARGIN.top + PLOT_H + 3.5}
                stroke={DV_COLORS.axis}
                strokeWidth="0.75"
                opacity="0.65"
              />
            );
          })}

          {/* X major ticks and labels */}
          {xTicks.map((t) => {
            const x = xScale(t.value);
            return (
              <g key={`x-tick-${t.value}`}>
                <line
                  x1={x}
                  x2={x}
                  y1={MARGIN.top + PLOT_H}
                  y2={MARGIN.top + PLOT_H + 6}
                  stroke={DV_COLORS.axis}
                  strokeWidth="1"
                />
                <text
                  x={x}
                  y={MARGIN.top + PLOT_H + 20}
                  textAnchor="middle"
                  fontSize="11.5"
                  fill={DV_COLORS.inkSecondary}
                >
                  {t.label}
                </text>
              </g>
            );
          })}

          {/* Y ticks and labels */}
          {yTicks.map((t) => {
            const y = yScale(t.value);
            return (
              <g key={`y-tick-${t.value}`}>
                <line
                  x1={MARGIN.left - 5}
                  x2={MARGIN.left}
                  y1={y}
                  y2={y}
                  stroke={DV_COLORS.axis}
                  strokeWidth="1"
                />
                <text
                  x={MARGIN.left - 9}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11.5"
                  fill={DV_COLORS.inkSecondary}
                >
                  {t.label}
                </text>
              </g>
            );
          })}

          {/* Axis labels */}
          <text
            x={MARGIN.left + PLOT_W / 2}
            y={VIEW_H - 10}
            textAnchor="middle"
            fontSize="12.5"
            fontWeight="500"
            fill={DV_COLORS.inkPrimary}
          >
            Orbital period P (days, log scale)
          </text>
          <text
            x={16}
            y={MARGIN.top + PLOT_H / 2}
            textAnchor="middle"
            fontSize="12.5"
            fontWeight="500"
            fill={DV_COLORS.inkPrimary}
            transform={`rotate(-90 16 ${MARGIN.top + PLOT_H / 2})`}
          >
            Eccentricity e
          </text>

          {/* Rejected layer (drawn beneath passing candidates) */}
          {showRejected
            ? validRejected.map((r) => {
                const cx = xScale(r.period);
                const cy = yScale(r.eccentricity);
                const isActive =
                  active?.kind === "rejected" && active.item.source_id === r.source_id;
                return (
                  <g
                    key={`rej-${r.source_id}`}
                    tabIndex={0}
                    role="button"
                    aria-label={`Rejected source ${r.source_id}, period ${fmtNum(r.period, 1)} days, eccentricity ${fmtNum(r.eccentricity, 3)}`}
                    onMouseEnter={() => setActive({ kind: "rejected", item: r })}
                    onFocus={() => setActive({ kind: "rejected", item: r })}
                    className="cursor-default outline-none"
                  >
                    <circle cx={cx} cy={cy} r={8} fill="transparent" />
                    {isActive ? (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={6.5}
                        fill="none"
                        stroke={DV_COLORS.inkPrimary}
                        strokeWidth="1.5"
                      />
                    ) : null}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isActive ? 3.8 : 3.0}
                      fill={isActive ? DV_COLORS.neutral : "none"}
                      stroke={DV_COLORS.neutral}
                      strokeWidth="1.2"
                      opacity={isActive ? 0.95 : 0.48}
                    />
                  </g>
                );
              })
            : null}

          {/* Passed discoveries layer */}
          {validDiscoveries.map((d) => {
            const cx = xScale(d.period);
            const cy = yScale(d.eccentricity);
            const style = modeStyle(d.mode);
            const isActive =
              active?.kind === "discovery" && active.item.source_id === d.source_id;
            const radius = isActive ? 5.4 : 4.4;
            const label = d.designation ?? `Gaia DR4 ${d.source_id}`;

            return (
              <g
                key={`disc-${d.source_id}`}
                tabIndex={0}
                role="button"
                aria-label={`${label}, ${style.label}, period ${fmtNum(d.period, 2)} days, eccentricity ${fmtNum(d.eccentricity, 3)}. Activate to open dossier.`}
                onMouseEnter={() => setActive({ kind: "discovery", item: d })}
                onFocus={() => setActive({ kind: "discovery", item: d })}
                onClick={() => navigateToSource(d.source_id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    navigateToSource(d.source_id);
                  }
                }}
                className="cursor-pointer outline-none"
              >
                <circle cx={cx} cy={cy} r={10} fill="transparent" />
                {isActive ? (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={8.5}
                    fill="none"
                    stroke={DV_COLORS.inkPrimary}
                    strokeWidth="1.6"
                  />
                ) : null}
                {style.shape === "circle" ? (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={radius}
                    fill={style.color}
                    stroke="#ffffff"
                    strokeWidth="1"
                    opacity={isActive ? 1 : 0.9}
                  />
                ) : style.shape === "diamond" ? (
                  <path
                    d={diamondPath(cx, cy, radius)}
                    fill={style.color}
                    stroke="#ffffff"
                    strokeWidth="1"
                    opacity={isActive ? 1 : 0.9}
                  />
                ) : (
                  <path
                    d={triangleUpPath(cx, cy, radius)}
                    fill={style.color}
                    stroke="#ffffff"
                    strokeWidth="1"
                    opacity={isActive ? 1 : 0.9}
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Academic Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
        Passed primary orbits (N = {validDiscoveries.length}: {modeCounts.joint} joint,{" "}
        {modeCounts.astro} astrometry, {modeCounts.triple} orbit + acceleration)
        {showRejected
          ? ` overlaid with ${validRejected.length} rejected primary fits${
              omittedRejectedCount > 0
                ? ` (${omittedRejectedCount} failed fits without orbital parameters omitted)`
                : ""
            }`
          : ""}
        . Vertical dashed guides mark the 63 d Gaia precession alias, 365.25 d parallax alias,
        and 2008 d DR4 baseline; the horizontal line marks the e = 0.985 vetting cut.
      </figcaption>
    </figure>
  );
}
