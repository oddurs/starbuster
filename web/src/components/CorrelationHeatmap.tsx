"use client";

import { useRef, useState } from "react";
import { Download } from "lucide-react";
import {
  DV_COLORS,
  DV_HEX,
  divergingCorrelationColor,
  downloadSvgElement,
} from "@/lib/charts";

export interface CorrelationHeatmapProps {
  paramNames: string[];
  matrix: number[][];
  ess?: number | null;
  method?: string | null;
  figureNumber?: string | number;
  title?: string;
  sourceId?: string;
  showDownload?: boolean;
  className?: string;
}

const PARAM_LABELS: Record<string, { symbol: string; full: string }> = {
  period: { symbol: "P", full: "Orbital period P" },
  P: { symbol: "P", full: "Orbital period P" },
  eccentricity: { symbol: "e", full: "Eccentricity e" },
  e: { symbol: "e", full: "Eccentricity e" },
  t_periastron: { symbol: "T₀", full: "Periastron epoch T₀" },
  T0: { symbol: "T₀", full: "Periastron epoch T₀" },
  semi_major_axis: { symbol: "a₀", full: "Photocenter semi-major axis a₀" },
  a0: { symbol: "a₀", full: "Photocenter semi-major axis a₀" },
  inclination: { symbol: "i", full: "Inclination i" },
  i: { symbol: "i", full: "Inclination i" },
  arg_periastron: { symbol: "ω", full: "Argument of periastron ω" },
  omega: { symbol: "ω", full: "Argument of periastron ω" },
  pos_ascending_node: { symbol: "Ω", full: "Ascending node Ω" },
  Omega: { symbol: "Ω", full: "Ascending node Ω" },
  parallax: { symbol: "ϖ", full: "Parallax ϖ" },
  pmra: { symbol: "μ_α*", full: "Proper motion μ_α*" },
  pmdec: { symbol: "μ_δ", full: "Proper motion μ_δ" },
  jitter: { symbol: "σ_jit", full: "Excess jitter σ_jit" },
  gamma_kms: { symbol: "γ", full: "Systemic radial velocity γ" },
  semi_amplitude_kms: { symbol: "K₁", full: "RV semi-amplitude K₁" },
  accel_ra: { symbol: "a_α*", full: "RA acceleration a_α*" },
  accel_dec: { symbol: "a_δ", full: "Dec acceleration a_δ" },
  accel_mag: { symbol: "|a|", full: "Outer acceleration |a|" },
  mass_function: { symbol: "f(M)", full: "Astrometric mass function f(M)" },
  m2: { symbol: "M₂", full: "Companion mass M₂" },
};

function paramMeta(name: string): { symbol: string; full: string } {
  return PARAM_LABELS[name] ?? { symbol: name.replace(/_/g, " "), full: name.replace(/_/g, " ") };
}

function formatMethodLabel(method: string): string {
  const known: Record<string, string> = {
    student_t_is: "Student-t importance sampling",
    student_t_importance: "Student-t importance sampling",
    emcee: "Affine-invariant ensemble MCMC",
    ensemble_mcmc: "Affine-invariant ensemble MCMC",
    mcmc: "Ensemble MCMC",
  };
  return known[method] ?? method.replace(/_/g, " ");
}

export function CorrelationHeatmap({
  paramNames,
  matrix,
  ess,
  method,
  figureNumber,
  title = "Posterior parameter correlation matrix",
  sourceId,
  showDownload = true,
  className = "",
}: CorrelationHeatmapProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hovered, setHovered] = useState<{ i: number; j: number } | null>(null);

  const n = Math.min(paramNames.length, matrix.length);

  if (n === 0) {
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
          No posterior correlation matrix is available for this solution.
        </p>
        <figcaption className="mt-3 text-xs text-[var(--ink-muted,#71717a)] tnum">
          N = 0 parameters.
        </figcaption>
      </figure>
    );
  }

  const names = paramNames.slice(0, n);
  const activeVal =
    hovered !== null ? Number(matrix[hovered.i]?.[hovered.j] ?? Number.NaN) : null;

  const cellSize = 44;
  const labelLeft = 62;
  const labelTop = 44;
  const rightPad = 18;
  const gridPx = n * cellSize;
  const legendTop = labelTop + gridPx + 30;
  const viewW = labelLeft + gridPx + rightPad;
  const viewH = legendTop + 40;

  const legendBarW = Math.min(260, gridPx);
  const legendBarX = labelLeft + (gridPx - legendBarW) / 2;
  const legendTicks = [-1, -0.5, 0, 0.5, 1];

  const hasValidEss = typeof ess === "number" && Number.isFinite(ess);

  return (
    <figure
      className={`rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] ${className}`}
    >
      {/* Header & Metadata */}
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
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ink-muted,#71717a)] tnum">
            <span>
              {n} × {n} Pearson correlation coefficients
            </span>
            {method ? <span>{formatMethodLabel(method)}</span> : null}
            {hasValidEss ? (
              <span
                className={
                  ess < 100 ? "font-medium text-[var(--dv-vermilion,#d55e00)]" : undefined
                }
              >
                ESS {Math.round(ess)}
                {ess < 100 ? " (low)" : ""}
              </span>
            ) : null}
          </div>
        </div>

        {showDownload ? (
          <button
            type="button"
            onClick={() =>
              downloadSvgElement(
                svgRef.current,
                sourceId
                  ? `stjarna-correlation-${sourceId}.svg`
                  : "stjarna-correlation-matrix.svg"
              )
            }
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)] hover:text-[var(--ink-primary,#18181b)]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download SVG</span>
          </button>
        ) : null}
      </div>

      {/* Exact Pearson r Interactive Readout Bar */}
      <div
        aria-live="polite"
        className="border-y border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs tnum sm:px-5"
      >
        {hovered !== null && activeVal !== null && Number.isFinite(activeVal) ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span className="text-[var(--ink-secondary,#52525b)]">
              <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                {paramMeta(names[hovered.i]).full}
              </strong>{" "}
              ×{" "}
              <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                {paramMeta(names[hovered.j]).full}
              </strong>
            </span>
            <span className="font-semibold text-[var(--ink-primary,#18181b)]">
              r = {activeVal > 0 ? "+" : activeVal < 0 ? "−" : ""}
              {Math.abs(activeVal).toFixed(3)}
            </span>
          </div>
        ) : (
          <span className="text-[var(--ink-muted,#71717a)]">
            Hover or focus any matrix cell to inspect the exact Pearson correlation coefficient r.
          </span>
        )}
      </div>

      {/* Responsive SVG Heatmap */}
      <div className="overflow-x-auto px-3 pt-3 pb-2 sm:px-5">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${viewW} ${viewH}`}
          role="img"
          aria-label={`${title}. ${n} by ${n} symmetric Pearson correlation matrix using a diverging blue to vermilion scale.`}
          className="mx-auto block h-auto w-full min-w-[440px] max-w-[660px] tnum"
        >
          {/* Top column axis ticks and labels */}
          {names.map((name, j) => {
            const cx = labelLeft + j * cellSize + cellSize / 2;
            const isColActive = hovered?.j === j;
            return (
              <g key={`col-${name}-${j}`}>
                <line
                  x1={cx}
                  x2={cx}
                  y1={labelTop - 6}
                  y2={labelTop}
                  stroke={isColActive ? DV_COLORS.inkPrimary : DV_COLORS.axis}
                  strokeWidth={isColActive ? "1.3" : "0.9"}
                />
                <text
                  x={cx}
                  y={labelTop - 12}
                  textAnchor="middle"
                  fontSize="11.5"
                  fontWeight={isColActive ? "700" : "500"}
                  fill={isColActive ? DV_COLORS.accent : DV_COLORS.inkSecondary}
                >
                  {paramMeta(name).symbol}
                </text>
              </g>
            );
          })}

          {/* Left row axis ticks and labels */}
          {names.map((name, i) => {
            const cy = labelTop + i * cellSize + cellSize / 2;
            const isRowActive = hovered?.i === i;
            return (
              <g key={`row-${name}-${i}`}>
                <line
                  x1={labelLeft - 6}
                  x2={labelLeft}
                  y1={cy}
                  y2={cy}
                  stroke={isRowActive ? DV_COLORS.inkPrimary : DV_COLORS.axis}
                  strokeWidth={isRowActive ? "1.3" : "0.9"}
                />
                <text
                  x={labelLeft - 11}
                  y={cy + 4}
                  textAnchor="end"
                  fontSize="11.5"
                  fontWeight={isRowActive ? "700" : "500"}
                  fill={isRowActive ? DV_COLORS.accent : DV_COLORS.inkSecondary}
                >
                  {paramMeta(name).symbol}
                </text>
              </g>
            );
          })}

          {/* Matrix cells */}
          {names.map((rowName, i) =>
            names.map((colName, j) => {
              const rawVal = Number(matrix[i]?.[j] ?? Number.NaN);
              const isFiniteVal = Number.isFinite(rawVal);
              const isDiag = i === j;
              const isHover = hovered?.i === i && hovered?.j === j;
              const x = labelLeft + j * cellSize;
              const y = labelTop + i * cellSize;

              const colorPair = isDiag
                ? { fill: "#f4f4f5", textColor: DV_HEX.inkMuted }
                : isFiniteVal
                  ? divergingCorrelationColor(rawVal)
                  : { fill: "#fafafa", textColor: DV_HEX.inkMuted };

              const formattedVal = isFiniteVal
                ? isDiag
                  ? "1.00"
                  : `${rawVal < -0.005 ? "−" : ""}${Math.abs(rawVal).toFixed(2)}`
                : "—";

              return (
                <g
                  key={`cell-${rowName}-${colName}-${i}-${j}`}
                  tabIndex={0}
                  role="button"
                  aria-label={`Correlation between ${paramMeta(rowName).full} and ${paramMeta(colName).full}: ${isFiniteVal ? rawVal.toFixed(3) : "unavailable"}`}
                  onMouseEnter={() => setHovered({ i, j })}
                  onFocus={() => setHovered({ i, j })}
                  onMouseLeave={() => setHovered(null)}
                  className="cursor-crosshair outline-none"
                >
                  <rect
                    x={x}
                    y={y}
                    width={cellSize}
                    height={cellSize}
                    fill={colorPair.fill}
                    stroke={isHover ? DV_COLORS.inkPrimary : "#ffffff"}
                    strokeWidth={isHover ? "2" : "1"}
                  />
                  <text
                    x={x + cellSize / 2}
                    y={y + cellSize / 2 + 4}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={isHover ? "700" : isDiag ? "500" : "500"}
                    fill={colorPair.textColor}
                  >
                    {formattedVal}
                  </text>
                </g>
              );
            })
          )}

          {/* Crisp outer matrix frame */}
          <rect
            x={labelLeft}
            y={labelTop}
            width={gridPx}
            height={gridPx}
            fill="none"
            stroke={DV_COLORS.axis}
            strokeWidth="1"
            pointerEvents="none"
          />

          {/* Diverging colorblind-safe colorbar legend */}
          <g transform={`translate(${legendBarX}, ${legendTop})`}>
            <text
              x={legendBarW / 2}
              y={-7}
              textAnchor="middle"
              fontSize="10.5"
              fill={DV_COLORS.inkMuted}
            >
              Pearson correlation r
            </text>
            {Array.from({ length: 40 }, (_, idx) => {
              const rVal = -1 + (idx / 39) * 2;
              const segW = legendBarW / 40;
              return (
                <rect
                  key={`cb-${idx}`}
                  x={idx * segW}
                  y={0}
                  width={segW + 0.5}
                  height={11}
                  fill={divergingCorrelationColor(rVal).fill}
                />
              );
            })}
            <rect
              x={0}
              y={0}
              width={legendBarW}
              height={11}
              fill="none"
              stroke={DV_COLORS.axis}
              strokeWidth="0.75"
            />
            {legendTicks.map((tick) => {
              const tx = ((tick + 1) / 2) * legendBarW;
              return (
                <g key={`lbt-${tick}`}>
                  <line
                    x1={tx}
                    x2={tx}
                    y1={11}
                    y2={15}
                    stroke={DV_COLORS.axis}
                    strokeWidth="0.85"
                  />
                  <text
                    x={tx}
                    y={26}
                    textAnchor={tick === -1 ? "start" : tick === 1 ? "end" : "middle"}
                    fontSize="10"
                    fill={DV_COLORS.inkSecondary}
                  >
                    {tick > 0
                      ? `+${tick.toFixed(1)}`
                      : tick < 0
                        ? `−${Math.abs(tick).toFixed(1)}`
                        : "0.0"}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      {/* Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
        Symmetric {n} × {n} posterior Pearson correlation matrix
        {sourceId ? (
          <>
            {" "}
            for Gaia DR4 <code className="font-code text-[11px]">{sourceId}</code>
          </>
        ) : null}
        {method ? ` (${formatMethodLabel(method)}` : ""}
        {hasValidEss ? `${method ? ", " : " ("}ESS = ${Math.round(ess)}` : ""}
        {method || hasValidEss ? ")" : ""}. Color encoding spans −1.0 (blue) through 0.0 (white)
        to +1.0 (vermilion); diagonal self-correlations are shown in neutral gray.
      </figcaption>
    </figure>
  );
}
