"use client";

import { useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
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
const GRID_Y = 40;
const CELL_H = 56;
const MARGINAL_GAP = 14;
const MARGINAL_COL_W = 98;
const MARGINAL_ROW_H = 46;

export function CompletenessMatrixPlot({
  completeness,
  figureNumber,
  title = "Injection-recovery completeness matrix",
  showDownload = true,
  className = "",
}: CompletenessMatrixPlotProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selectedEcc, setSelectedEcc] = useState<number | "all">("all");
  const [activeCell, setActiveCell] = useState<AggregatedCell | null>(null);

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
          No injection-recovery grid cells are available in the calibration artifact.
        </p>
        <figcaption className="mt-3 text-xs text-[var(--ink-muted,#71717a)] tnum">
          N = 0 synthetic injections.
        </figcaption>
      </figure>
    );
  }

  const gridAvailableW = VIEW_W - GRID_X - MARGINAL_GAP - MARGINAL_COL_W - 24;
  const cellW = Math.floor(gridAvailableW / periods.length);
  const gridW = cellW * periods.length;
  const gridH = CELL_H * snrs.length;
  const marginalColX = GRID_X + gridW + MARGINAL_GAP;
  const marginalRowY = GRID_Y + gridH + MARGINAL_GAP;
  const legendY = marginalRowY + MARGINAL_ROW_H + 40;
  const viewH = legendY + 34;

  const legendStops = [0, 0.25, 0.5, 0.75, 1.0];
  const legendBarX = GRID_X;
  const legendBarW = 220;

  return (
    <figure
      className={`rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] ${className}`}
    >
      {/* Header & Eccentricity Slice Selector */}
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

        <div className="flex flex-wrap items-center gap-2">
          {eccentricities.length > 1 ? (
            <div
              role="group"
              aria-label="Eccentricity slice"
              className="inline-flex rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] p-0.5 text-xs tnum"
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedEcc("all");
                  setActiveCell(null);
                }}
                aria-pressed={selectedEcc === "all"}
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  selectedEcc === "all"
                    ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)]"
                    : "text-[var(--ink-muted,#71717a)] hover:text-[var(--ink-primary,#18181b)]"
                }`}
              >
                All e
              </button>
              {eccentricities.map((ecc) => (
                <button
                  key={ecc}
                  type="button"
                  onClick={() => {
                    setSelectedEcc(ecc);
                    setActiveCell(null);
                  }}
                  aria-pressed={selectedEcc === ecc}
                  className={`rounded px-2 py-0.5 font-medium transition-colors ${
                    selectedEcc === ecc
                      ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)]"
                      : "text-[var(--ink-muted,#71717a)] hover:text-[var(--ink-primary,#18181b)]"
                  }`}
                >
                  e={ecc}
                </button>
              ))}
            </div>
          ) : null}

          {showDownload ? (
            <button
              type="button"
              onClick={() =>
                downloadSvgElement(svgRef.current, "stjarna-completeness-matrix.svg")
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
        className="border-y border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs tnum sm:px-5"
      >
        {activeCell ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--ink-secondary,#52525b)]">
            <span className="font-semibold text-[var(--ink-primary,#18181b)]">
              P = {activeCell.period} d · SNR = {activeCell.snr}
            </span>
            <span>
              Recovered{" "}
              <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                {activeCell.nRecovered}/{activeCell.nTrials} (
                {(activeCell.rate * 100).toFixed(1)}%)
              </strong>
            </span>
            {selectedEcc === "all" && activeCell.slices.length > 1 ? (
              <span className="text-[var(--ink-muted,#71717a)]">
                By e:{" "}
                {activeCell.slices
                  .map((s) => `${s.ecc}: ${s.nRecovered}/${s.nTrials}`)
                  .join(" · ")}
              </span>
            ) : null}
          </div>
        ) : (
          <span className="text-[var(--ink-muted,#71717a)]">
            Hover or focus any grid cell to inspect recovery fraction and per-eccentricity breakdown.
          </span>
        )}
      </div>

      {/* SVG 2D Heatmap */}
      <div className="px-2 pt-3 pb-2 sm:px-4">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${viewH}`}
          role="img"
          aria-label={`${title}. Two-dimensional period by SNR recovery heatmap showing ${totals.nRecovered} of ${totals.nTrials} synthetic injections recovered.`}
          className="block h-auto w-full tnum"
        >
          {/* Period column headers */}
          {periods.map((p, colIdx) => (
            <text
              key={`col-${p}`}
              x={GRID_X + colIdx * cellW + cellW / 2}
              y={GRID_Y - 11}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="500"
              fill={DV_COLORS.inkSecondary}
            >
              {p} d
            </text>
          ))}
          <text
            x={marginalColX + MARGINAL_COL_W / 2}
            y={GRID_Y - 11}
            textAnchor="middle"
            fontSize="11"
            fontWeight="500"
            fill={DV_COLORS.inkMuted}
          >
            All P
          </text>

          {/* Y axis title */}
          <text
            x={18}
            y={GRID_Y + gridH / 2}
            textAnchor="middle"
            fontSize="12"
            fontWeight="500"
            fill={DV_COLORS.inkPrimary}
            transform={`rotate(-90 18 ${GRID_Y + gridH / 2})`}
          >
            Astrometric SNR
          </text>

          {/* SNR row labels and main 2D heatmap cells */}
          {snrs.map((snr, rowIdx) => {
            const y = GRID_Y + rowIdx * CELL_H;
            const sMarg = bySnrMarginal[rowIdx];

            return (
              <g key={`row-${snr}`}>
                <text
                  x={GRID_X - 10}
                  y={y + CELL_H / 2 + 4}
                  textAnchor="end"
                  fontSize="11.5"
                  fontWeight="500"
                  fill={DV_COLORS.inkSecondary}
                >
                  SNR {snr}
                </text>

                {periods.map((period, colIdx) => {
                  const x = GRID_X + colIdx * cellW;
                  const cell = matrix.get(`${period}::${snr}`);
                  if (!cell) return null;

                  const tone = sequentialCompletenessColor(cell.rate);
                  const isActive =
                    activeCell?.period === cell.period && activeCell?.snr === cell.snr;

                  return (
                    <g
                      key={`cell-${period}-${snr}`}
                      tabIndex={0}
                      role="button"
                      aria-label={`Period ${period} days, SNR ${snr}: ${cell.nRecovered} of ${cell.nTrials} recovered, ${(cell.rate * 100).toFixed(0)} percent.`}
                      onMouseEnter={() => setActiveCell(cell)}
                      onFocus={() => setActiveCell(cell)}
                      onMouseLeave={() => setActiveCell(null)}
                      className="cursor-default outline-none"
                    >
                      <rect
                        x={x}
                        y={y}
                        width={cellW}
                        height={CELL_H}
                        fill={tone.fill}
                        stroke={isActive ? DV_COLORS.inkPrimary : "#ffffff"}
                        strokeWidth={isActive ? "2" : "1.5"}
                      />
                      <text
                        x={x + cellW / 2}
                        y={y + CELL_H / 2 - 2}
                        textAnchor="middle"
                        fontSize="13.5"
                        fontWeight="600"
                        fill={tone.textColor}
                      >
                        {Math.round(cell.rate * 100)}%
                      </text>
                      <text
                        x={x + cellW / 2}
                        y={y + CELL_H / 2 + 15}
                        textAnchor="middle"
                        fontSize="10.5"
                        fill={tone.textColor}
                        opacity="0.88"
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
                  fill={DV_COLORS.bgSubtle}
                  stroke={DV_COLORS.grid}
                  strokeWidth="1"
                />
                <text
                  x={marginalColX + MARGINAL_COL_W / 2}
                  y={y + CELL_H / 2 - 2}
                  textAnchor="middle"
                  fontSize="12.5"
                  fontWeight="600"
                  fill={DV_COLORS.inkPrimary}
                >
                  {(sMarg.rate * 100).toFixed(1)}%
                </text>
                <text
                  x={marginalColX + MARGINAL_COL_W / 2}
                  y={y + CELL_H / 2 + 14}
                  textAnchor="middle"
                  fontSize="10.2"
                  fill={DV_COLORS.inkMuted}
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
            fontSize="11"
            fontWeight="500"
            fill={DV_COLORS.inkMuted}
          >
            All SNR
          </text>

          {byPeriodMarginal.map((pMarg, colIdx) => {
            const x = GRID_X + colIdx * cellW;
            return (
              <g key={`pmarg-${pMarg.period}`}>
                <rect
                  x={x}
                  y={marginalRowY}
                  width={cellW}
                  height={MARGINAL_ROW_H}
                  fill={DV_COLORS.bgSubtle}
                  stroke={DV_COLORS.grid}
                  strokeWidth="1"
                />
                <text
                  x={x + cellW / 2}
                  y={marginalRowY + MARGINAL_ROW_H / 2 - 2}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="600"
                  fill={DV_COLORS.inkPrimary}
                >
                  {(pMarg.rate * 100).toFixed(1)}%
                </text>
                <text
                  x={x + cellW / 2}
                  y={marginalRowY + MARGINAL_ROW_H / 2 + 13}
                  textAnchor="middle"
                  fontSize="10"
                  fill={DV_COLORS.inkMuted}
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
            fontSize="12.5"
            fontWeight="700"
            fill={DV_COLORS.inkPrimary}
          >
            {(totals.rate * 100).toFixed(1)}%
          </text>
          <text
            x={marginalColX + MARGINAL_COL_W / 2}
            y={marginalRowY + MARGINAL_ROW_H / 2 + 13}
            textAnchor="middle"
            fontSize="10"
            fill={DV_COLORS.inkSecondary}
          >
            {totals.nRecovered}/{totals.nTrials} total
          </text>

          {/* X axis label */}
          <text
            x={GRID_X + gridW / 2}
            y={marginalRowY + MARGINAL_ROW_H + 22}
            textAnchor="middle"
            fontSize="12"
            fontWeight="500"
            fill={DV_COLORS.inkPrimary}
          >
            Injected orbital period (days)
          </text>

          {/* Sequential scale legend bar */}
          <g transform={`translate(${legendBarX}, ${legendY})`}>
            <text
              x={0}
              y={-5}
              fontSize="10"
              fill={DV_COLORS.inkMuted}
            >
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
                y={24}
                textAnchor={stop === 0 ? "start" : stop === 1 ? "end" : "middle"}
                fontSize="10"
                fill={DV_COLORS.inkMuted}
              >
                {Math.round(stop * 100)}%
              </text>
            ))}
          </g>
        </svg>
      </div>

      {/* Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
        Injection-recovery completeness across real Gaia DR4 scan cadences (N ={" "}
        {completeness.n_injections ?? completeness.n_injected ?? totals.nTrials} total synthetic
        injections, {completeness.n_recovered} recovered). Each cell reports exact percentage and
        recovered fraction k/n; outer margins show period- and SNR-averaged recovery rates.
      </figcaption>
    </figure>
  );
}
