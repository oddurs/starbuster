"use client";

import { useMemo, useRef, useState } from "react";
import { Download, X } from "lucide-react";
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

const STRONG_CORR_THRESHOLD = 0.5;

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
    marginalized_student_t_is: "Marginalized Student-t importance sampling",
    marginalized_joint_student_t_is: "7D marginalized Student-t IS",
    marginalized_joint_demc: "7D marginalized DE-MC",
    goodman_weare_mcmc: "Goodman–Weare ensemble MCMC",
    marginalized_goodman_weare_mcmc: "Marginalized Goodman–Weare MCMC",
    emcee: "Affine-invariant ensemble MCMC",
    ensemble_mcmc: "Affine-invariant ensemble MCMC",
    mcmc: "Ensemble MCMC",
  };
  if (known[method]) return known[method];
  const cleaned = method.replace(/_/g, " ").trim();
  return cleaned.length > 0 ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : method;
}

function formatSignedR(r: number, digits = 3): string {
  const sign = r > 0 ? "+" : r < 0 ? "−" : "";
  return `${sign}${Math.abs(r).toFixed(digits)}`;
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
  const [focused, setFocused] = useState<{ i: number; j: number } | null>(null);
  const [pinned, setPinned] = useState<{ i: number; j: number } | null>(null);
  const [highlightStrong, setHighlightStrong] = useState(false);

  const n = Math.min(paramNames.length, matrix.length);
  const names = useMemo(() => paramNames.slice(0, n), [paramNames, n]);

  const strongPairs = useMemo(() => {
    const out: Array<{ i: number; j: number; r: number }> = [];
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const val = Number(matrix[i]?.[j] ?? Number.NaN);
        if (Number.isFinite(val) && Math.abs(val) >= STRONG_CORR_THRESHOLD) {
          out.push({ i, j, r: val });
        }
      }
    }
    return out.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
  }, [matrix, n]);

  if (n === 0) {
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
        <p className="bg-[var(--bg-subtle,#fafafa)]/50 px-4 py-8 text-center text-xs text-[var(--ink-muted,#71717a)] sm:px-5">
          No posterior correlation matrix is available for this solution.
        </p>
        <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs text-[var(--ink-muted,#71717a)] tnum sm:px-5">
          N = 0 parameters.
        </figcaption>
      </figure>
    );
  }

  const active = hovered ?? pinned;
  const isPinnedActive =
    active !== null && pinned !== null && active.i === pinned.i && active.j === pinned.j;
  const isActiveFocused =
    active !== null && focused !== null && active.i === focused.i && active.j === focused.j;
  const activeVal =
    active !== null ? Number(matrix[active.i]?.[active.j] ?? Number.NaN) : null;
  const activeIsStrong =
    active !== null &&
    active.i !== active.j &&
    activeVal !== null &&
    Number.isFinite(activeVal) &&
    Math.abs(activeVal) >= STRONG_CORR_THRESHOLD;

  const cellSize = 44;
  const labelLeft = 66;
  const labelTop = 48;
  const rightPad = 18;
  const gridPx = n * cellSize;
  const legendTop = labelTop + gridPx + 30;
  const viewW = labelLeft + gridPx + rightPad;
  const viewH = legendTop + 42;

  const legendBarW = Math.min(260, gridPx);
  const legendBarX = labelLeft + (gridPx - legendBarW) / 2;
  const legendTicks = [-1, -0.5, 0, 0.5, 1];

  const hasValidEss = typeof ess === "number" && Number.isFinite(ess);

  const togglePin = (cell: { i: number; j: number }) => {
    setPinned((prev) => (prev && prev.i === cell.i && prev.j === cell.j ? null : cell));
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
      {/* Header & Controls */}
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
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ink-muted,#71717a)] tnum">
            <span>
              {n} × {n} Pearson correlation coefficients
            </span>
            {method ? <span>{formatMethodLabel(method)}</span> : null}
            {hasValidEss ? (
              <span className={ess < 100 ? "font-medium text-[#b84b00]" : undefined}>
                ESS {Math.round(ess)}
                {ess < 100 ? " (low)" : ""}
              </span>
            ) : null}
          </div>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setHighlightStrong((v) => !v)}
            aria-pressed={highlightStrong}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors tnum ${
              highlightStrong
                ? "border-[var(--accent,#1d4ed8)] bg-[var(--accent-subtle,#eff6ff)] text-[var(--accent,#1d4ed8)]"
                : "border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)] hover:text-[var(--ink-primary,#18181b)]"
            }`}
          >
            Highlight |r| ≥ 0.5 ({strongPairs.length})
          </button>

          {showDownload ? (
            <button
              type="button"
              onClick={() =>
                downloadSvgElement(
                  svgRef.current,
                  sourceId
                    ? `starbuster-correlation-${sourceId}.svg`
                    : "starbuster-correlation-matrix.svg"
                )
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)] hover:text-[var(--ink-primary,#18181b)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download SVG</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Exact Pearson r Interactive Readout Bar */}
      <div
        aria-live="polite"
        className="flex min-h-[44px] items-center border-y border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs leading-5 tnum sm:h-[44px] sm:overflow-hidden sm:px-5 sm:py-0"
      >
        {active !== null && activeVal !== null && Number.isFinite(activeVal) ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 sm:flex-nowrap">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 text-[var(--ink-secondary,#52525b)] sm:flex-nowrap sm:overflow-hidden">
              {isPinnedActive ? (
                <span className="inline-flex h-5 shrink-0 items-center rounded border border-[var(--accent-border,#bfdbfe)] bg-[var(--accent-subtle,#eff6ff)] px-1.5 text-[11px] font-medium leading-none text-[var(--accent,#1d4ed8)]">
                  Pinned
                </span>
              ) : null}
              <span className="min-w-0 truncate">
                <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                  {paramMeta(names[active.i]).full}
                </strong>{" "}
                ×{" "}
                <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                  {paramMeta(names[active.j]).full}
                </strong>
              </span>
              {activeIsStrong ? (
                <span className="shrink-0 font-medium text-[#b84b00]">
                  Strong degeneracy (|r| ≥ 0.5)
                </span>
              ) : null}
            </div>
            <div className="flex h-6 shrink-0 items-center gap-2 whitespace-nowrap">
              <span className="font-semibold text-[var(--ink-primary,#18181b)]">
                r = {formatSignedR(activeVal, 3)}
              </span>
              {isPinnedActive ? (
                <button
                  type="button"
                  onClick={() => {
                    setPinned(null);
                    setHovered(null);
                  }}
                  aria-label="Unpin selected correlation cell"
                  className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-1.5 text-[11px] font-medium leading-none text-[var(--ink-secondary,#52525b)] hover:text-[var(--ink-primary,#18181b)]"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  <span>Unpin</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : highlightStrong ? (
          <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-[var(--ink-secondary,#52525b)] sm:flex-nowrap sm:overflow-hidden">
            {strongPairs.length > 0 ? (
              <>
                <span className="shrink-0 font-medium text-[var(--ink-primary,#18181b)]">
                  {strongPairs.length} off-diagonal{" "}
                  {strongPairs.length === 1 ? "pair" : "pairs"} with |r| ≥ 0.5:
                </span>
                {strongPairs.slice(0, 3).map((pair) => (
                  <span key={`${pair.i}-${pair.j}`} className="shrink-0">
                    {paramMeta(names[pair.i]).symbol} × {paramMeta(names[pair.j]).symbol} ={" "}
                    <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                      {formatSignedR(pair.r, 2)}
                    </strong>
                  </span>
                ))}
              </>
            ) : (
              <span className="min-w-0 truncate text-[var(--ink-muted,#71717a)]">
                No off-diagonal parameter pairs exceed |r| ≥ 0.5 in this posterior matrix.
              </span>
            )}
          </div>
        ) : (
          <span className="text-[var(--ink-muted,#71717a)] sm:truncate">
            Hover or tap any matrix cell to inspect the exact Pearson correlation r; toggle
            Highlight |r| ≥ 0.5 to isolate strong parameter degeneracies.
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
          onMouseLeave={() => setHovered(null)}
          className="mx-auto block h-auto w-full min-w-[460px] max-w-[660px] select-none tnum"
        >
          {/* Top column axis ticks and labels */}
          {names.map((name, j) => {
            const cx = labelLeft + j * cellSize + cellSize / 2;
            const isColActive = active?.j === j;
            return (
              <g key={`col-${name}-${j}`}>
                <line
                  x1={cx}
                  x2={cx}
                  y1={labelTop - 6}
                  y2={labelTop}
                  stroke={isColActive ? DV_COLORS.accent : DV_COLORS.axis}
                  strokeWidth={isColActive ? "1.6" : "0.9"}
                />
                <text
                  x={cx}
                  y={labelTop - 13}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="500"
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
            const isRowActive = active?.i === i;
            return (
              <g key={`row-${name}-${i}`}>
                <line
                  x1={labelLeft - 6}
                  x2={labelLeft}
                  y1={cy}
                  y2={cy}
                  stroke={isRowActive ? DV_COLORS.accent : DV_COLORS.axis}
                  strokeWidth={isRowActive ? "1.6" : "0.9"}
                />
                <text
                  x={labelLeft - 11}
                  y={cy + 4}
                  textAnchor="end"
                  fontSize="12"
                  fontWeight="500"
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
              const isHover = active?.i === i && active?.j === j;
              const isFocusedCell = focused?.i === i && focused?.j === j;
              const isStrongCell =
                !isDiag && isFiniteVal && Math.abs(rawVal) >= STRONG_CORR_THRESHOLD;
              const isDimmed = highlightStrong && !isStrongCell && !isHover && !isFocusedCell;

              const x = labelLeft + j * cellSize;
              const y = labelTop + i * cellSize;

              const colorPair = isDiag
                ? { fill: "#f4f4f5", textColor: DV_HEX.inkSecondary }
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
                  aria-label={`Correlation between ${paramMeta(rowName).full} and ${paramMeta(colName).full}: ${isFiniteVal ? rawVal.toFixed(3) : "unavailable"}. Press Space or Enter to pin.`}
                  onMouseEnter={() => setHovered({ i, j })}
                  onFocus={() => {
                    setFocused({ i, j });
                    setHovered({ i, j });
                  }}
                  onBlur={() => {
                    setFocused(null);
                    setHovered(null);
                  }}
                  onClick={() => togglePin({ i, j })}
                  onKeyDown={(e) => {
                    if (e.key === " " || e.key === "Enter") {
                      e.preventDefault();
                      togglePin({ i, j });
                    }
                  }}
                  className="cursor-crosshair focus:outline-none"
                >
                  <rect
                    x={x}
                    y={y}
                    width={cellSize}
                    height={cellSize}
                    fill={colorPair.fill}
                    fillOpacity={isDimmed ? (isDiag ? 0.55 : 0.16) : 1}
                    stroke={
                      isFocusedCell
                        ? DV_COLORS.accent
                        : isHover
                          ? DV_COLORS.inkPrimary
                          : highlightStrong && isStrongCell
                            ? DV_COLORS.inkPrimary
                            : "#ffffff"
                    }
                    strokeWidth={
                      isFocusedCell
                        ? "2.2"
                        : isHover
                          ? "2"
                          : highlightStrong && isStrongCell
                            ? "1.35"
                            : "1"
                    }
                  />
                  <text
                    x={x + cellSize / 2}
                    y={y + cellSize / 2 + 4}
                    textAnchor="middle"
                    fontSize="11.2"
                    fontWeight="500"
                    fill={colorPair.textColor}
                    opacity={isDimmed ? 0.24 : 1}
                  >
                    {formattedVal}
                  </text>
                </g>
              );
            })
          )}

          {/* Row + column crosshair highlight overlay (non-exported) */}
          {active !== null ? (
            <g data-export-ignore="true" pointerEvents="none">
              <rect
                x={labelLeft}
                y={labelTop + active.i * cellSize}
                width={gridPx}
                height={cellSize}
                fill={DV_COLORS.accent}
                fillOpacity="0.06"
                stroke={DV_COLORS.accent}
                strokeWidth="1.2"
                strokeOpacity="0.55"
              />
              <rect
                x={labelLeft + active.j * cellSize}
                y={labelTop}
                width={cellSize}
                height={gridPx}
                fill={DV_COLORS.accent}
                fillOpacity="0.06"
                stroke={DV_COLORS.accent}
                strokeWidth="1.2"
                strokeOpacity="0.55"
              />
              <rect
                x={labelLeft + active.j * cellSize + 0.75}
                y={labelTop + active.i * cellSize + 0.75}
                width={cellSize - 1.5}
                height={cellSize - 1.5}
                fill="none"
                stroke={isActiveFocused ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                strokeWidth="2"
              />
            </g>
          ) : null}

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
              fontSize="11"
              fill={DV_COLORS.inkSecondary}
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
                    y={27}
                    textAnchor={tick === -1 ? "start" : tick === 1 ? "end" : "middle"}
                    fontSize="10.5"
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
        <p className="no-print mt-1 px-2 text-[11px] text-[var(--ink-muted,#71717a)] sm:hidden">
          Swipe horizontally to view all parameters in the correlation matrix.
        </p>
      </div>

      {/* Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
        Symmetric {n} × {n} posterior Pearson correlation matrix
        {sourceId ? (
          <>
            {" "}
            for Gaia DR4 <code className="font-code text-[11px]">{sourceId}</code>
          </>
        ) : null}
        {method ? ` (${formatMethodLabel(method)}` : ""}
        {hasValidEss ? `${method ? ", " : " ("}ESS = ${Math.round(ess)}` : ""}
        {method || hasValidEss ? ")" : ""}. Color encoding spans −1.0 (blue) through 0.0 (white) to
        +1.0 (vermilion); diagonal self-correlations are shown in neutral gray.
      </figcaption>
    </figure>
  );
}
