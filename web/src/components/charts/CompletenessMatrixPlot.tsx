"use client";

import { useMemo, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import {
  DV_COLORS,
  downloadSvgElement,
  sequentialCompletenessColor,
} from "@/lib/charts";

export interface CompletenessCell {
  period_d: number;
  snr: number;
  eccentricity?: number;
  n_trials: number;
  n_recovered: number;
  completeness?: number;
  rate?: number;
}

export interface CompletenessData {
  n_injections?: number;
  n_injected?: number;
  n_recovered: number;
  overall?: number;
  overall_rate?: number;
  by_snr?: Record<string, number>;
  by_period_d?: Record<string, number>;
  cells: CompletenessCell[];
}

export interface CompletenessMatrixPlotProps {
  completeness: CompletenessData;
  figureNumber?: string | number;
  title?: string;
  showDownload?: boolean;
  className?: string;
}

interface AggregatedCell {
  period: number;
  snr: number;
  nTrials: number;
  nRecovered: number;
  rate: number;
  slices: Array<{ ecc: number; nRecovered: number; nTrials: number }>;
}

const VIEW_W = 680;
const GRID_X = 96;
const GRID_Y = 42;
const CELL_H = 58;
const MARGINAL_GAP = 14;
const MARGINAL_COL_W = 100;
const MARGINAL_ROW_H = 48;

export function CompletenessMatrixPlot({
  completeness,
  figureNumber,
  title = "Injection-recovery completeness matrix",
  showDownload = true,
  className = "",
}: CompletenessMatrixPlotProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selectedEcc, setSelectedEcc] = useState<number | "all">("all");
  const [hoveredCell, setHoveredCell] = useState<AggregatedCell | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [pinnedCell, setPinnedCell] = useState<AggregatedCell | null>(null);

  const cells = useMemo(
    () => (Array.isArray(completeness?.cells) ? completeness.cells : []),
    [completeness]
  );

  const eccentricities = useMemo(() => {
    const vals = new Set<number>();
    for (const c of cells) {
      if (typeof c.eccentricity === "number" && Number.isFinite(c.eccentricity)) {
        vals.add(c.eccentricity);
      }
    }
    return Array.from(vals).sort((a, b) => a - b);
  }, [cells]);

  const { periods, snrs, matrix, byPeriodMarginal, bySnrMarginal, totals } = useMemo(() => {
    const filtered =
      selectedEcc === "all"
        ? cells
        : cells.filter((c) => c.eccentricity === selectedEcc);

    const periodSet = new Set<number>();
    const snrSet = new Set<number>();
    for (const c of filtered) {
      if (Number.isFinite(c.period_d)) periodSet.add(c.period_d);
      if (Number.isFinite(c.snr)) snrSet.add(c.snr);
    }

    const sortedPeriods = Array.from(periodSet).sort((a, b) => a - b);
    // High SNR at top (conventional physical Y-up axis)
    const sortedSnrs = Array.from(snrSet).sort((a, b) => b - a);

    const cellMap = new Map<string, AggregatedCell>();
    for (const c of filtered) {
      const key = `${c.period_d}::${c.snr}`;
      const existing = cellMap.get(key) ?? {
        period: c.period_d,
        snr: c.snr,
        nTrials: 0,
        nRecovered: 0,
        rate: 0,
        slices: [],
      };
      existing.nTrials += c.n_trials;
      existing.nRecovered += c.n_recovered;
      if (typeof c.eccentricity === "number") {
        existing.slices.push({
          ecc: c.eccentricity,
          nRecovered: c.n_recovered,
          nTrials: c.n_trials,
        });
      }
      cellMap.set(key, existing);
    }

    for (const cell of cellMap.values()) {
      cell.rate = cell.nTrials > 0 ? cell.nRecovered / cell.nTrials : 0;
      cell.slices.sort((a, b) => a.ecc - b.ecc);
    }

    const pMarginal = sortedPeriods.map((p) => {
      let rec = 0;
      let tri = 0;
      for (const s of sortedSnrs) {
        const entry = cellMap.get(`${p}::${s}`);
        if (entry) {
          rec += entry.nRecovered;
          tri += entry.nTrials;
        }
      }
      return { period: p, nRecovered: rec, nTrials: tri, rate: tri > 0 ? rec / tri : 0 };
    });

    const sMarginal = sortedSnrs.map((s) => {
      let rec = 0;
      let tri = 0;
      for (const p of sortedPeriods) {
        const entry = cellMap.get(`${p}::${s}`);
        if (entry) {
          rec += entry.nRecovered;
          tri += entry.nTrials;
        }
      }
      return { snr: s, nRecovered: rec, nTrials: tri, rate: tri > 0 ? rec / tri : 0 };
    });

    const totalTrials = pMarginal.reduce((acc, m) => acc + m.nTrials, 0);
    const totalRecovered = pMarginal.reduce((acc, m) => acc + m.nRecovered, 0);

    return {
      periods: sortedPeriods,
      snrs: sortedSnrs,
      matrix: cellMap,
      byPeriodMarginal: pMarginal,
      bySnrMarginal: sMarginal,
      totals: {
        nTrials: totalTrials,
        nRecovered: totalRecovered,
        rate: totalTrials > 0 ? totalRecovered / totalTrials : 0,
      },
    };
  }, [cells, selectedEcc]);

  if (periods.length === 0 || snrs.length === 0) {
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
          No injection-recovery grid cells are available in the calibration artifact.
        </p>
        <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs text-[var(--ink-muted,#71717a)] tnum sm:px-5">
          N = 0 synthetic injections.
        </figcaption>
      </figure>
    );
  }

  const activeCell = hoveredCell ?? pinnedCell;
  const isPinnedActive =
    activeCell !== null &&
    pinnedCell !== null &&
    activeCell.period === pinnedCell.period &&
    activeCell.snr === pinnedCell.snr;

  const gridAvailableW = VIEW_W - GRID_X - MARGINAL_GAP - MARGINAL_COL_W - 22;
  const cellW = Math.floor(gridAvailableW / periods.length);
  const gridW = cellW * periods.length;
  const gridH = CELL_H * snrs.length;
  const marginalColX = GRID_X + gridW + MARGINAL_GAP;
  const marginalRowY = GRID_Y + gridH + MARGINAL_GAP;
  const legendY = marginalRowY + MARGINAL_ROW_H + 42;
  const viewH = legendY + 34;

  const legendStops = [0, 0.25, 0.5, 0.75, 1.0];
  const legendBarX = GRID_X;
  const legendBarW = 220;

  const togglePin = (cell: AggregatedCell) => {
    setPinnedCell((prev) =>
      prev && prev.period === cell.period && prev.snr === cell.snr ? null : cell
    );
  };

  return (
    <figure
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setPinnedCell(null);
          setHoveredCell(null);
        }
      }}
      className={`paper-avoid-break overflow-hidden rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] ${className}`}
    >
      {/* Header & Eccentricity Slice Selector */}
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
          <p className="mt-1 text-xs text-[var(--ink-muted,#71717a)] tnum">
            {totals.nRecovered}/{totals.nTrials} synthetic orbits recovered (
            {(totals.rate * 100).toFixed(1)}%)
            {selectedEcc === "all"
              ? eccentricities.length > 1
                ? ` marginalized over e ∈ {${eccentricities.join(", ")}}`
                : ""
              : ` at fixed eccentricity e = ${selectedEcc.toFixed(2)}`}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          {eccentricities.length > 1 ? (
            <div
              role="group"
              aria-label="Eccentricity slice"
              className="inline-flex flex-wrap items-center rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] p-0.5 text-xs tnum"
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedEcc("all");
                  setHoveredCell(null);
                  setPinnedCell(null);
                }}
                aria-pressed={selectedEcc === "all"}
                className={`rounded px-2.5 py-0.5 font-medium transition-colors ${
                  selectedEcc === "all"
                    ? "bg-[var(--accent-subtle,#eff6ff)] text-[var(--accent,#1d4ed8)] ring-1 ring-inset ring-[var(--accent-border,#bfdbfe)]"
                    : "text-[var(--ink-secondary,#52525b)] hover:text-[var(--ink-primary,#18181b)]"
                }`}
              >
                All e
              </button>
              {eccentricities.map((ecc) => {
                const selected = selectedEcc === ecc;
                return (
                  <button
                    key={ecc}
                    type="button"
                    onClick={() => {
                      setSelectedEcc(ecc);
                      setHoveredCell(null);
                      setPinnedCell(null);
                    }}
                    aria-pressed={selected}
                    className={`rounded px-2.5 py-0.5 font-medium transition-colors ${
                      selected
                        ? "bg-[var(--accent-subtle,#eff6ff)] text-[var(--accent,#1d4ed8)] ring-1 ring-inset ring-[var(--accent-border,#bfdbfe)]"
                        : "text-[var(--ink-secondary,#52525b)] hover:text-[var(--ink-primary,#18181b)]"
                    }`}
                  >
                    e = {ecc}
                  </button>
                );
              })}
            </div>
          ) : null}

          {showDownload ? (
            <button
              type="button"
              onClick={() =>
                downloadSvgElement(svgRef.current, "starbuster-completeness-matrix.svg")
              }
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
        className="flex min-h-[44px] items-center border-y border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs leading-5 tnum sm:h-[44px] sm:overflow-hidden sm:px-5 sm:py-0"
      >
        {activeCell ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 sm:flex-nowrap">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-[var(--ink-secondary,#52525b)] sm:flex-nowrap sm:overflow-hidden">
              {isPinnedActive ? (
                <span className="inline-flex h-5 shrink-0 items-center rounded border border-[var(--accent-border,#bfdbfe)] bg-[var(--accent-subtle,#eff6ff)] px-1.5 text-[11px] font-medium leading-none text-[var(--accent,#1d4ed8)]">
                  Pinned
                </span>
              ) : null}
              <span className="shrink-0 font-semibold text-[var(--ink-primary,#18181b)]">
                P = {activeCell.period} d · SNR = {activeCell.snr}
              </span>
              <span className="shrink-0">
                Recovered{" "}
                <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                  {activeCell.nRecovered}/{activeCell.nTrials} (
                  {(activeCell.rate * 100).toFixed(1)}%)
                </strong>
              </span>
              {selectedEcc === "all" && activeCell.slices.length > 1 ? (
                <span className="min-w-0 truncate text-[var(--ink-muted,#71717a)]">
                  By e:{" "}
                  {activeCell.slices
                    .map((s) => `${s.ecc}: ${s.nRecovered}/${s.nTrials}`)
                    .join(" · ")}
                </span>
              ) : null}
            </div>
            <div className="flex h-6 shrink-0 items-center gap-2 whitespace-nowrap">
              {isPinnedActive ? (
                <button
                  type="button"
                  onClick={() => {
                    setPinnedCell(null);
                    setHoveredCell(null);
                  }}
                  aria-label="Unpin selected completeness cell"
                  className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-1.5 text-[11px] font-medium leading-none text-[var(--ink-secondary,#52525b)] hover:text-[var(--ink-primary,#18181b)]"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  <span>Unpin</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <span className="text-[var(--ink-muted,#71717a)] sm:truncate">
            Hover or tap any grid cell to inspect recovery fraction and per-eccentricity breakdown.
          </span>
        )}
      </div>

      {/* SVG 2D Heatmap */}
      <div className="overflow-x-auto px-2 pt-3 pb-2 sm:px-4">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${viewH}`}
          role="img"
          aria-label={`${title}. Two-dimensional period by SNR recovery heatmap showing ${totals.nRecovered} of ${totals.nTrials} synthetic injections recovered.`}
          onMouseLeave={() => setHoveredCell(null)}
          className="block h-auto w-full min-w-[540px] select-none tnum"
        >
          {/* Period column headers */}
          {periods.map((p, colIdx) => {
            const isColActive = activeCell?.period === p;
            return (
              <text
                key={`col-${p}`}
                x={GRID_X + colIdx * cellW + cellW / 2}
                y={GRID_Y - 12}
                textAnchor="middle"
                fontSize="12"
                fontWeight="500"
                fill={isColActive ? DV_COLORS.accent : DV_COLORS.inkSecondary}
              >
                {p} d
              </text>
            );
          })}
          <text
            x={marginalColX + MARGINAL_COL_W / 2}
            y={GRID_Y - 12}
            textAnchor="middle"
            fontSize="11.5"
            fontWeight="500"
            fill={DV_COLORS.inkMuted}
          >
            All P
          </text>

          {/* Y axis title */}
          <text
            x={17}
            y={GRID_Y + gridH / 2}
            textAnchor="middle"
            fontSize="12.5"
            fontWeight="500"
            fill={DV_COLORS.inkPrimary}
            transform={`rotate(-90 17 ${GRID_Y + gridH / 2})`}
          >
            Astrometric SNR
          </text>

          {/* SNR row labels and main 2D heatmap cells */}
          {snrs.map((snr, rowIdx) => {
            const y = GRID_Y + rowIdx * CELL_H;
            const sMarg = bySnrMarginal[rowIdx];
            const isRowActive = activeCell?.snr === snr;

            return (
              <g key={`row-${snr}`}>
                <text
                  x={GRID_X - 10}
                  y={y + CELL_H / 2 + 4}
                  textAnchor="end"
                  fontSize="12"
                  fontWeight="500"
                  fill={isRowActive ? DV_COLORS.accent : DV_COLORS.inkSecondary}
                >
                  SNR {snr}
                </text>

                {periods.map((period, colIdx) => {
                  const x = GRID_X + colIdx * cellW;
                  const cellKey = `${period}::${snr}`;
                  const cell = matrix.get(cellKey);
                  if (!cell) return null;

                  const tone = sequentialCompletenessColor(cell.rate);
                  const isActive =
                    activeCell?.period === cell.period && activeCell?.snr === cell.snr;
                  const isFocused = focusedKey === cellKey;

                  return (
                    <g
                      key={`cell-${period}-${snr}`}
                      tabIndex={0}
                      role="button"
                      aria-label={`Period ${period} days, SNR ${snr}: ${cell.nRecovered} of ${cell.nTrials} recovered, ${(cell.rate * 100).toFixed(0)} percent. Press Space or Enter to pin.`}
                      onMouseEnter={() => setHoveredCell(cell)}
                      onFocus={() => {
                        setFocusedKey(cellKey);
                        setHoveredCell(cell);
                      }}
                      onBlur={() => {
                        setFocusedKey(null);
                        setHoveredCell(null);
                      }}
                      onClick={() => togglePin(cell)}
                      onKeyDown={(e) => {
                        if (e.key === " " || e.key === "Enter") {
                          e.preventDefault();
                          togglePin(cell);
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      <rect
                        x={x}
                        y={y}
                        width={cellW}
                        height={CELL_H}
                        fill={tone.fill}
                        stroke={
                          isFocused
                            ? DV_COLORS.accent
                            : isActive
                              ? DV_COLORS.inkPrimary
                              : "#ffffff"
                        }
                        strokeWidth={isFocused ? "2.4" : isActive ? "2" : "1.5"}
                      />
                      <text
                        x={x + cellW / 2}
                        y={y + CELL_H / 2 - 2}
                        textAnchor="middle"
                        fontSize="14"
                        fontWeight="600"
                        fill={tone.textColor}
                      >
                        {Math.round(cell.rate * 100)}%
                      </text>
                      <text
                        x={x + cellW / 2}
                        y={y + CELL_H / 2 + 16}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="500"
                        fill={tone.textColor}
                      >
                        {cell.nRecovered}/{cell.nTrials}
                      </text>
                    </g>
                  );
                })}

                {/* Right marginal cell (per SNR) */}
                <rect
                  x={marginalColX}
                  y={y}
                  width={MARGINAL_COL_W}
                  height={CELL_H}
                  fill={isRowActive ? DV_COLORS.accentSubtle : DV_COLORS.bgSubtle}
                  stroke={isRowActive ? DV_COLORS.accent : DV_COLORS.grid}
                  strokeWidth={isRowActive ? "1.4" : "1"}
                />
                <text
                  x={marginalColX + MARGINAL_COL_W / 2}
                  y={y + CELL_H / 2 - 2}
                  textAnchor="middle"
                  fontSize="13"
                  fontWeight="600"
                  fill={isRowActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                >
                  {(sMarg.rate * 100).toFixed(1)}%
                </text>
                <text
                  x={marginalColX + MARGINAL_COL_W / 2}
                  y={y + CELL_H / 2 + 15}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill={DV_COLORS.inkSecondary}
                >
                  {sMarg.nRecovered}/{sMarg.nTrials}
                </text>
              </g>
            );
          })}

          {/* Bottom marginal row (per Period) */}
          <text
            x={GRID_X - 10}
            y={marginalRowY + MARGINAL_ROW_H / 2 + 4}
            textAnchor="end"
            fontSize="11.5"
            fontWeight="500"
            fill={DV_COLORS.inkMuted}
          >
            All SNR
          </text>

          {byPeriodMarginal.map((pMarg, colIdx) => {
            const x = GRID_X + colIdx * cellW;
            const isColActive = activeCell?.period === pMarg.period;
            return (
              <g key={`pmarg-${pMarg.period}`}>
                <rect
                  x={x}
                  y={marginalRowY}
                  width={cellW}
                  height={MARGINAL_ROW_H}
                  fill={isColActive ? DV_COLORS.accentSubtle : DV_COLORS.bgSubtle}
                  stroke={isColActive ? DV_COLORS.accent : DV_COLORS.grid}
                  strokeWidth={isColActive ? "1.4" : "1"}
                />
                <text
                  x={x + cellW / 2}
                  y={marginalRowY + MARGINAL_ROW_H / 2 - 2}
                  textAnchor="middle"
                  fontSize="12.5"
                  fontWeight="600"
                  fill={isColActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                >
                  {(pMarg.rate * 100).toFixed(1)}%
                </text>
                <text
                  x={x + cellW / 2}
                  y={marginalRowY + MARGINAL_ROW_H / 2 + 14}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill={DV_COLORS.inkSecondary}
                >
                  {pMarg.nRecovered}/{pMarg.nTrials}
                </text>
              </g>
            );
          })}

          {/* Corner total recovery summary cell */}
          <rect
            x={marginalColX}
            y={marginalRowY}
            width={MARGINAL_COL_W}
            height={MARGINAL_ROW_H}
            fill={DV_COLORS.bgCanvas}
            stroke={DV_COLORS.axis}
            strokeWidth="1"
          />
          <text
            x={marginalColX + MARGINAL_COL_W / 2}
            y={marginalRowY + MARGINAL_ROW_H / 2 - 2}
            textAnchor="middle"
            fontSize="13"
            fontWeight="700"
            fill={DV_COLORS.inkPrimary}
          >
            {(totals.rate * 100).toFixed(1)}%
          </text>
          <text
            x={marginalColX + MARGINAL_COL_W / 2}
            y={marginalRowY + MARGINAL_ROW_H / 2 + 14}
            textAnchor="middle"
            fontSize="10.5"
            fill={DV_COLORS.inkSecondary}
          >
            {totals.nRecovered}/{totals.nTrials} total
          </text>

          {/* X axis label */}
          <text
            x={GRID_X + gridW / 2}
            y={marginalRowY + MARGINAL_ROW_H + 23}
            textAnchor="middle"
            fontSize="12.5"
            fontWeight="500"
            fill={DV_COLORS.inkPrimary}
          >
            Injected orbital period (days)
          </text>

          {/* Sequential scale legend bar */}
          <g transform={`translate(${legendBarX}, ${legendY})`}>
            <text x={0} y={-5} fontSize="10.5" fill={DV_COLORS.inkSecondary}>
              Recovery completeness scale
            </text>
            {Array.from({ length: 20 }, (_, i) => {
              const rate = i / 19;
              const segW = legendBarW / 20;
              return (
                <rect
                  key={`leg-${i}`}
                  x={i * segW}
                  y={2}
                  width={segW + 0.5}
                  height={10}
                  fill={sequentialCompletenessColor(rate).fill}
                />
              );
            })}
            <rect
              x={0}
              y={2}
              width={legendBarW}
              height={10}
              fill="none"
              stroke={DV_COLORS.axis}
              strokeWidth="0.75"
            />
            {legendStops.map((stop) => (
              <text
                key={`stop-${stop}`}
                x={stop * legendBarW}
                y={25}
                textAnchor={stop === 0 ? "start" : stop === 1 ? "end" : "middle"}
                fontSize="10.5"
                fill={DV_COLORS.inkSecondary}
              >
                {Math.round(stop * 100)}%
              </text>
            ))}
          </g>
        </svg>
        <p className="no-print mt-1 px-2 text-[11px] text-[var(--ink-muted,#71717a)] sm:hidden">
          Swipe horizontally to inspect all period columns and marginals.
        </p>
      </div>

      {/* Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
        Injection-recovery completeness across real Gaia DR4 scan cadences (N ={" "}
        {completeness.n_injections ?? completeness.n_injected ?? totals.nTrials} total synthetic
        injections, {completeness.n_recovered} recovered). Each cell reports exact percentage and
        recovered fraction k/n; outer margins show period- and SNR-averaged recovery rates.
      </figcaption>
    </figure>
  );
}
