"use client";

import { useMemo, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import { fmtNum } from "@/lib/format";
import {
  DV_COLORS,
  clamp,
  createLinearScale,
  diamondPath,
  downloadSvgElement,
  squarePath,
  triangleUpPath,
} from "@/lib/charts";

export interface BenchmarkPullEntry {
  key?: string;
  name: string;
  source_id: string;
  period?: number;
  max_pull_sigma?: number | null;
  rms_mas?: number | null;
  verification_status?: string | null;
  verification_coverage?: string | null;
  pulls: {
    period?: number | null;
    eccentricity?: number | null;
    semi_major_axis?: number | null;
    inclination?: number | null;
    [key: string]: number | null | undefined;
  };
}

export interface BenchmarkPullChartProps {
  benchmarks: BenchmarkPullEntry[];
  figureNumber?: string | number;
  title?: string;
  showDownload?: boolean;
  className?: string;
}

interface PullMetricSpec {
  key: "period" | "eccentricity" | "semi_major_axis" | "inclination";
  label: string;
  color: string;
  shape: "circle" | "diamond" | "square" | "triangle";
  dy: number;
}

const PULL_METRICS: readonly PullMetricSpec[] = [
  { key: "period", label: "z(P)", color: DV_COLORS.blue, shape: "circle", dy: -11 },
  { key: "eccentricity", label: "z(e)", color: DV_COLORS.teal, shape: "diamond", dy: -3.7 },
  { key: "semi_major_axis", label: "z(a₀)", color: DV_COLORS.vermilion, shape: "square", dy: 3.7 },
  { key: "inclination", label: "z(i)", color: DV_COLORS.amber, shape: "triangle", dy: 11 },
];

const VIEW_W = 700;
const PLOT_X = 236;
const PLOT_W = 376;
const MAX_Z_X = PLOT_X + PLOT_W + 72;
const TOP_PAD = 34;
const ROW_H = 46;
const BOTTOM_PAD = 52;

function formatSignedSigma(val: number | null | undefined): string {
  if (typeof val !== "number" || !Number.isFinite(val)) return "n/a";
  const sign = val > 0 ? "+" : val < 0 ? "−" : "";
  return `${sign}${Math.abs(val).toFixed(2)}σ`;
}

function resolveCoverageGatedStatus(entry: BenchmarkPullEntry): string | null {
  const status = entry.verification_status;
  if (!status) return null;
  if (
    status === "PASS" &&
    entry.verification_coverage !== undefined &&
    entry.verification_coverage !== "COMPLETE"
  ) {
    return "Coverage unknown";
  }
  const sentenceCase: Record<string, string> = {
    PASS: "Pass",
    WARN: "Warn",
    FAIL: "Fail",
    UNAVAILABLE: "Unavailable",
    ERROR: "Error",
    NOT_APPLICABLE: "N/A",
  };
  return sentenceCase[status] ?? status;
}

export function BenchmarkPullChart({
  benchmarks,
  figureNumber,
  title = "Gaia DR4 NSS benchmark pull residuals",
  showDownload = true,
  className = "",
}: BenchmarkPullChartProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoomLimit, setZoomLimit] = useState<3 | 1.5>(3);
  const [hovered, setHovered] = useState<BenchmarkPullEntry | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [pinned, setPinned] = useState<BenchmarkPullEntry | null>(null);

  const { maxObservedAbsZ, hasFinitePulls } = useMemo(() => {
    let maxVal = 0;
    let found = false;
    for (const b of benchmarks) {
      if (typeof b.max_pull_sigma === "number" && Number.isFinite(b.max_pull_sigma)) {
        maxVal = Math.max(maxVal, Math.abs(b.max_pull_sigma));
        found = true;
      }
      for (const m of PULL_METRICS) {
        const v = b.pulls?.[m.key];
        if (typeof v === "number" && Number.isFinite(v)) {
          maxVal = Math.max(maxVal, Math.abs(v));
          found = true;
        }
      }
    }
    return { maxObservedAbsZ: maxVal, hasFinitePulls: found };
  }, [benchmarks]);

  const xScale = useMemo(
    () => createLinearScale([-zoomLimit, zoomLimit], [PLOT_X, PLOT_X + PLOT_W]),
    [zoomLimit]
  );

  const ticks = useMemo(() => {
    if (zoomLimit === 3) {
      return [-3, -2, -1, 0, 1, 2, 3];
    }
    return [-1.5, -1, -0.5, 0, 0.5, 1, 1.5];
  }, [zoomLimit]);

  const viewH = TOP_PAD + Math.max(benchmarks.length, 1) * ROW_H + BOTTOM_PAD;
  const plotBottom = TOP_PAD + benchmarks.length * ROW_H;

  if (benchmarks.length === 0 || !hasFinitePulls) {
    return (
      <figure
        className={`paper-avoid-break overflow-hidden rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] ${className}`}
      >
        <div className="border-b border-[var(--border-default,#e4e4e7)] px-4 py-3.5 sm:px-5">
          <div className="text-sm font-semibold text-[var(--ink-primary,#18181b)]">
            {figureNumber !== undefined ? (
              <span className="mr-1.5 font-semibold text-[var(--ink-secondary,#52525b)] tnum">
                Figure {figureNumber}.
              </span>
            ) : null}
            {title}
          </div>
        </div>
        <p className="bg-[var(--bg-subtle,#fafafa)]/50 px-4 py-8 text-center text-xs leading-5 text-[var(--ink-muted,#71717a)] sm:px-5">
          {benchmarks.length === 0
            ? "No Gaia DR4 NSS calibration benchmarks are available to plot."
            : `Published Gaia DR4 NSS parameter pull comparisons were not requested or are unavailable for the ${benchmarks.length} fitted benchmarks in this calibration snapshot.`}
        </p>
        <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
          {benchmarks.length === 0
            ? "N = 0 reference orbits."
            : `N = ${benchmarks.length} fitted reference orbits; published Gaia DR4 NSS pull comparisons are unavailable in this calibration snapshot.`}
        </figcaption>
      </figure>
    );
  }

  const active = hovered ?? pinned;
  const isPinnedActive =
    active !== null && pinned !== null && active.source_id === pinned.source_id;
  const activeStatus = active ? resolveCoverageGatedStatus(active) : null;

  const togglePin = (entry: BenchmarkPullEntry) => {
    setPinned((prev) => (prev?.source_id === entry.source_id ? null : entry));
  };

  return (
    <figure
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setPinned(null);
          setHovered(null);
        }
      }}
      className={`paper-avoid-break overflow-hidden rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] ${className}`}
    >
      {/* Header & Legend */}
      <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:px-5 sm:py-4">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold leading-5 text-[var(--ink-primary,#18181b)]">
            {figureNumber !== undefined ? (
              <span className="mr-1.5 font-semibold text-[var(--ink-secondary,#52525b)] tnum">
                Figure {figureNumber}.
              </span>
            ) : null}
            {title}
          </h3>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--ink-secondary,#52525b)]">
            {PULL_METRICS.map((m) => (
              <span key={m.key} className="inline-flex items-center gap-1.5">
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  {m.shape === "circle" ? (
                    <circle cx="5" cy="5" r="3.6" fill={m.color} />
                  ) : m.shape === "diamond" ? (
                    <path d={diamondPath(5, 5, 3.6)} fill={m.color} />
                  ) : m.shape === "square" ? (
                    <path d={squarePath(5, 5, 3.4)} fill={m.color} />
                  ) : (
                    <path d={triangleUpPath(5, 5.4, 3.5)} fill={m.color} />
                  )}
                </svg>
                {m.label}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5 text-[var(--ink-muted,#71717a)]">
              <span
                className="inline-block h-2.5 w-3.5 rounded-[2px] border border-[var(--border-default,#e4e4e7)] bg-[#f1f5f9]"
                aria-hidden="true"
              />
              ±1σ band
            </span>
          </div>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Axis range"
            className="inline-flex rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] p-0.5 text-xs tnum"
          >
            <button
              type="button"
              onClick={() => setZoomLimit(3)}
              aria-pressed={zoomLimit === 3}
              className={`rounded px-2 py-0.5 font-medium transition-colors ${
                zoomLimit === 3
                  ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)] ring-1 ring-inset ring-[var(--border-default,#e4e4e7)]"
                  : "text-[var(--ink-muted,#71717a)] hover:text-[var(--ink-primary,#18181b)]"
              }`}
            >
              ±3σ
            </button>
            <button
              type="button"
              onClick={() => setZoomLimit(1.5)}
              aria-pressed={zoomLimit === 1.5}
              className={`rounded px-2 py-0.5 font-medium transition-colors ${
                zoomLimit === 1.5
                  ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)] ring-1 ring-inset ring-[var(--border-default,#e4e4e7)]"
                  : "text-[var(--ink-muted,#71717a)] hover:text-[var(--ink-primary,#18181b)]"
              }`}
            >
              ±1.5σ
            </button>
          </div>

          {showDownload ? (
            <button
              type="button"
              onClick={() => downloadSvgElement(svgRef.current, "starbuster-benchmark-pulls.svg")}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)] hover:text-[var(--ink-primary,#18181b)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download SVG</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Fixed-layout Interactive Readout Bar */}
      <div
        aria-live="polite"
        className="flex min-h-[58px] items-center border-y border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs leading-5 tnum sm:h-[58px] sm:overflow-hidden sm:px-5 sm:py-0"
      >
        {active ? (
          <div className="flex w-full flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="min-w-0 flex-1 space-y-0.5 text-[var(--ink-secondary,#52525b)]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 sm:flex-nowrap sm:overflow-hidden">
                {isPinnedActive ? (
                  <span className="inline-flex h-5 shrink-0 items-center rounded border border-[var(--accent-border,#bfdbfe)] bg-[var(--accent-subtle,#eff6ff)] px-1.5 text-[11px] font-medium leading-none text-[var(--accent,#1d4ed8)]">
                    Pinned
                  </span>
                ) : null}
                <span className="shrink-0 font-semibold text-[var(--ink-primary,#18181b)]">
                  {active.name}
                </span>
                <code className="font-code shrink-0 text-[11px] text-[var(--ink-muted,#71717a)]">
                  {active.source_id}
                </code>
                {typeof active.rms_mas === "number" ? (
                  <span className="shrink-0">RMS = {fmtNum(active.rms_mas, 3)} mas</span>
                ) : null}
                {activeStatus ? (
                  <span className="min-w-0 truncate">
                    Verification:{" "}
                    <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                      {activeStatus}
                    </strong>
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 sm:flex-nowrap sm:overflow-hidden">
                <span className="shrink-0">
                  z(P) ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {formatSignedSigma(active.pulls?.period)}
                  </strong>
                </span>
                <span className="shrink-0">
                  z(e) ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {formatSignedSigma(active.pulls?.eccentricity)}
                  </strong>
                </span>
                <span className="shrink-0">
                  z(a₀) ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {formatSignedSigma(active.pulls?.semi_major_axis)}
                  </strong>
                </span>
                <span className="shrink-0">
                  z(i) ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {formatSignedSigma(active.pulls?.inclination)}
                  </strong>
                </span>
              </div>
            </div>
            <div className="flex h-6 shrink-0 items-center gap-2 whitespace-nowrap">
              {isPinnedActive ? (
                <button
                  type="button"
                  onClick={() => {
                    setPinned(null);
                    setHovered(null);
                  }}
                  aria-label="Unpin selected benchmark row"
                  className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-1.5 text-[11px] font-medium leading-none text-[var(--ink-secondary,#52525b)] hover:text-[var(--ink-primary,#18181b)]"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  <span>Unpin</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <span className="text-[var(--ink-muted,#71717a)] sm:line-clamp-2">
            Hover or tap a benchmark row to inspect individual orbital pull z-scores and fit RMS.
          </span>
        )}
      </div>

      {/* SVG Forest Plot */}
      <div className="overflow-x-auto px-2 pt-3 pb-2 sm:px-4">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${viewH}`}
          role="img"
          aria-label={`${title}. Symmetric pull residual forest plot from minus ${zoomLimit} sigma to plus ${zoomLimit} sigma for ${benchmarks.length} Gaia DR4 NSS orbits.`}
          onMouseLeave={() => setHovered(null)}
          className="block h-auto w-full min-w-[540px] select-none tnum"
        >
          {/* Headers */}
          <text
            x={PLOT_X - 10}
            y={21}
            textAnchor="end"
            fontSize="11"
            fontWeight="500"
            fill={DV_COLORS.inkSecondary}
          >
            DR4 NSS benchmark
          </text>
          <text
            x={MAX_Z_X}
            y={21}
            textAnchor="end"
            fontSize="11"
            fontWeight="500"
            fill={DV_COLORS.inkSecondary}
          >
            Max |z|
          </text>

          {/* Plot canvas */}
          <rect
            x={PLOT_X}
            y={TOP_PAD}
            width={PLOT_W}
            height={benchmarks.length * ROW_H}
            fill={DV_COLORS.bgCanvas}
          />

          {/* Shaded +-1 sigma band */}
          <rect
            x={xScale(-1)}
            y={TOP_PAD}
            width={xScale(1) - xScale(-1)}
            height={benchmarks.length * ROW_H}
            fill="#f1f5f9"
          />

          {/* Vertical sigma gridlines */}
          {ticks.map((z) => {
            const x = xScale(z);
            const isZero = z === 0;
            const isTwo = Math.abs(z) === 2;
            return (
              <g key={`z-${z}`} pointerEvents="none">
                <line
                  x1={x}
                  x2={x}
                  y1={TOP_PAD}
                  y2={plotBottom}
                  stroke={isZero ? DV_COLORS.axis : DV_COLORS.grid}
                  strokeWidth={isZero ? "1.2" : "0.85"}
                  strokeDasharray={isTwo ? "3 3" : undefined}
                />
                <line
                  x1={x}
                  x2={x}
                  y1={plotBottom}
                  y2={plotBottom + 5}
                  stroke={DV_COLORS.axis}
                  strokeWidth="1"
                />
                <text
                  x={x}
                  y={plotBottom + 20}
                  textAnchor="middle"
                  fontSize="11.5"
                  fill={isZero ? DV_COLORS.inkPrimary : DV_COLORS.inkSecondary}
                >
                  {z > 0 ? `+${z}σ` : z < 0 ? `−${Math.abs(z)}σ` : "0"}
                </text>
              </g>
            );
          })}

          {/* Horizontal row dividers & data rows */}
          {benchmarks.map((b, idx) => {
            const rowKey = b.source_id || b.key || String(idx);
            const rowTop = TOP_PAD + idx * ROW_H;
            const rowCy = rowTop + ROW_H / 2;
            const xZero = xScale(0);
            const isActive = active?.source_id === b.source_id;
            const isFocused = focusedId === rowKey;
            const maxZ =
              typeof b.max_pull_sigma === "number" && Number.isFinite(b.max_pull_sigma)
                ? b.max_pull_sigma
                : null;

            return (
              <g
                key={rowKey}
                tabIndex={0}
                role="button"
                aria-label={`${b.name}: z(P) ${formatSignedSigma(b.pulls?.period)}, z(e) ${formatSignedSigma(b.pulls?.eccentricity)}, z(a0) ${formatSignedSigma(b.pulls?.semi_major_axis)}, z(i) ${formatSignedSigma(b.pulls?.inclination)}. Press Space or Enter to pin.`}
                onMouseEnter={() => setHovered(b)}
                onFocus={() => {
                  setFocusedId(rowKey);
                  setHovered(b);
                }}
                onBlur={() => {
                  setFocusedId(null);
                  setHovered(null);
                }}
                onClick={() => togglePin(b)}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    togglePin(b);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                {/* Hover / keyboard focus highlight */}
                <rect
                  x={4}
                  y={rowTop + 1}
                  width={VIEW_W - 8}
                  height={ROW_H - 2}
                  rx={3}
                  fill={isActive ? DV_COLORS.bgSubtle : "transparent"}
                  fillOpacity={isActive ? 0.85 : 0}
                  stroke={isFocused ? DV_COLORS.accent : "none"}
                  strokeWidth={isFocused ? "1.8" : "0"}
                />

                {/* Row separator */}
                {idx > 0 ? (
                  <line
                    x1={PLOT_X}
                    x2={PLOT_X + PLOT_W}
                    y1={rowTop}
                    y2={rowTop}
                    stroke={DV_COLORS.grid}
                    strokeWidth="0.7"
                  />
                ) : null}

                {/* Benchmark label & period subline */}
                <text
                  x={PLOT_X - 10}
                  y={rowCy - 2}
                  textAnchor="end"
                  fontSize="11.5"
                  fontWeight="500"
                  fill={isActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                >
                  {b.name}
                </text>
                {typeof b.period === "number" && Number.isFinite(b.period) ? (
                  <text
                    x={PLOT_X - 10}
                    y={rowCy + 13}
                    textAnchor="end"
                    fontSize="10.2"
                    fill={DV_COLORS.inkMuted}
                  >
                    P = {b.period >= 100 ? b.period.toFixed(1) : b.period.toFixed(2)} d
                  </text>
                ) : null}

                {/* Pull stems and markers */}
                {PULL_METRICS.map((m) => {
                  const val = b.pulls?.[m.key];
                  if (typeof val !== "number" || !Number.isFinite(val)) return null;
                  const clipped = Math.abs(val) > zoomLimit;
                  const clamped = clamp(val, -zoomLimit, zoomLimit);
                  const px = xScale(clamped);
                  const py = rowCy + m.dy;
                  const r = isActive ? 4.3 : 3.6;

                  return (
                    <g key={`${rowKey}-${m.key}`}>
                      <line
                        x1={xZero}
                        x2={px}
                        y1={py}
                        y2={py}
                        stroke={m.color}
                        strokeWidth={isActive ? "1.6" : "1.15"}
                        strokeDasharray={clipped ? "2 2" : undefined}
                        opacity="0.75"
                      />
                      {clipped ? (
                        <path
                          d={
                            val > 0
                              ? `M${(px - 6).toFixed(1)},${(py - 3.5).toFixed(1)} L${px.toFixed(1)},${py.toFixed(1)} L${(px - 6).toFixed(1)},${(py + 3.5).toFixed(1)} Z`
                              : `M${(px + 6).toFixed(1)},${(py - 3.5).toFixed(1)} L${px.toFixed(1)},${py.toFixed(1)} L${(px + 6).toFixed(1)},${(py + 3.5).toFixed(1)} Z`
                          }
                          fill={m.color}
                        />
                      ) : m.shape === "circle" ? (
                        <circle
                          cx={px}
                          cy={py}
                          r={r}
                          fill={m.color}
                          stroke="#ffffff"
                          strokeWidth="0.9"
                        />
                      ) : m.shape === "diamond" ? (
                        <path
                          d={diamondPath(px, py, r)}
                          fill={m.color}
                          stroke="#ffffff"
                          strokeWidth="0.9"
                        />
                      ) : m.shape === "square" ? (
                        <path
                          d={squarePath(px, py, r)}
                          fill={m.color}
                          stroke="#ffffff"
                          strokeWidth="0.9"
                        />
                      ) : (
                        <path
                          d={triangleUpPath(px, py, r)}
                          fill={m.color}
                          stroke="#ffffff"
                          strokeWidth="0.9"
                        />
                      )}
                    </g>
                  );
                })}

                {/* Right-side exact max |z| annotation */}
                <text
                  x={MAX_Z_X}
                  y={rowCy + 4}
                  textAnchor="end"
                  fontSize="11.5"
                  fontWeight="600"
                  fill={DV_COLORS.inkPrimary}
                >
                  {maxZ !== null ? `${maxZ.toFixed(2)}σ` : "—"}
                </text>
              </g>
            );
          })}

          {/* Plot box border */}
          <rect
            x={PLOT_X}
            y={TOP_PAD}
            width={PLOT_W}
            height={benchmarks.length * ROW_H}
            fill="none"
            stroke={DV_COLORS.axis}
            strokeWidth="1"
            pointerEvents="none"
          />

          {/* X axis label */}
          <text
            x={PLOT_X + PLOT_W / 2}
            y={viewH - 8}
            textAnchor="middle"
            fontSize="12"
            fontWeight="500"
            fill={DV_COLORS.inkPrimary}
          >
            Normalized pull residual z = (θ_fit − θ_DR4) / σ_comb
          </text>
        </svg>
        <p className="no-print mt-1 px-2 text-[11px] text-[var(--ink-muted,#71717a)] sm:hidden">
          Swipe horizontally to view full benchmark pull residuals.
        </p>
      </div>

      {/* Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
        Blind solver parameter pull z-scores against published Gaia DR4 non-single-star orbits (N ={" "}
        {benchmarks.length}; maximum |z| across all orbital parameters ={" "}
        {maxObservedAbsZ.toFixed(2)}σ). Shaded vertical band denotes ±1σ agreement. Near-circular
        reference orbits omit undefined eccentricity pulls (shown as n/a on focus).
      </figcaption>
    </figure>
  );
}
