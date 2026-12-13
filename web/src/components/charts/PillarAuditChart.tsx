"use client";

import { useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
import type { PillarAggregate } from "@/lib/architecture";
import { DV_COLORS, DV_HEX, downloadSvgElement } from "@/lib/charts";

export interface PillarAuditChartProps {
  pillars: PillarAggregate[];
  totalAudited?: number;
  figureNumber?: string | number;
  title?: string;
  showDownload?: boolean;
  className?: string;
}

interface StatusSegmentSpec {
  key: keyof Pick<
    PillarAggregate,
    "pass" | "warn" | "fail" | "error" | "unavailable" | "notApplicable"
  >;
  label: string;
  shortCode: string;
  fill: string;
  textColor: string;
}

const SEGMENTS: readonly StatusSegmentSpec[] = [
  {
    key: "pass",
    label: "Pass",
    shortCode: "P",
    fill: DV_COLORS.teal,
    textColor: "#ffffff",
  },
  {
    key: "warn",
    label: "Warn",
    shortCode: "W",
    fill: DV_COLORS.amber,
    textColor: DV_HEX.inkPrimary,
  },
  {
    key: "fail",
    label: "Fail",
    shortCode: "F",
    fill: DV_COLORS.vermilion,
    textColor: "#ffffff",
  },
  {
    key: "error",
    label: "Error",
    shortCode: "E",
    fill: DV_COLORS.crimsonDark,
    textColor: "#ffffff",
  },
  {
    key: "unavailable",
    label: "Unavailable",
    shortCode: "U",
    fill: DV_COLORS.neutral,
    textColor: "#ffffff",
  },
  {
    key: "notApplicable",
    label: "Not applicable",
    shortCode: "N/A",
    fill: DV_COLORS.slateLight,
    textColor: DV_HEX.inkPrimary,
  },
];

const VIEW_W = 680;
const BAR_X = 244;
const BAR_W = 304;
const SUMMARY_X = BAR_X + BAR_W + 10;
const TOP_PAD = 30;
const ROW_H = 34;
const BAR_H = 18;
const BOTTOM_PAD = 36;

function pillarTotal(p: PillarAggregate): number {
  return p.pass + p.warn + p.fail + p.error + p.unavailable + p.notApplicable;
}

function compactSummary(p: PillarAggregate): string {
  const parts: string[] = [];
  if (p.pass > 0) parts.push(`${p.pass}P`);
  if (p.warn > 0) parts.push(`${p.warn}W`);
  if (p.fail > 0) parts.push(`${p.fail}F`);
  if (p.error > 0) parts.push(`${p.error}E`);
  if (p.unavailable > 0) parts.push(`${p.unavailable}U`);
  if (p.notApplicable > 0) parts.push(`${p.notApplicable} N/A`);
  return parts.join(" · ") || "0";
}

export function PillarAuditChart({
  pillars,
  totalAudited,
  figureNumber,
  title = "Ten-pillar verification audit",
  showDownload = true,
  className = "",
}: PillarAuditChartProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [activePillar, setActivePillar] = useState<PillarAggregate | null>(null);

  const inferredTotal = useMemo(() => {
    if (typeof totalAudited === "number" && totalAudited > 0) return totalAudited;
    if (pillars.length === 0) return 0;
    return Math.max(...pillars.map(pillarTotal));
  }, [pillars, totalAudited]);

  const activeLegendSegments = useMemo(() => {
    const sums: Record<string, number> = {};
    for (const seg of SEGMENTS) {
      sums[seg.key] = pillars.reduce((acc, p) => acc + p[seg.key], 0);
    }
    return SEGMENTS.filter(
      (seg) =>
        seg.key === "pass" ||
        seg.key === "warn" ||
        seg.key === "fail" ||
        sums[seg.key] > 0
    ).map((seg) => ({
      ...seg,
      total: sums[seg.key],
    }));
  }, [pillars]);

  const viewH = TOP_PAD + Math.max(pillars.length, 1) * ROW_H + BOTTOM_PAD;
  const pctTicks = [0, 25, 50, 75, 100];

  if (pillars.length === 0) {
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
          No verification pillar records are available to display.
        </p>
        <figcaption className="mt-3 text-xs text-[var(--ink-muted,#71717a)] tnum">
          N = 0 audited candidates across 0 pillars.
        </figcaption>
      </figure>
    );
  }

  const activeTested = activePillar
    ? activePillar.pass + activePillar.warn + activePillar.fail
    : 0;

  return (
    <figure
      className={`rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] ${className}`}
    >
      {/* Header & Legend */}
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
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--ink-secondary,#52525b)] tnum">
            {activeLegendSegments.map((seg) => (
              <span key={seg.key} className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-[2px]"
                  style={{ backgroundColor: seg.fill }}
                  aria-hidden="true"
                />
                {seg.label} ({seg.total})
              </span>
            ))}
          </div>
        </div>

        {showDownload ? (
          <button
            type="button"
            onClick={() => downloadSvgElement(svgRef.current, "stjarna-pillar-audit.svg")}
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)] hover:text-[var(--ink-primary,#18181b)]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download SVG</span>
          </button>
        ) : null}
      </div>

      {/* Fixed-layout Interactive Readout Bar */}
      <div
        aria-live="polite"
        className="border-y border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs tnum sm:px-5"
      >
        {activePillar ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--ink-secondary,#52525b)]">
            <span className="font-semibold text-[var(--ink-primary,#18181b)]">
              {activePillar.label}
            </span>
            <span>
              Pass <strong className="font-medium text-[var(--ink-primary,#18181b)]">{activePillar.pass}</strong>
            </span>
            <span>
              Warn <strong className="font-medium text-[var(--ink-primary,#18181b)]">{activePillar.warn}</strong>
            </span>
            <span>
              Fail <strong className="font-medium text-[var(--ink-primary,#18181b)]">{activePillar.fail}</strong>
            </span>
            {activePillar.unavailable > 0 ? (
              <span>Unavailable {activePillar.unavailable}</span>
            ) : null}
            {activePillar.notApplicable > 0 ? (
              <span>N/A {activePillar.notApplicable}</span>
            ) : null}
            {activePillar.error > 0 ? <span>Error {activePillar.error}</span> : null}
            {activeTested > 0 ? (
              <span className="text-[var(--ink-muted,#71717a)]">
                ({((activePillar.pass / activeTested) * 100).toFixed(1)}% of {activeTested} tested)
              </span>
            ) : null}
          </div>
        ) : (
          <span className="text-[var(--ink-muted,#71717a)]">
            Hover or focus any verification pillar bar for exact pass, warn, fail, and coverage counts.
          </span>
        )}
      </div>

      {/* SVG Stacked Bars */}
      <div className="px-2 pt-3 pb-2 sm:px-4">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${viewH}`}
          role="img"
          aria-label={`${title}. Horizontal stacked proportions across ${pillars.length} verification pillars for ${inferredTotal} audited orbits.`}
          className="block h-auto w-full tnum"
        >
          {/* Column headers */}
          <text
            x={BAR_X - 10}
            y={18}
            textAnchor="end"
            fontSize="10.5"
            fontWeight="500"
            fill={DV_COLORS.inkMuted}
          >
            Verification pillar
          </text>
          <text
            x={SUMMARY_X}
            y={18}
            textAnchor="start"
            fontSize="10.5"
            fontWeight="500"
            fill={DV_COLORS.inkMuted}
          >
            Counts
          </text>

          {/* Vertical percentage guides */}
          {pctTicks.map((pct) => {
            const x = BAR_X + (pct / 100) * BAR_W;
            return (
              <g key={`pct-${pct}`}>
                <line
                  x1={x}
                  x2={x}
                  y1={TOP_PAD - 4}
                  y2={TOP_PAD + pillars.length * ROW_H}
                  stroke={DV_COLORS.grid}
                  strokeWidth={pct === 0 || pct === 100 ? "1" : "0.75"}
                />
                <text
                  x={x}
                  y={TOP_PAD + pillars.length * ROW_H + 17}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill={DV_COLORS.inkMuted}
                >
                  {pct}%
                </text>
              </g>
            );
          })}

          {/* Pillar rows */}
          {pillars.map((pillar, rowIdx) => {
            const total = pillarTotal(pillar);
            const rowTop = TOP_PAD + rowIdx * ROW_H;
            const barY = rowTop + (ROW_H - BAR_H) / 2;
            const centerY = rowTop + ROW_H / 2;
            const isActive = activePillar?.name === pillar.name;

            let cursorX = BAR_X;
            const rects = SEGMENTS.map((seg) => {
              const count = pillar[seg.key];
              const width = total > 0 ? (count / total) * BAR_W : 0;
              const x = cursorX;
              cursorX += width;
              return { seg, count, x, width };
            }).filter((r) => r.count > 0 && r.width > 0);

            return (
              <g
                key={pillar.name}
                tabIndex={0}
                role="button"
                aria-label={`${pillar.label}: ${pillar.pass} pass, ${pillar.warn} warn, ${pillar.fail} fail, ${pillar.unavailable} unavailable, ${pillar.notApplicable} not applicable, ${pillar.error} error.`}
                onMouseEnter={() => setActivePillar(pillar)}
                onFocus={() => setActivePillar(pillar)}
                onMouseLeave={() => setActivePillar(null)}
                className="cursor-default outline-none"
              >
                {/* Row highlight band */}
                <rect
                  x={4}
                  y={rowTop + 1}
                  width={VIEW_W - 8}
                  height={ROW_H - 2}
                  rx={3}
                  fill={isActive ? DV_COLORS.bgSubtle : "transparent"}
                />

                {/* Pillar label */}
                <text
                  x={BAR_X - 10}
                  y={centerY + 4}
                  textAnchor="end"
                  fontSize="11.2"
                  fontWeight={isActive ? "600" : "400"}
                  fill={isActive ? DV_COLORS.inkPrimary : DV_COLORS.inkSecondary}
                >
                  {pillar.label}
                </text>

                {/* Bar track */}
                <rect
                  x={BAR_X}
                  y={barY}
                  width={BAR_W}
                  height={BAR_H}
                  fill={DV_COLORS.bgSubtle}
                  stroke={isActive ? DV_COLORS.inkPrimary : DV_COLORS.grid}
                  strokeWidth={isActive ? "1.1" : "0.75"}
                />

                {/* Stacked segments */}
                {rects.map(({ seg, count, x, width }) => (
                  <g key={`${pillar.name}-${seg.key}`}>
                    <rect
                      x={x}
                      y={barY}
                      width={width}
                      height={BAR_H}
                      fill={seg.fill}
                      stroke="#ffffff"
                      strokeWidth="0.75"
                    />
                    {width >= 22 ? (
                      <text
                        x={x + width / 2}
                        y={barY + BAR_H / 2 + 3.8}
                        textAnchor="middle"
                        fontSize="10.5"
                        fontWeight="600"
                        fill={seg.textColor}
                      >
                        {count}
                      </text>
                    ) : null}
                  </g>
                ))}

                {/* Direct numeric annotation right of bar */}
                <text
                  x={SUMMARY_X}
                  y={centerY + 3.8}
                  textAnchor="start"
                  fontSize="10.5"
                  fill={isActive ? DV_COLORS.inkPrimary : DV_COLORS.inkSecondary}
                >
                  {compactSummary(pillar)}
                </text>
              </g>
            );
          })}

          {/* Bottom axis label */}
          <text
            x={BAR_X + BAR_W / 2}
            y={viewH - 4}
            textAnchor="middle"
            fontSize="11"
            fill={DV_COLORS.inkMuted}
          >
            Share of audited candidates (%)
          </text>
        </svg>
      </div>

      {/* Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
        Outcome proportions across {pillars.length} independent verification pillars for N ={" "}
        {inferredTotal} audited passing orbits. Unavailable archive checks and not-applicable
        diagnostics remain separated from passing verdicts (P = pass, W = warn, F = fail, U =
        unavailable, E = error).
      </figcaption>
    </figure>
  );
}
