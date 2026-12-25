"use client";

import { useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, X } from "lucide-react";
import type { Discovery, RejectedCandidate } from "@/lib/types";
import { fmtNum, formatMode } from "@/lib/format";
import {
  DV_COLORS,
  GAIA_REFERENCE_PERIODS,
  clamp,
  createLinearScale,
  createLogScale,
  diamondPath,
  downloadSvgElement,
  formatAxisPeriod,
  generateAdaptiveLogTicks,
  generateLinearTicks,
  generateLogMinorTicks,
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

type PeriodRegime = "all" | "short" | "mid" | "long";

type ActivePoint =
  | { kind: "discovery"; item: Discovery }
  | { kind: "rejected"; item: RejectedCandidate };

const PERIOD_REGIMES: ReadonlyArray<{ id: PeriodRegime; label: string }> = [
  { id: "all", label: "All periods" },
  { id: "short", label: "< 100 d" },
  { id: "mid", label: "100–600 d" },
  { id: "long", label: "> 600 d" },
];

const VIEW_W = 620;
const VIEW_H = 382;
const MARGIN = { top: 32, right: 22, bottom: 56, left: 68 };
const PLOT_W = VIEW_W - MARGIN.left - MARGIN.right;
const PLOT_H = VIEW_H - MARGIN.top - MARGIN.bottom;

const ECC_VETTING_CUT = 0.985;

function inPeriodRegime(period: number, regime: PeriodRegime): boolean {
  if (regime === "short") return period < 100;
  if (regime === "mid") return period >= 100 && period <= 600;
  if (regime === "long") return period > 600;
  return true;
}

function regimeCaptionSuffix(regime: PeriodRegime): string {
  if (regime === "short") return " (< 100 d regime)";
  if (regime === "mid") return " (100–600 d regime)";
  if (regime === "long") return " (> 600 d regime)";
  return "";
}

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

function isSamePoint(a: ActivePoint | null, b: ActivePoint | null): boolean {
  if (!a || !b) return false;
  return a.kind === b.kind && a.item.source_id === b.item.source_id;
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
  const clipId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [showRejected, setShowRejected] = useState(defaultShowRejected);
  const [regime, setRegime] = useState<PeriodRegime>("all");
  const [hovered, setHovered] = useState<ActivePoint | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [pinned, setPinned] = useState<ActivePoint | null>(null);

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

  const visibleDiscoveries = useMemo(
    () => validDiscoveries.filter((d) => inPeriodRegime(d.period, regime)),
    [validDiscoveries, regime]
  );

  const visibleRejected = useMemo(
    () => validRejected.filter((r) => inPeriodRegime(r.period, regime)),
    [validRejected, regime]
  );

  const omittedRejectedCount = rejected.length - validRejected.length;

  const modeCounts = useMemo(() => {
    const counts = { joint: 0, astro: 0, triple: 0 };
    for (const d of visibleDiscoveries) {
      if (d.mode === "joint") counts.joint += 1;
      else if (d.mode === "triple") counts.triple += 1;
      else counts.astro += 1;
    }
    return counts;
  }, [visibleDiscoveries]);

  const { xDomain, xScale, yScale, xTicks, xMinorTicks, yTicks } = useMemo(() => {
    const allPeriods: number[] = validDiscoveries.map((d) => d.period);
    if (showRejected) {
      for (const r of validRejected) allPeriods.push(r.period);
    }
    const visPeriods: number[] = visibleDiscoveries.map((d) => d.period);
    if (showRejected) {
      for (const r of visibleRejected) visPeriods.push(r.period);
    }

    const minAll = allPeriods.length > 0 ? Math.min(...allPeriods) : 10;
    const maxAll = allPeriods.length > 0 ? Math.max(...allPeriods) : 3500;
    const minVis = visPeriods.length > 0 ? Math.min(...visPeriods) : minAll;
    const maxVis = visPeriods.length > 0 ? Math.max(...visPeriods) : maxAll;

    let domainMin = minAll < 10 ? Math.pow(10, Math.floor(Math.log10(minAll))) : 10;
    let domainMax = 5000;
    if (maxAll > 5000) {
      domainMax = maxAll > 30000 ? 100000 : maxAll > 10000 ? 30000 : 10000;
    }

    if (regime === "short") {
      domainMin = minVis < 10 ? Math.max(1, Math.pow(10, Math.floor(Math.log10(minVis)))) : 10;
      domainMax = 110;
    } else if (regime === "mid") {
      domainMin = 90;
      domainMax = 650;
    } else if (regime === "long") {
      domainMin = 550;
      domainMax =
        maxVis > 5000
          ? maxVis > 30000
            ? 100000
            : maxVis > 10000
              ? 30000
              : 10000
          : 5000;
    }

    const xS = createLogScale([domainMin, domainMax], [MARGIN.left, MARGIN.left + PLOT_W]);
    const yS = createLinearScale([0, 1.03], [MARGIN.top + PLOT_H, MARGIN.top]);

    return {
      xDomain: [domainMin, domainMax] as const,
      xScale: xS,
      yScale: yS,
      xTicks: generateAdaptiveLogTicks(domainMin, domainMax, xS, 54),
      xMinorTicks: generateLogMinorTicks(domainMin, domainMax),
      yTicks: generateLinearTicks(0, 1.0, 0.2, 1),
    };
  }, [validDiscoveries, validRejected, visibleDiscoveries, visibleRejected, showRejected, regime]);

  const active = hovered ?? pinned;
  const activeIsVisible =
    active !== null &&
    inPeriodRegime(active.item.period, regime) &&
    (active.kind === "discovery" || showRejected);
  const displayActive = activeIsVisible ? active : null;
  const isPinnedActive = displayActive !== null && isSamePoint(displayActive, pinned);
  const isActiveFocused =
    displayActive !== null &&
    focusedKey ===
      `${displayActive.kind === "discovery" ? "disc" : "rej"}-${displayActive.item.source_id}`;

  const navigateToSource = (sourceId: string) => {
    if (onSelectSource) {
      onSelectSource(sourceId);
      return;
    }
    router.push(`/star/${sourceId}`);
  };

  const handleRegimeChange = (nextRegime: PeriodRegime) => {
    setRegime(nextRegime);
    setHovered(null);
    if (pinned && !inPeriodRegime(pinned.item.period, nextRegime)) {
      setPinned(null);
    }
  };

  const handleToggleRejected = () => {
    setShowRejected((prev) => {
      const next = !prev;
      if (!next && pinned?.kind === "rejected") {
        setPinned(null);
      }
      if (!next && hovered?.kind === "rejected") {
        setHovered(null);
      }
      return next;
    });
  };

  const handlePinToggle = (pt: ActivePoint) => {
    setPinned((prev) => (isSamePoint(prev, pt) ? null : pt));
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
          No fitted orbits with valid period and eccentricity are available to plot.
        </p>
        <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs text-[var(--ink-muted,#71717a)] tnum sm:px-5">
          N = 0 passed candidates. Units: orbital period P in days (log scale), eccentricity e
          dimensionless.
        </figcaption>
      </figure>
    );
  }

  const activeCoords = displayActive
    ? {
        cx: xScale(displayActive.item.period),
        cy: yScale(displayActive.item.eccentricity),
        xText: formatAxisPeriod(displayActive.item.period),
        yText: displayActive.item.eccentricity.toFixed(3),
      }
    : null;

  const activeXTagW = activeCoords ? Math.max(52, activeCoords.xText.length * 6.3 + 12) : 0;
  const activeYTagW = 42;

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
                downloadSvgElement(svgRef.current, "starbuster-period-eccentricity.svg")
              }
              className="no-print inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)] hover:text-[var(--ink-primary,#18181b)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download SVG</span>
            </button>
          ) : null}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          {/* Shape + color redundant legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--ink-secondary,#52525b)] tnum">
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
                Rejected ({visibleRejected.length})
              </span>
            ) : null}
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            {/* Segmented period regime selector */}
            <div
              role="group"
              aria-label="Period regime zoom"
              className="inline-flex flex-wrap items-center rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] p-0.5 text-xs tnum"
            >
              {PERIOD_REGIMES.map((opt) => {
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

            {validRejected.length > 0 ? (
              <button
                type="button"
                onClick={handleToggleRejected}
                aria-pressed={showRejected}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors tnum ${
                  showRejected
                    ? "border-[var(--accent,#1d4ed8)] bg-[var(--accent-subtle,#eff6ff)] text-[var(--accent,#1d4ed8)]"
                    : "border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)] hover:text-[var(--ink-primary,#18181b)]"
                }`}
              >
                {showRejected ? "Hide" : "Show"} rejected ({validRejected.length})
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Fixed-layout Interactive Readout Bar */}
      <div
        aria-live="polite"
        className="flex min-h-[60px] items-center border-y border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs leading-5 tnum sm:h-[60px] sm:overflow-hidden sm:px-5 sm:py-0"
      >
        {displayActive?.kind === "discovery" ? (
          <div className="flex w-full flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="min-w-0 flex-1 space-y-0.5 text-[var(--ink-secondary,#52525b)]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 sm:flex-nowrap sm:overflow-hidden">
                {isPinnedActive ? (
                  <span className="inline-flex h-5 shrink-0 items-center rounded border border-[var(--accent-border,#bfdbfe)] bg-[var(--accent-subtle,#eff6ff)] px-1.5 text-[11px] font-medium leading-none text-[var(--accent,#1d4ed8)]">
                    Pinned
                  </span>
                ) : null}
                <span className="shrink-0 font-semibold text-[var(--ink-primary,#18181b)]">
                  {displayActive.item.designation ?? "Candidate"}
                </span>
                <code className="font-code shrink-0 text-[11px] text-[var(--ink-muted,#71717a)]">
                  {displayActive.item.source_id}
                </code>
                <span className="min-w-0 truncate">
                  {displayActive.item.simbad_id
                    ? displayActive.item.simbad_id.replace(/\s+/g, " ").trim()
                    : "No SIMBAD match"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 sm:flex-nowrap sm:overflow-hidden">
                <span className="shrink-0">
                  P ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {fmtNum(displayActive.item.period, 2)} d
                  </strong>
                </span>
                <span className="shrink-0">
                  e ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {fmtNum(displayActive.item.eccentricity, 3)}
                  </strong>
                </span>
                <span className="shrink-0">
                  a₀ ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {fmtNum(displayActive.item.semi_major_axis, 3)} mas
                  </strong>
                </span>
                <span className="shrink-0">
                  ΔBIC_j ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {fmtNum(displayActive.item.dbic_vs_jerk, 1)}
                  </strong>
                </span>
                <span className="min-w-0 truncate">
                  Verification:{" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {verdictText(displayActive.item.verification?.overall_status)}
                  </strong>
                </span>
              </div>
            </div>
            <div className="flex h-6 shrink-0 items-center gap-2 whitespace-nowrap">
              {onSelectSource ? (
                <button
                  type="button"
                  onClick={() => navigateToSource(displayActive.item.source_id)}
                  className="font-medium text-[var(--accent,#1d4ed8)] underline decoration-[var(--accent-border,#bfdbfe)] underline-offset-2 hover:decoration-[var(--accent,#1d4ed8)]"
                >
                  Open {displayActive.item.designation ?? "source"} dossier →
                </button>
              ) : (
                <Link
                  href={`/star/${displayActive.item.source_id}`}
                  className="font-medium text-[var(--accent,#1d4ed8)] underline decoration-[var(--accent-border,#bfdbfe)] underline-offset-2 hover:decoration-[var(--accent,#1d4ed8)]"
                >
                  Open {displayActive.item.designation ?? "source"} dossier →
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
        ) : displayActive?.kind === "rejected" ? (
          <div className="flex w-full flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="min-w-0 flex-1 space-y-0.5 text-[var(--ink-secondary,#52525b)]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 sm:flex-nowrap sm:overflow-hidden">
                {isPinnedActive ? (
                  <span className="inline-flex h-5 shrink-0 items-center rounded border border-[var(--border-strong,#d4d4d8)] bg-[var(--bg-canvas,#ffffff)] px-1.5 text-[11px] font-medium leading-none text-[var(--ink-secondary,#52525b)]">
                    Pinned
                  </span>
                ) : null}
                <span className="shrink-0 font-semibold text-[var(--ink-primary,#18181b)]">
                  Rejected primary fit
                </span>
                <code className="font-code shrink-0 text-[11px] text-[var(--ink-muted,#71717a)]">
                  {displayActive.item.source_id}
                </code>
                <span className="min-w-0 truncate">
                  {formatMode(displayActive.item.mode)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 sm:flex-nowrap sm:overflow-hidden">
                <span className="shrink-0">
                  P ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {fmtNum(displayActive.item.period, 2)} d
                  </strong>
                </span>
                <span className="shrink-0">
                  e ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {fmtNum(displayActive.item.eccentricity, 3)}
                  </strong>
                </span>
                <span className="shrink-0">
                  ΔBIC_j ={" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {fmtNum(displayActive.item.dbic_vs_jerk, 1)}
                  </strong>
                </span>
                {displayActive.item.reasons.length > 0 ? (
                  <span className="min-w-0 truncate text-[var(--ink-muted,#71717a)]">
                    Cut: {displayActive.item.reasons.slice(0, 2).join(", ")}
                  </span>
                ) : null}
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
            Hover or tap a marker to inspect orbital parameters; click to pin, double-click or press
            Enter to open dossier.
          </span>
        )}
      </div>

      {/* SVG Figure */}
      <div className="px-2 pt-3 pb-2 sm:px-4">
        {visibleDiscoveries.length === 0 && (!showRejected || visibleRejected.length === 0) ? (
          <div className="flex flex-col items-center justify-center gap-2 bg-[var(--bg-subtle,#fafafa)]/50 px-4 py-12 text-center text-xs text-[var(--ink-muted,#71717a)]">
            <p>No orbits fall in the selected period range.</p>
            <button
              type="button"
              onClick={() => handleRegimeChange("all")}
              className="font-medium text-[var(--accent,#1d4ed8)] underline underline-offset-2"
            >
              Reset to all periods
            </button>
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            role="img"
            aria-label={`${title}. Logarithmic orbital period versus eccentricity across ${visibleDiscoveries.length} passed orbits${showRejected ? ` and ${visibleRejected.length} rejected fits` : ""}${regimeCaptionSuffix(regime)}.`}
            onMouseLeave={() => setHovered(null)}
            className="block h-auto w-full select-none tnum"
          >
            <defs>
              <clipPath id={clipId}>
                <rect x={MARGIN.left} y={MARGIN.top} width={PLOT_W} height={PLOT_H} />
              </clipPath>
            </defs>

            {/* Plot background (click clears pin) */}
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
                  strokeWidth="0.8"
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

            {/* Reference period alias & baseline lines */}
            {refLines.map((ref) => {
              const x = xScale(ref.period);
              const labelX = clamp(x, MARGIN.left + 44, MARGIN.left + PLOT_W - 44);
              return (
                <g key={`ref-${ref.period}`} pointerEvents="none">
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
                    x={labelX}
                    y={MARGIN.top - 9}
                    textAnchor="middle"
                    fontSize="11.5"
                    fill={DV_COLORS.inkSecondary}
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
              pointerEvents="none"
            />
            <text
              x={MARGIN.left + PLOT_W - 14}
              y={yCut + 15}
              textAnchor="end"
              fontSize="11.5"
              fontWeight="500"
              fill={DV_COLORS.vermilionFill}
              stroke="#ffffff"
              strokeWidth="3"
              paintOrder="stroke"
              pointerEvents="none"
            >
              e = 0.985 cut
            </text>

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

            {/* Outer plot frame */}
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
                {/* X axis coordinate badge */}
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

                {/* Y axis coordinate badge */}
                {(() => {
                  const tagX = Math.max(22, MARGIN.left - activeYTagW - 5);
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
              x={14}
              y={MARGIN.top + PLOT_H / 2}
              textAnchor="middle"
              fontSize="12.5"
              fontWeight="500"
              fill={DV_COLORS.inkPrimary}
              transform={`rotate(-90 14 ${MARGIN.top + PLOT_H / 2})`}
            >
              Eccentricity e
            </text>

            {/* Clipped data markers */}
            <g clipPath={`url(#${clipId})`}>
              {/* Rejected layer (drawn beneath passing candidates) */}
              {showRejected
                ? visibleRejected.map((r) => {
                    const cx = xScale(r.period);
                    const cy = yScale(r.eccentricity);
                    const isActive =
                      displayActive?.kind === "rejected" &&
                      displayActive.item.source_id === r.source_id;
                    const isThisPinned =
                      pinned?.kind === "rejected" && pinned.item.source_id === r.source_id;
                    const isFocused = focusedKey === `rej-${r.source_id}`;
                    return (
                      <g
                        key={`rej-${r.source_id}`}
                        tabIndex={0}
                        role="button"
                        aria-label={`Rejected source ${r.source_id}, period ${fmtNum(r.period, 1)} days, eccentricity ${fmtNum(r.eccentricity, 3)}. Press Space to pin.`}
                        onMouseEnter={() => setHovered({ kind: "rejected", item: r })}
                        onFocus={() => {
                          setFocusedKey(`rej-${r.source_id}`);
                          setHovered({ kind: "rejected", item: r });
                        }}
                        onBlur={() => {
                          setFocusedKey(null);
                          setHovered(null);
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePinToggle({ kind: "rejected", item: r });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === " " || e.key === "Enter") {
                            e.preventDefault();
                            handlePinToggle({ kind: "rejected", item: r });
                          }
                        }}
                        className="cursor-pointer focus:outline-none"
                      >
                        <circle cx={cx} cy={cy} r={8.5} fill="transparent" />
                        {isActive || isFocused ? (
                          <circle
                            data-export-ignore="true"
                            pointerEvents="none"
                            cx={cx}
                            cy={cy}
                            r={isFocused ? 9.5 : 8}
                            fill={isFocused || isThisPinned ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                            fillOpacity="0.12"
                            stroke={isFocused || isThisPinned ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                            strokeWidth={isFocused ? "2.1" : isThisPinned ? "1.6" : "1.35"}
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
              {visibleDiscoveries.map((d) => {
                const cx = xScale(d.period);
                const cy = yScale(d.eccentricity);
                const style = modeStyle(d.mode);
                const isActive =
                  displayActive?.kind === "discovery" &&
                  displayActive.item.source_id === d.source_id;
                const isThisPinned =
                  pinned?.kind === "discovery" && pinned.item.source_id === d.source_id;
                const isFocused = focusedKey === `disc-${d.source_id}`;
                const radius = isActive ? 5.6 : 4.5;
                const label = d.designation ?? `Gaia DR4 ${d.source_id}`;

                return (
                  <g
                    key={`disc-${d.source_id}`}
                    tabIndex={0}
                    role="button"
                    aria-label={`${label}, ${style.label}, period ${fmtNum(d.period, 2)} days, eccentricity ${fmtNum(d.eccentricity, 3)}. Press Space to pin or Enter to open dossier.`}
                    onMouseEnter={() => setHovered({ kind: "discovery", item: d })}
                    onFocus={() => {
                      setFocusedKey(`disc-${d.source_id}`);
                      setHovered({ kind: "discovery", item: d });
                    }}
                    onBlur={() => {
                      setFocusedKey(null);
                      setHovered(null);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePinToggle({ kind: "discovery", item: d });
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      navigateToSource(d.source_id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        navigateToSource(d.source_id);
                      } else if (e.key === " ") {
                        e.preventDefault();
                        handlePinToggle({ kind: "discovery", item: d });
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

      {/* Academic Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
        {regime === "all"
          ? `Passed primary orbits (N = ${validDiscoveries.length}: ${modeCounts.joint} joint, ${modeCounts.astro} astrometry, ${modeCounts.triple} orbit + acceleration)`
          : `Showing ${visibleDiscoveries.length} of ${validDiscoveries.length} passed primary orbits${regimeCaptionSuffix(regime)} (${modeCounts.joint} joint, ${modeCounts.astro} astrometry, ${modeCounts.triple} orbit + acceleration)`}
        {showRejected
          ? ` overlaid with ${visibleRejected.length} rejected primary fits${
              omittedRejectedCount > 0 && regime === "all"
                ? ` (${omittedRejectedCount} failed fits without orbital parameters omitted)`
                : ""
            }`
          : ""}
        . Vertical dashed guides mark the 63 d Gaia precession alias, 365.25 d parallax alias, and
        2008 d DR4 baseline; the horizontal line marks the e = 0.985 vetting cut.
      </figcaption>
    </figure>
  );
}
