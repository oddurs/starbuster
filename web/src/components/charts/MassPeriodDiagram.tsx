"use client";

import { useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, X } from "lucide-react";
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
  clamp,
  createLogScale,
  diamondPath,
  downloadSvgElement,
  formatAxisMass,
  formatAxisPeriod,
  generateAdaptiveLogTicks,
  generateLogMinorTicks,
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

type MassRegime = "all" | "substellar" | "stellar" | "heavy";
type MarkerShape = "circle" | "diamond" | "triangle" | "square";

const MASS_REGIMES: ReadonlyArray<{ id: MassRegime; label: string }> = [
  { id: "all", label: "All masses" },
  { id: "substellar", label: "< 0.08 M☉" },
  { id: "stellar", label: "0.08–1.4 M☉" },
  { id: "heavy", label: "≥ 1.4 M☉" },
];

const VIEW_W = 620;
const VIEW_H = 398;
const MARGIN = { top: 26, right: 22, bottom: 56, left: 78 };
const PLOT_W = VIEW_W - MARGIN.left - MARGIN.right;
const PLOT_H = VIEW_H - MARGIN.top - MARGIN.bottom;

function inMassRegime(massMsun: number, regime: MassRegime): boolean {
  if (regime === "substellar") return massMsun < MASS_REGIME_BOUNDARIES.hydrogenBurningMsun;
  if (regime === "stellar") {
    return (
      massMsun >= MASS_REGIME_BOUNDARIES.hydrogenBurningMsun &&
      massMsun < MASS_REGIME_BOUNDARIES.chandrasekharMsun
    );
  }
  if (regime === "heavy") return massMsun >= MASS_REGIME_BOUNDARIES.chandrasekharMsun;
  return true;
}

function massRegimeSuffix(regime: MassRegime): string {
  if (regime === "substellar") return " (< 0.08 M☉ substellar regime)";
  if (regime === "stellar") return " (0.08–1.4 M☉ stellar/WD regime)";
  if (regime === "heavy") return " (≥ 1.4 M☉ compact/massive regime)";
  return "";
}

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
  const clipId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [colorBy, setColorBy] = useState<"verification" | "classification">(initialColorBy);
  const [regime, setRegime] = useState<MassRegime>("all");
  const [hovered, setHovered] = useState<PlottedMassPoint | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [pinned, setPinned] = useState<PlottedMassPoint | null>(null);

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

  const visiblePoints = useMemo(
    () => plotted.filter((pt) => inMassRegime(pt.mass.center, regime)),
    [plotted, regime]
  );

  const lowEssFallbackCount = useMemo(
    () => visiblePoints.filter((p) => p.mass.lowEssFallback).length,
    [visiblePoints]
  );

  const legendItems = useMemo(() => {
    const map = new Map<
      string,
      { key: string; label: string; color: string; shape: MarkerShape; count: number }
    >();
    for (const pt of visiblePoints) {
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
  }, [visiblePoints, colorBy]);

  const { xScale, yScale, xTicks, xMinorTicks, yTicks, yMinorTicks, yDomain } = useMemo(() => {
    const minP = plotted.length > 0 ? Math.min(...plotted.map((p) => p.periodLow)) : 10;
    const maxP = plotted.length > 0 ? Math.max(...plotted.map((p) => p.periodHigh)) : 3500;
    const minM = plotted.length > 0 ? Math.min(...plotted.map((p) => p.mass.low)) : 0.01;
    const maxM = plotted.length > 0 ? Math.max(...plotted.map((p) => p.mass.high)) : 3.5;

    const xMin = minP < 10 ? Math.pow(10, Math.floor(Math.log10(minP))) : 10;
    const xMax = maxP > 5000 ? Math.pow(10, Math.ceil(Math.log10(maxP))) : 5000;

    let yMin = Math.min(0.008, minM * 0.75);
    let yMax = Math.max(5.0, maxM * 1.35);

    if (regime === "substellar") {
      const visMinM =
        visiblePoints.length > 0 ? Math.min(...visiblePoints.map((p) => p.mass.low)) : 0.008;
      yMin = Math.min(0.006, visMinM * 0.75);
      yMax = 0.13;
    } else if (regime === "stellar") {
      yMin = 0.06;
      yMax = 1.75;
    } else if (regime === "heavy") {
      const visMaxM =
        visiblePoints.length > 0 ? Math.max(...visiblePoints.map((p) => p.mass.high)) : 3.5;
      yMin = 1.0;
      yMax = Math.max(4.5, visMaxM * 1.35);
    }

    const xS = createLogScale([xMin, xMax], [MARGIN.left, MARGIN.left + PLOT_W]);
    const yS = createLogScale([yMin, yMax], [MARGIN.top + PLOT_H, MARGIN.top]);

    return {
      xScale: xS,
      yScale: yS,
      xTicks: generateAdaptiveLogTicks(xMin, xMax, xS, 54),
      xMinorTicks: generateLogMinorTicks(xMin, xMax),
      yTicks: generateAdaptiveLogTicks(yMin, yMax, yS, 36),
      yMinorTicks: generateLogMinorTicks(yMin, yMax),
      yDomain: [yMin, yMax] as const,
    };
  }, [plotted, visiblePoints, regime]);

  const active = hovered ?? pinned;
  const displayActive =
    active && inMassRegime(active.mass.center, regime) ? active : null;
  const isPinnedActive =
    displayActive !== null &&
    pinned !== null &&
    displayActive.discovery.source_id === pinned.discovery.source_id;
  const isActiveFocused =
    displayActive !== null && focusedId === displayActive.discovery.source_id;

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

  const handleRegimeChange = (nextRegime: MassRegime) => {
    setRegime(nextRegime);
    setHovered(null);
    if (pinned && !inMassRegime(pinned.mass.center, nextRegime)) {
      setPinned(null);
    }
  };

  const handlePinToggle = (pt: PlottedMassPoint) => {
    setPinned((prev) =>
      prev?.discovery.source_id === pt.discovery.source_id ? null : pt
    );
  };

  if (plotted.length === 0) {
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
          No passing candidates with valid companion mass estimates are available.
        </p>
        <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs text-[var(--ink-muted,#71717a)] tnum sm:px-5">
          N = 0 passed candidates. Units: companion mass M₂ in M☉ (log scale), period P in days (log
          scale).
        </figcaption>
      </figure>
    );
  }

  const activeCoords = displayActive
    ? {
        cx: xScale(displayActive.period),
        cy: yScale(displayActive.mass.center),
        xText: formatAxisPeriod(displayActive.period),
        yText: formatAxisMass(displayActive.mass.center),
      }
    : null;

  const activeXTagW = activeCoords ? Math.max(52, activeCoords.xText.length * 6.3 + 12) : 0;
  const activeYTagW = activeCoords
    ? Math.min(MARGIN.left - 28, Math.max(40, activeCoords.yText.length * 6.4 + 10))
    : 0;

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
      {/* Header & Encoding / Mass Regime Controls */}
      <div className="space-y-2.5 px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="min-w-0 text-sm font-semibold leading-5 text-[var(--ink-primary,#18181b)]">
            {figureNumber !== undefined ? (
              <span className="mr-1.5 font-semibold text-[var(--ink-secondary,#52525b)] tnum">
                Figure {figureNumber}.
              </span>
            ) : null}
            {title}
          </h3>
          {showDownload ? (
            <button
              type="button"
              onClick={() =>
                downloadSvgElement(svgRef.current, "starbuster-mass-period.svg")
              }
              className="no-print inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)] hover:text-[var(--ink-primary,#18181b)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download SVG</span>
            </button>
          ) : null}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--ink-secondary,#52525b)] tnum">
            {legendItems.map((item) => (
              <span key={item.key} className="inline-flex items-center gap-1.5">
                {renderLegendSwatch(item.shape, item.color)}
                {item.label} ({item.count})
              </span>
            ))}
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Mass regime focus"
              className="inline-flex flex-wrap items-center rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] p-0.5 text-xs tnum"
            >
              {MASS_REGIMES.map((opt) => {
                const selected = regime === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleRegimeChange(opt.id)}
                    aria-pressed={selected}
                    className={`rounded px-2 py-0.5 font-medium transition-colors ${
                      selected
                        ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)] ring-1 ring-inset ring-[var(--border-default,#e4e4e7)]"
                        : "text-[var(--ink-muted,#71717a)] hover:text-[var(--ink-primary,#18181b)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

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
                    ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)] ring-1 ring-inset ring-[var(--border-default,#e4e4e7)]"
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
                    ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)] ring-1 ring-inset ring-[var(--border-default,#e4e4e7)]"
                    : "text-[var(--ink-muted,#71717a)] hover:text-[var(--ink-primary,#18181b)]"
                }`}
              >
                Class
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Fixed-layout Interactive Readout Bar */}
      <div
        aria-live="polite"
        className="flex min-h-[60px] items-center border-y border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs leading-5 tnum sm:h-[60px] sm:overflow-hidden sm:px-5 sm:py-0"
      >
        {displayActive ? (
          <div className="flex w-full flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="min-w-0 flex-1 space-y-0.5 text-[var(--ink-secondary,#52525b)]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 sm:flex-nowrap sm:overflow-hidden">
                {isPinnedActive ? (
                  <span className="inline-flex h-5 shrink-0 items-center rounded border border-[var(--accent-border,#bfdbfe)] bg-[var(--accent-subtle,#eff6ff)] px-1.5 text-[11px] font-medium leading-none text-[var(--accent,#1d4ed8)]">
                    Pinned
                  </span>
                ) : null}
                <span className="shrink-0 font-semibold text-[var(--ink-primary,#18181b)]">
                  {displayActive.discovery.designation ?? "Candidate"}
                </span>
                <code className="font-code shrink-0 text-[11px] text-[var(--ink-muted,#71717a)]">
                  {displayActive.discovery.source_id}
                </code>
                <span className="min-w-0 truncate">
                  {formatClassification(displayActive.discovery.classification)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 sm:flex-nowrap sm:overflow-hidden">
                <span className="shrink-0">
                  M₂ ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {fmtMass(displayActive.mass.center)}
                    {displayActive.mass.source === "posterior"
                      ? ` (+${fmtMass(displayActive.mass.plus)}/−${fmtMass(displayActive.mass.minus)})`
                      : displayActive.mass.source === "symmetric"
                        ? ` ± ${fmtMass(displayActive.mass.plus)}`
                        : ""}{" "}
                    M☉
                  </strong>
                </span>
                <span className="shrink-0">
                  P ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {fmtNum(displayActive.period, 2)} d
                  </strong>
                </span>
                <span className="shrink-0">
                  f(M) = {fmtMassFunction(displayActive.discovery.mass_function)} M☉
                </span>
                {displayActive.mass.lowEssFallback &&
                displayActive.mass.ess !== null &&
                displayActive.mass.ess !== undefined ? (
                  <span className="min-w-0 truncate font-medium text-[#b84b00]">
                    Low ESS ({Math.round(displayActive.mass.ess)}; formal error plotted)
                  </span>
                ) : null}
              </div>
            </div>
            <div className="flex h-6 shrink-0 items-center gap-2 whitespace-nowrap">
              {onSelectSource ? (
                <button
                  type="button"
                  onClick={() => navigateToSource(displayActive.discovery.source_id)}
                  className="font-medium text-[var(--accent,#1d4ed8)] underline decoration-[var(--accent-border,#bfdbfe)] underline-offset-2 hover:decoration-[var(--accent,#1d4ed8)]"
                >
                  Open {displayActive.discovery.designation ?? "source"} dossier →
                </button>
              ) : (
                <Link
                  href={`/star/${displayActive.discovery.source_id}`}
                  className="font-medium text-[var(--accent,#1d4ed8)] underline decoration-[var(--accent-border,#bfdbfe)] underline-offset-2 hover:decoration-[var(--accent,#1d4ed8)]"
                >
                  Open {displayActive.discovery.designation ?? "source"} dossier →
                </Link>
              )}
              {isPinnedActive ? (
                <button
                  type="button"
                  onClick={() => {
                    setPinned(null);
                    setHovered(null);
                  }}
                  aria-label="Unpin selected marker"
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
            Hover or tap a candidate to inspect companion mass uncertainty; click to pin,
            double-click or press Enter to open dossier.
          </span>
        )}
      </div>

      {/* SVG Figure */}
      <div className="px-2 pt-3 pb-2 sm:px-4">
        {visiblePoints.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 bg-[var(--bg-subtle,#fafafa)]/50 px-4 py-12 text-center text-xs text-[var(--ink-muted,#71717a)]">
            <p>No candidates fall in the selected companion mass regime.</p>
            <button
              type="button"
              onClick={() => handleRegimeChange("all")}
              className="font-medium text-[var(--accent,#1d4ed8)] underline underline-offset-2"
            >
              Reset to all masses
            </button>
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            role="img"
            aria-label={`${title}. Companion mass in solar masses versus orbital period in days across ${visiblePoints.length} passed candidates${massRegimeSuffix(regime)}.`}
            onMouseLeave={() => setHovered(null)}
            className="block h-auto w-full select-none tnum"
          >
            <defs>
              <clipPath id={clipId}>
                <rect x={MARGIN.left} y={MARGIN.top} width={PLOT_W} height={PLOT_H} />
              </clipPath>
            </defs>

            <rect
              x={MARGIN.left}
              y={MARGIN.top}
              width={PLOT_W}
              height={PLOT_H}
              fill={DV_COLORS.bgCanvas}
              onClick={() => {
                setPinned(null);
                setHovered(null);
              }}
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
                  pointerEvents="none"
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
                  pointerEvents="none"
                />
              );
            })}

            {/* Physical mass regime reference lines */}
            {regimeLines.map((line) => {
              const y = yScale(line.mass);
              const labelY = y - MARGIN.top < 14 ? y + 12 : y - 5;
              return (
                <g key={`regime-${line.mass}`} pointerEvents="none">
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
                    x={MARGIN.left + PLOT_W - 12}
                    y={labelY}
                    textAnchor="end"
                    fontSize="11.5"
                    fill={DV_COLORS.inkSecondary}
                    stroke="#ffffff"
                    strokeWidth="3"
                    paintOrder="stroke"
                  >
                    {line.label}
                  </text>
                </g>
              );
            })}

            {/* Precision dashed crosshair guides to X and Y axes */}
            {activeCoords ? (
              <g data-export-ignore="true" pointerEvents="none">
                <line
                  x1={activeCoords.cx}
                  x2={activeCoords.cx}
                  y1={activeCoords.cy}
                  y2={MARGIN.top + PLOT_H}
                  stroke={isPinnedActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                  strokeWidth="1.05"
                  strokeDasharray="3 3"
                  opacity={isPinnedActive ? "0.75" : "0.55"}
                />
                <line
                  x1={MARGIN.left}
                  x2={activeCoords.cx}
                  y1={activeCoords.cy}
                  y2={activeCoords.cy}
                  stroke={isPinnedActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                  strokeWidth="1.05"
                  strokeDasharray="3 3"
                  opacity={isPinnedActive ? "0.75" : "0.55"}
                />
              </g>
            ) : null}

            {/* Plot frame */}
            <rect
              x={MARGIN.left}
              y={MARGIN.top}
              width={PLOT_W}
              height={PLOT_H}
              fill="none"
              stroke={DV_COLORS.axis}
              strokeWidth="1"
              pointerEvents="none"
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
                    y={MARGIN.top + PLOT_H + 21}
                    textAnchor="middle"
                    fontSize="12"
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
                    fontSize="12"
                    fill={DV_COLORS.inkSecondary}
                  >
                    {t.label}
                  </text>
                </g>
              );
            })}

            {/* Axis read-off coordinate badges */}
            {activeCoords ? (
              <g data-export-ignore="true" pointerEvents="none">
                {(() => {
                  const tagX = clamp(
                    activeCoords.cx - activeXTagW / 2,
                    MARGIN.left,
                    MARGIN.left + PLOT_W - activeXTagW
                  );
                  const tagY = MARGIN.top + PLOT_H + 5;
                  return (
                    <g>
                      <line
                        x1={activeCoords.cx}
                        x2={activeCoords.cx}
                        y1={MARGIN.top + PLOT_H}
                        y2={tagY}
                        stroke={isPinnedActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                        strokeWidth="1.4"
                      />
                      <rect
                        x={tagX}
                        y={tagY}
                        width={activeXTagW}
                        height={19}
                        rx={3}
                        fill={isPinnedActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                      />
                      <text
                        x={tagX + activeXTagW / 2}
                        y={tagY + 13}
                        textAnchor="middle"
                        fontSize="10.5"
                        fontWeight="600"
                        fill="#ffffff"
                      >
                        {activeCoords.xText}
                      </text>
                    </g>
                  );
                })()}

                {(() => {
                  const tagX = MARGIN.left - activeYTagW - 5;
                  const tagY = clamp(
                    activeCoords.cy - 9,
                    MARGIN.top,
                    MARGIN.top + PLOT_H - 18
                  );
                  return (
                    <g>
                      <line
                        x1={tagX + activeYTagW}
                        x2={MARGIN.left}
                        y1={activeCoords.cy}
                        y2={activeCoords.cy}
                        stroke={isPinnedActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                        strokeWidth="1.4"
                      />
                      <rect
                        x={tagX}
                        y={tagY}
                        width={activeYTagW}
                        height={18}
                        rx={3}
                        fill={isPinnedActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                      />
                      <text
                        x={tagX + activeYTagW / 2}
                        y={tagY + 12.5}
                        textAnchor="middle"
                        fontSize="10.5"
                        fontWeight="600"
                        fill="#ffffff"
                      >
                        {activeCoords.yText}
                      </text>
                    </g>
                  );
                })()}
              </g>
            ) : null}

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
              x={13}
              y={MARGIN.top + PLOT_H / 2}
              textAnchor="middle"
              fontSize="12.5"
              fontWeight="500"
              fill={DV_COLORS.inkPrimary}
              transform={`rotate(-90 13 ${MARGIN.top + PLOT_H / 2})`}
            >
              Companion mass M₂ (M☉, log scale)
            </text>

            {/* Clipped error bars and markers */}
            <g clipPath={`url(#${clipId})`}>
              {visiblePoints.map((pt) => {
                const cx = xScale(pt.period);
                const yLo = yScale(pt.mass.low);
                const yHi = yScale(pt.mass.high);
                const xLo = xScale(pt.periodLow);
                const xHi = xScale(pt.periodHigh);
                const isActive = displayActive?.discovery.source_id === pt.discovery.source_id;
                const style =
                  colorBy === "verification"
                    ? verificationStyle(pt.discovery.verification?.overall_status)
                    : classificationStyle(pt.discovery.classification);

                return (
                  <g
                    key={`err-${pt.discovery.source_id}`}
                    opacity={isActive ? 0.95 : 0.55}
                    pointerEvents="none"
                  >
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
              {visiblePoints.map((pt) => {
                const cx = xScale(pt.period);
                const cy = yScale(pt.mass.center);
                const style =
                  colorBy === "verification"
                    ? verificationStyle(pt.discovery.verification?.overall_status)
                    : classificationStyle(pt.discovery.classification);
                const isActive = displayActive?.discovery.source_id === pt.discovery.source_id;
                const isThisPinned = pinned?.discovery.source_id === pt.discovery.source_id;
                const isFocused = focusedId === pt.discovery.source_id;
                const radius = isActive ? 5.6 : 4.5;
                const label = pt.discovery.designation ?? `Gaia DR4 ${pt.discovery.source_id}`;

                return (
                  <g
                    key={`pt-${pt.discovery.source_id}`}
                    tabIndex={0}
                    role="button"
                    aria-label={`${label}, companion mass ${fmtMass(pt.mass.center)} solar masses, period ${fmtNum(pt.period, 2)} days, ${style.label}. Press Space to pin or Enter to open dossier.`}
                    onMouseEnter={() => setHovered(pt)}
                    onFocus={() => {
                      setFocusedId(pt.discovery.source_id);
                      setHovered(pt);
                    }}
                    onBlur={() => {
                      setFocusedId(null);
                      setHovered(null);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePinToggle(pt);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      navigateToSource(pt.discovery.source_id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        navigateToSource(pt.discovery.source_id);
                      } else if (e.key === " ") {
                        e.preventDefault();
                        handlePinToggle(pt);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                  >
                    <circle cx={cx} cy={cy} r={10.5} fill="transparent" />
                    {isActive || isFocused ? (
                      <circle
                        data-export-ignore="true"
                        pointerEvents="none"
                        cx={cx}
                        cy={cy}
                        r={isFocused ? 10.5 : 9.5}
                        fill={isFocused || isThisPinned ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                        fillOpacity="0.12"
                        stroke={isFocused || isThisPinned ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                        strokeWidth={isFocused ? "2.2" : isThisPinned ? "1.75" : "1.45"}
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

              {/* Top-layer focus halo ring so active marker is never occluded by neighbors */}
              {activeCoords ? (
                <circle
                  data-export-ignore="true"
                  pointerEvents="none"
                  cx={activeCoords.cx}
                  cy={activeCoords.cy}
                  r={isActiveFocused ? 10.5 : 9.5}
                  fill="none"
                  stroke={isActiveFocused || isPinnedActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                  strokeWidth={isActiveFocused ? "2.2" : isPinnedActive ? "1.8" : "1.5"}
                />
              ) : null}
            </g>
          </svg>
        )}
      </div>

      {/* Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
        {regime === "all"
          ? `Companion mass M₂ (M☉) versus orbital period P (days) for N = ${plotted.length} passed candidates with dynamical mass estimates.`
          : `Showing ${visiblePoints.length} of ${plotted.length} passed candidates${massRegimeSuffix(regime)}.`}{" "}
        Vertical error bars show 16th–84th posterior quantiles, falling back to formal symmetric
        uncertainties where a low-ESS chain (ESS &lt; 100) excludes the primary point estimate
        {lowEssFallbackCount > 0 ? ` (${lowEssFallbackCount} fits)` : ""}. Dashed guides mark the
        0.013 M☉ deuterium-burning boundary, 0.08 M☉ hydrogen-burning limit, and 1.4 M☉
        Chandrasekhar limit.
      </figcaption>
    </figure>
  );
}
