"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import type { Discovery } from "@/lib/types";
import {
  fmtMass,
  fmtMassFunction,
  fmtNum,
  formatClassification,
} from "@/lib/format";
import {
  DV_COLORS,
  MASS_REGIME_BOUNDARIES,
  type ValueInterval,
  createLogScale,
  diamondPath,
  downloadSvgElement,
  generateLogMinorTicks,
  generateLogTicks,
  resolveValueInterval,
  squarePath,
  triangleUpPath,
} from "@/lib/charts";

export interface MassPeriodDiagramProps {
  discoveries: Discovery[];
  colorBy?: "verification" | "classification";
  figureNumber?: string | number;
  title?: string;
  showDownload?: boolean;
  className?: string;
  onSelectSource?: (sourceId: string) => void;
}

interface PlottedMassPoint {
  discovery: Discovery;
  mass: ValueInterval;
  period: number;
  periodLow: number;
  periodHigh: number;
}

type MarkerShape = "circle" | "diamond" | "triangle" | "square";

const VIEW_W = 680;
const VIEW_H = 410;
const MARGIN = { top: 24, right: 24, bottom: 50, left: 62 };
const PLOT_W = VIEW_W - MARGIN.left - MARGIN.right;
const PLOT_H = VIEW_H - MARGIN.top - MARGIN.bottom;

function verificationStyle(status: string | undefined): {
  key: string;
  label: string;
  color: string;
  shape: MarkerShape;
} {
  if (status === "PASS") {
    return { key: "PASS", label: "Verification pass", color: DV_COLORS.teal, shape: "circle" };
  }
  if (status === "WARN") {
    return { key: "WARN", label: "Verification warn", color: DV_COLORS.amber, shape: "diamond" };
  }
  if (status === "FAIL") {
    return { key: "FAIL", label: "Verification fail", color: DV_COLORS.vermilion, shape: "triangle" };
  }
  return { key: "OTHER", label: "Unaudited", color: DV_COLORS.neutral, shape: "square" };
}

function classificationStyle(cls: string): {
  key: string;
  label: string;
  color: string;
  shape: MarkerShape;
} {
  if (cls === "dark_compact_candidate" || cls === "dark_companion") {
    return {
      key: "dark",
      label: "Dark compact candidate",
      color: DV_COLORS.vermilion,
      shape: "diamond",
    };
  }
  if (cls === "hierarchical_triple") {
    return {
      key: "triple",
      label: "Hierarchical triple",
      color: DV_COLORS.amber,
      shape: "triangle",
    };
  }
  if (
    cls === "brown_dwarf_candidate" ||
    cls === "exoplanet_candidate" ||
    cls === "wd_substellar_candidate"
  ) {
    return {
      key: "substellar",
      label: "Substellar / planet",
      color: DV_COLORS.teal,
      shape: "square",
    };
  }
  return {
    key: "stellar",
    label: "Stellar or WD binary",
    color: DV_COLORS.blue,
    shape: "circle",
  };
}

function renderLegendSwatch(shape: MarkerShape, color: string) {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      {shape === "circle" ? (
        <circle cx="5" cy="5" r="3.6" fill={color} />
      ) : shape === "diamond" ? (
        <path d={diamondPath(5, 5, 3.6)} fill={color} />
      ) : shape === "triangle" ? (
        <path d={triangleUpPath(5, 5.4, 3.5)} fill={color} />
      ) : (
        <path d={squarePath(5, 5, 3.5)} fill={color} />
      )}
    </svg>
  );
}

export function MassPeriodDiagram({
  discoveries,
  colorBy: initialColorBy = "verification",
  figureNumber,
  title = "Companion mass versus orbital period",
  showDownload = true,
  className = "",
  onSelectSource,
}: MassPeriodDiagramProps) {
  const router = useRouter();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [colorBy, setColorBy] = useState<"verification" | "classification">(initialColorBy);
  const [active, setActive] = useState<PlottedMassPoint | null>(null);

  const plotted = useMemo<PlottedMassPoint[]>(() => {
    const out: PlottedMassPoint[] = [];
    for (const d of discoveries) {
      if (
        typeof d.period !== "number" ||
        !Number.isFinite(d.period) ||
        d.period <= 0 ||
        typeof d.m2 !== "number" ||
        !Number.isFinite(d.m2) ||
        d.m2 <= 0
      ) {
        continue;
      }

      const mass = resolveValueInterval(
        d.m2,
        d.m2_error,
        d.posterior,
        ["m2", "companion_mass"],
        { minBound: 1e-4, requireConsistentPosterior: true, minEss: 100 }
      );
      if (!mass || mass.center <= 0) continue;

      const pErr =
        typeof d.period_error === "number" && Number.isFinite(d.period_error) && d.period_error > 0
          ? d.period_error
          : 0;

      out.push({
        discovery: d,
        mass,
        period: d.period,
        periodLow: Math.max(d.period * 0.1, d.period - pErr),
        periodHigh: d.period + pErr,
      });
    }
    return out;
  }, [discoveries]);

  const lowEssFallbackCount = useMemo(
    () => plotted.filter((p) => p.mass.lowEssFallback).length,
    [plotted]
  );

  const legendItems = useMemo(() => {
    const map = new Map<
      string,
      { key: string; label: string; color: string; shape: MarkerShape; count: number }
    >();
    for (const pt of plotted) {
      const style =
        colorBy === "verification"
          ? verificationStyle(pt.discovery.verification?.overall_status)
          : classificationStyle(pt.discovery.classification);
      const existing = map.get(style.key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(style.key, { ...style, count: 1 });
      }
    }
    return Array.from(map.values());
  }, [plotted, colorBy]);

  const { xScale, yScale, xTicks, xMinorTicks, yTicks, yMinorTicks, yDomain } = useMemo(() => {
    const minP = plotted.length > 0 ? Math.min(...plotted.map((p) => p.periodLow)) : 10;
    const maxP = plotted.length > 0 ? Math.max(...plotted.map((p) => p.periodHigh)) : 3500;
    const minM = plotted.length > 0 ? Math.min(...plotted.map((p) => p.mass.low)) : 0.01;
    const maxM = plotted.length > 0 ? Math.max(...plotted.map((p) => p.mass.high)) : 3.5;

    const xMin = minP < 10 ? Math.pow(10, Math.floor(Math.log10(minP))) : 10;
    const xMax = maxP > 5000 ? Math.pow(10, Math.ceil(Math.log10(maxP))) : 5000;
    const yMin = Math.min(0.008, minM * 0.75);
    const yMax = Math.max(5.0, maxM * 1.35);

    return {
      xScale: createLogScale([xMin, xMax], [MARGIN.left, MARGIN.left + PLOT_W]),
      yScale: createLogScale([yMin, yMax], [MARGIN.top + PLOT_H, MARGIN.top]),
      xTicks: generateLogTicks(xMin, xMax, [1, 3]),
      xMinorTicks: generateLogMinorTicks(xMin, xMax),
      yTicks: generateLogTicks(yMin, yMax, [1, 3]),
      yMinorTicks: generateLogMinorTicks(yMin, yMax),
      yDomain: [yMin, yMax] as const,
    };
  }, [plotted]);

  const regimeLines = [
    {
      mass: MASS_REGIME_BOUNDARIES.planetBrownDwarfMsun,
      label: "0.013 M☉ planet / BD",
    },
    {
      mass: MASS_REGIME_BOUNDARIES.hydrogenBurningMsun,
      label: "0.08 M☉ H-burning",
    },
    {
      mass: MASS_REGIME_BOUNDARIES.chandrasekharMsun,
      label: "1.4 M☉ Chandrasekhar",
    },
  ].filter((r) => r.mass >= yDomain[0] && r.mass <= yDomain[1]);

  const navigateToSource = (sourceId: string) => {
    if (onSelectSource) {
      onSelectSource(sourceId);
      return;
    }
    router.push(`/star/${sourceId}`);
  };

  if (plotted.length === 0) {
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
          No passing candidates with valid companion mass estimates are available.
        </p>
        <figcaption className="mt-3 text-xs text-[var(--ink-muted,#71717a)] tnum">
          N = 0 passed candidates. Units: companion mass M₂ in M☉ (log scale), period P in days (log scale).
        </figcaption>
      </figure>
    );
  }

  return (
    <figure
      className={`rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] ${className}`}
    >
      {/* Header & Encoding Switch */}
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
            {legendItems.map((item) => (
              <span key={item.key} className="inline-flex items-center gap-1.5">
                {renderLegendSwatch(item.shape, item.color)}
                {item.label} ({item.count})
              </span>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Color encoding"
            className="inline-flex rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] p-0.5 text-xs"
          >
            <button
              type="button"
              onClick={() => setColorBy("verification")}
              aria-pressed={colorBy === "verification"}
              className={`rounded px-2 py-0.5 font-medium transition-colors ${
                colorBy === "verification"
                  ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)]"
                  : "text-[var(--ink-muted,#71717a)] hover:text-[var(--ink-primary,#18181b)]"
              }`}
            >
              Verification
            </button>
            <button
              type="button"
              onClick={() => setColorBy("classification")}
              aria-pressed={colorBy === "classification"}
              className={`rounded px-2 py-0.5 font-medium transition-colors ${
                colorBy === "classification"
                  ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)]"
                  : "text-[var(--ink-muted,#71717a)] hover:text-[var(--ink-primary,#18181b)]"
              }`}
            >
              Class
            </button>
          </div>

          {showDownload ? (
            <button
              type="button"
              onClick={() =>
                downloadSvgElement(svgRef.current, "stjarna-mass-period.svg")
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
        {active ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--ink-secondary,#52525b)]">
              <span className="font-semibold text-[var(--ink-primary,#18181b)]">
                {active.discovery.designation ?? "Candidate"}
              </span>
              <code className="font-code text-[11px] text-[var(--ink-muted,#71717a)]">
                {active.discovery.source_id}
              </code>
              <span>
                M₂ ={" "}
                <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                  {fmtMass(active.mass.center)}
                  {active.mass.source === "posterior"
                    ? ` (+${fmtMass(active.mass.plus)}/−${fmtMass(active.mass.minus)})`
                    : active.mass.source === "symmetric"
                      ? ` ± ${fmtMass(active.mass.plus)}`
                      : ""}{" "}
                  M☉
                </strong>
              </span>
              <span>
                P = <strong className="font-medium text-[var(--ink-primary,#18181b)]">{fmtNum(active.period, 2)} d</strong>
              </span>
              <span>
                f(M) = {fmtMassFunction(active.discovery.mass_function)} M☉
              </span>
              <span>{formatClassification(active.discovery.classification)}</span>
              {active.mass.lowEssFallback && active.mass.ess !== null && active.mass.ess !== undefined ? (
                <span className="text-[var(--dv-vermilion,#d55e00)]">
                  Low ESS ({Math.round(active.mass.ess)}; formal error plotted)
                </span>
              ) : null}
            </div>
            <Link
              href={`/star/${active.discovery.source_id}`}
              className="font-medium text-[var(--accent,#1d4ed8)] hover:underline"
            >
              Open dossier →
            </Link>
          </div>
        ) : (
          <span className="text-[var(--ink-muted,#71717a)]">
            Hover or focus a candidate to inspect companion mass uncertainty and classification; click to open its dossier.
          </span>
        )}
      </div>

      {/* SVG Figure */}
      <div className="px-2 pt-3 pb-2 sm:px-4">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label={`${title}. Companion mass in solar masses versus orbital period in days across ${plotted.length} passed candidates.`}
          className="block h-auto w-full tnum"
        >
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
                strokeWidth={t.major ? "0.9" : "0.6"}
                strokeDasharray={t.major ? undefined : "2 3"}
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

          {/* Physical mass regime reference lines */}
          {regimeLines.map((line) => {
            const y = yScale(line.mass);
            return (
              <g key={`regime-${line.mass}`}>
                <line
                  x1={MARGIN.left}
                  x2={MARGIN.left + PLOT_W}
                  y1={y}
                  y2={y}
                  stroke={DV_COLORS.axis}
                  strokeWidth="1"
                  strokeDasharray="5 3"
                  opacity="0.6"
                />
                <text
                  x={MARGIN.left + PLOT_W - 6}
                  y={y - 5}
                  textAnchor="end"
                  fontSize="10"
                  fill={DV_COLORS.inkMuted}
                >
                  {line.label}
                </text>
              </g>
            );
          })}

          {/* Plot frame */}
          <rect
            x={MARGIN.left}
            y={MARGIN.top}
            width={PLOT_W}
            height={PLOT_H}
            fill="none"
            stroke={DV_COLORS.axis}
            strokeWidth="1"
          />

          {/* Minor ticks */}
          {xMinorTicks.map((val) => {
            const x = xScale(val);
            return (
              <line
                key={`xm-${val}`}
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
          {yMinorTicks.map((val) => {
            const y = yScale(val);
            return (
              <line
                key={`ym-${val}`}
                x1={MARGIN.left - 3.5}
                x2={MARGIN.left}
                y1={y}
                y2={y}
                stroke={DV_COLORS.axis}
                strokeWidth="0.75"
                opacity="0.65"
              />
            );
          })}

          {/* X ticks */}
          {xTicks.map((t) => {
            const x = xScale(t.value);
            return (
              <g key={`xt-${t.value}`}>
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

          {/* Y ticks */}
          {yTicks.map((t) => {
            const y = yScale(t.value);
            return (
              <g key={`yt-${t.value}`}>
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

          {/* Axis titles */}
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
            Companion mass M₂ (M☉, log scale)
          </text>

          {/* Error bars drawn beneath markers */}
          {plotted.map((pt) => {
            const cx = xScale(pt.period);
            const yLo = yScale(pt.mass.low);
            const yHi = yScale(pt.mass.high);
            const xLo = xScale(pt.periodLow);
            const xHi = xScale(pt.periodHigh);
            const isActive = active?.discovery.source_id === pt.discovery.source_id;
            const style =
              colorBy === "verification"
                ? verificationStyle(pt.discovery.verification?.overall_status)
                : classificationStyle(pt.discovery.classification);

            return (
              <g key={`err-${pt.discovery.source_id}`} opacity={isActive ? 0.95 : 0.55}>
                {Math.abs(yLo - yHi) >= 1 ? (
                  <>
                    <line
                      x1={cx}
                      x2={cx}
                      y1={yHi}
                      y2={yLo}
                      stroke={style.color}
                      strokeWidth={isActive ? "1.6" : "1.1"}
                    />
                    <line
                      x1={cx - 2.5}
                      x2={cx + 2.5}
                      y1={yHi}
                      y2={yHi}
                      stroke={style.color}
                      strokeWidth="1"
                    />
                    <line
                      x1={cx - 2.5}
                      x2={cx + 2.5}
                      y1={yLo}
                      y2={yLo}
                      stroke={style.color}
                      strokeWidth="1"
                    />
                  </>
                ) : null}
                {Math.abs(xHi - xLo) >= 2.5 ? (
                  <line
                    x1={xLo}
                    x2={xHi}
                    y1={yScale(pt.mass.center)}
                    y2={yScale(pt.mass.center)}
                    stroke={style.color}
                    strokeWidth="1"
                  />
                ) : null}
              </g>
            );
          })}

          {/* Markers */}
          {plotted.map((pt) => {
            const cx = xScale(pt.period);
            const cy = yScale(pt.mass.center);
            const style =
              colorBy === "verification"
                ? verificationStyle(pt.discovery.verification?.overall_status)
                : classificationStyle(pt.discovery.classification);
            const isActive = active?.discovery.source_id === pt.discovery.source_id;
            const radius = isActive ? 5.4 : 4.4;
            const label = pt.discovery.designation ?? `Gaia DR4 ${pt.discovery.source_id}`;

            return (
              <g
                key={`pt-${pt.discovery.source_id}`}
                tabIndex={0}
                role="button"
                aria-label={`${label}, companion mass ${fmtMass(pt.mass.center)} solar masses, period ${fmtNum(pt.period, 2)} days, ${style.label}. Activate to open dossier.`}
                onMouseEnter={() => setActive(pt)}
                onFocus={() => setActive(pt)}
                onClick={() => navigateToSource(pt.discovery.source_id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    navigateToSource(pt.discovery.source_id);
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
                  />
                ) : style.shape === "diamond" ? (
                  <path
                    d={diamondPath(cx, cy, radius)}
                    fill={style.color}
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                ) : style.shape === "triangle" ? (
                  <path
                    d={triangleUpPath(cx, cy, radius)}
                    fill={style.color}
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                ) : (
                  <path
                    d={squarePath(cx, cy, radius)}
                    fill={style.color}
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
        Companion mass M₂ (M☉) versus orbital period P (days) for N = {plotted.length} passed
        candidates with dynamical mass estimates. Vertical error bars show 16th–84th posterior
        quantiles, falling back to formal symmetric uncertainties where a low-ESS chain (ESS &lt;
        100) excludes the primary point estimate
        {lowEssFallbackCount > 0 ? ` (${lowEssFallbackCount} fits)` : ""}. Dashed guides mark the
        0.013 M☉ deuterium-burning boundary, 0.08 M☉ hydrogen-burning limit, and 1.4 M☉
        Chandrasekhar limit.
      </figcaption>
    </figure>
  );
}
