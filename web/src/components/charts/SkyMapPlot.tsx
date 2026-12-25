"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, X } from "lucide-react";
import type { Discovery, RejectedCandidate } from "@/lib/types";
import { fmtNum, formatMode } from "@/lib/format";
import {
  DV_COLORS,
  buildGalacticPlaneCurves,
  buildMollweideGraticule,
  clamp,
  diamondPath,
  downloadSvgElement,
  equatorialToGalactic,
  formatGalacticLatitude,
  formatGalacticLongitude,
  formatRaHours,
  formatSignedDec,
  galacticToEquatorial,
  projectMollweide,
  triangleUpPath,
} from "@/lib/charts";

export interface SkyMapPlotProps {
  discoveries: Discovery[];
  rejected?: RejectedCandidate[];
  defaultShowRejected?: boolean;
  colorBy?: "mode" | "tier";
  figureNumber?: string | number;
  title?: string;
  showDownload?: boolean;
  className?: string;
  onSelectSource?: (sourceId: string) => void;
}

type SkyFilter = "all" | "passed" | "joint";

type RejectedWithMeta = RejectedCandidate & {
  metadata?: {
    ra?: number;
    dec?: number;
    phot_g_mean_mag?: number;
  } | null;
};

interface SkyDiscoveryPoint {
  kind: "discovery";
  item: Discovery;
  ra: number;
  dec: number;
  galL: number;
  galB: number;
  x: number;
  y: number;
}

interface SkyRejectedPoint {
  kind: "rejected";
  item: RejectedWithMeta;
  ra: number;
  dec: number;
  galL: number;
  galB: number;
  x: number;
  y: number;
}

type SkyPoint = SkyDiscoveryPoint | SkyRejectedPoint;

const VIEW_W = 640;
const VIEW_H = 362;
const CX = 320;
const CY = 182;
const RX = 266;
const RY = 134;

const NICHE_LABELS: Record<string, string> = {
  hunt_v2: "High-RUWE unmodeled",
  hunt_sb1_compact: "SB1 compact upgrade",
  hunt_unmodeled_rv_astro: "Unmodeled RV + astro",
  hunt_wd_companion: "White-dwarf companion",
  hunt_mdwarf_planet: "Nearby M-dwarf planet",
  hunt_metal_poor_giant: "Metal-poor giant",
  candidates: "Blind astrometric sample",
  hunt_accel: "Accelerating stars",
  hunt_exoplanet: "Exoplanet / brown dwarf",
  hunt_halo_bh: "Halo dark companion",
  hunt_dark: "Dark remnant sample",
};

function formatNicheLabel(niche: string): string {
  return NICHE_LABELS[niche] ?? niche.replace(/_/g, " ");
}

function skyStyle(
  d: Discovery,
  colorBy: "mode" | "tier"
): { key: string; label: string; color: string; shape: "circle" | "diamond" | "triangle" } {
  if (colorBy === "tier") {
    if (d.tier === "GOLD") {
      return { key: "GOLD", label: "Gold", color: DV_COLORS.blue, shape: "circle" };
    }
    if (d.tier === "VERIFIED") {
      return { key: "VERIFIED", label: "Verified", color: DV_COLORS.teal, shape: "diamond" };
    }
    return { key: "PROVISIONAL", label: "Provisional", color: DV_COLORS.amber, shape: "triangle" };
  }

  if (d.mode === "joint") {
    return { key: "joint", label: "Joint astro+RV", color: DV_COLORS.blue, shape: "circle" };
  }
  if (d.mode === "triple") {
    return { key: "triple", label: "Orbit + accel", color: DV_COLORS.vermilion, shape: "triangle" };
  }
  return { key: "astro", label: "Astrometry", color: DV_COLORS.teal, shape: "diamond" };
}

function isSameSkyPoint(a: SkyPoint | null, b: SkyPoint | null): boolean {
  if (!a || !b) return false;
  return a.kind === b.kind && a.item.source_id === b.item.source_id;
}

export function SkyMapPlot({
  discoveries,
  rejected = [],
  defaultShowRejected = true,
  colorBy: initialColorBy = "mode",
  figureNumber,
  title = "All-sky distribution in equatorial coordinates",
  showDownload = true,
  className = "",
  onSelectSource,
}: SkyMapPlotProps) {
  const router = useRouter();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [skyFilter, setSkyFilter] = useState<SkyFilter>(
    defaultShowRejected ? "all" : "passed"
  );
  const [colorBy, setColorBy] = useState<"mode" | "tier">(initialColorBy);
  const [hovered, setHovered] = useState<SkyPoint | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [pinned, setPinned] = useState<SkyPoint | null>(null);

  const graticule = useMemo(() => buildMollweideGraticule(CX, CY, RX, RY, 60, 30), []);
  const galacticCurves = useMemo(() => buildGalacticPlaneCurves(CX, CY, RX, RY, 1.5), []);
  const galacticCenter = useMemo(() => {
    const eq = galacticToEquatorial(0, 0);
    return projectMollweide(eq.ra, eq.dec, CX, CY, RX, RY);
  }, []);

  const discoveryPoints = useMemo<SkyDiscoveryPoint[]>(() => {
    const out: SkyDiscoveryPoint[] = [];
    for (const d of discoveries) {
      const ra = d.metadata?.ra;
      const dec = d.metadata?.dec;
      if (
        typeof ra !== "number" ||
        !Number.isFinite(ra) ||
        typeof dec !== "number" ||
        !Number.isFinite(dec)
      ) {
        continue;
      }
      const pt = projectMollweide(ra, dec, CX, CY, RX, RY);
      const gal = equatorialToGalactic(ra, dec);
      out.push({
        kind: "discovery",
        item: d,
        ra,
        dec,
        galL: gal.l,
        galB: gal.b,
        x: pt.x,
        y: pt.y,
      });
    }
    return out;
  }, [discoveries]);

  const rejectedPoints = useMemo<SkyRejectedPoint[]>(() => {
    const out: SkyRejectedPoint[] = [];
    for (const raw of rejected) {
      const r = raw as RejectedWithMeta;
      const ra = r.metadata?.ra;
      const dec = r.metadata?.dec;
      if (
        typeof ra !== "number" ||
        !Number.isFinite(ra) ||
        typeof dec !== "number" ||
        !Number.isFinite(dec)
      ) {
        continue;
      }
      const pt = projectMollweide(ra, dec, CX, CY, RX, RY);
      const gal = equatorialToGalactic(ra, dec);
      out.push({
        kind: "rejected",
        item: r,
        ra,
        dec,
        galL: gal.l,
        galB: gal.b,
        x: pt.x,
        y: pt.y,
      });
    }
    return out;
  }, [rejected]);

  const showRejected = skyFilter === "all" && rejectedPoints.length > 0;

  const visibleDiscoveries = useMemo(() => {
    if (skyFilter === "joint") {
      return discoveryPoints.filter((pt) => pt.item.mode === "joint");
    }
    return discoveryPoints;
  }, [discoveryPoints, skyFilter]);

  const jointCount = useMemo(
    () => discoveryPoints.filter((pt) => pt.item.mode === "joint").length,
    [discoveryPoints]
  );

  const legendItems = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        color: string;
        shape: "circle" | "diamond" | "triangle";
        count: number;
      }
    >();
    for (const pt of visibleDiscoveries) {
      const style = skyStyle(pt.item, colorBy);
      const existing = map.get(style.key);
      if (existing) existing.count += 1;
      else map.set(style.key, { ...style, count: 1 });
    }
    return Array.from(map.values());
  }, [visibleDiscoveries, colorBy]);

  const active = hovered ?? pinned;
  const activeIsVisible = useMemo(() => {
    if (!active) return false;
    if (active.kind === "rejected") return showRejected;
    if (skyFilter === "joint") return active.item.mode === "joint";
    return true;
  }, [active, showRejected, skyFilter]);

  const displayActive = activeIsVisible ? active : null;
  const isPinnedActive = displayActive !== null && isSameSkyPoint(displayActive, pinned);
  const isActiveFocused =
    displayActive !== null &&
    focusedKey ===
      `${displayActive.kind === "discovery" ? "sky-disc" : "sky-rej"}-${displayActive.item.source_id}`;

  const navigateToSource = (sourceId: string) => {
    if (onSelectSource) {
      onSelectSource(sourceId);
      return;
    }
    router.push(`/star/${sourceId}`);
  };

  const handleFilterChange = (nextFilter: SkyFilter) => {
    setSkyFilter(nextFilter);
    setHovered(null);
    if (pinned) {
      if (nextFilter !== "all" && pinned.kind === "rejected") {
        setPinned(null);
      } else if (
        nextFilter === "joint" &&
        pinned.kind === "discovery" &&
        pinned.item.mode !== "joint"
      ) {
        setPinned(null);
      }
    }
  };

  const handlePinToggle = (pt: SkyPoint) => {
    setPinned((prev) => (isSameSkyPoint(prev, pt) ? null : pt));
  };

  if (discoveryPoints.length === 0 && rejectedPoints.length === 0) {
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
          No equatorial sky coordinates are available to project.
        </p>
        <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs text-[var(--ink-muted,#71717a)] tnum sm:px-5">
          N = 0 sources. Mollweide equal-area projection, ICRS J2000 equatorial frame.
        </figcaption>
      </figure>
    );
  }

  const filterOptions: ReadonlyArray<{ id: SkyFilter; label: string }> = [
    {
      id: "all",
      label:
        rejectedPoints.length > 0
          ? `All (${discoveryPoints.length + rejectedPoints.length})`
          : `All (${discoveryPoints.length})`,
    },
    { id: "passed", label: `Passed only (${discoveryPoints.length})` },
    { id: "joint", label: `Joint astro+RV (${jointCount})` },
  ];

  // Compact on-map callout box geometry clamped cleanly inside viewBox
  const calloutSpec = displayActive
    ? (() => {
        const line1 =
          displayActive.kind === "discovery"
            ? `${displayActive.item.designation ?? "Candidate"} · ${formatRaHours(displayActive.ra)}, ${formatSignedDec(displayActive.dec, 1)}`
            : `Rejected · ${formatRaHours(displayActive.ra)}, ${formatSignedDec(displayActive.dec, 1)}`;
        const line2 = `Galactic l = ${formatGalacticLongitude(displayActive.galL, 1)}, b = ${formatGalacticLatitude(displayActive.galB, 1)}`;
        const boxW = Math.max(168, Math.max(line1.length, line2.length) * 6.0 + 18);
        const boxH = 38;
        const placeLeft = displayActive.x > CX;
        const placeBelow = displayActive.y < CY - 34;
        const rawX = placeLeft ? displayActive.x - boxW - 14 : displayActive.x + 14;
        const rawY = placeBelow ? displayActive.y + 12 : displayActive.y - boxH - 12;
        const x = clamp(rawX, 8, VIEW_W - boxW - 8);
        const y = clamp(rawY, 8, VIEW_H - boxH - 8);
        return { x, y, boxW, boxH, line1, line2 };
      })()
    : null;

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
              onClick={() => downloadSvgElement(svgRef.current, "starbuster-skymap-mollweide.svg")}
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
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  {item.shape === "circle" ? (
                    <circle cx="5" cy="5" r="3.6" fill={item.color} />
                  ) : item.shape === "diamond" ? (
                    <path d={diamondPath(5, 5, 3.6)} fill={item.color} />
                  ) : (
                    <path d={triangleUpPath(5, 5.4, 3.5)} fill={item.color} />
                  )}
                </svg>
                {item.label} ({item.count})
              </span>
            ))}
            {showRejected ? (
              <span className="inline-flex items-center gap-1.5">
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <circle
                    cx="5"
                    cy="5"
                    r="3.1"
                    fill="none"
                    stroke={DV_COLORS.neutral}
                    strokeWidth="1.3"
                  />
                </svg>
                Rejected ({rejectedPoints.length})
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1.5 text-[var(--ink-muted,#71717a)]">
              <svg width="16" height="8" viewBox="0 0 16 8" aria-hidden="true">
                <line
                  x1="0"
                  x2="16"
                  y1="4"
                  y2="4"
                  stroke={DV_COLORS.inkMuted}
                  strokeWidth="1.4"
                  strokeDasharray="4 2.5"
                />
              </svg>
              Galactic plane (b = 0°)
            </span>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            {/* Sample filter toggle */}
            <div
              role="group"
              aria-label="Sky sample filter"
              className="inline-flex flex-wrap items-center rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] p-0.5 text-xs tnum"
            >
              {filterOptions.map((opt) => {
                const selected = skyFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleFilterChange(opt.id)}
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
                onClick={() => setColorBy("mode")}
                aria-pressed={colorBy === "mode"}
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  colorBy === "mode"
                    ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)] ring-1 ring-inset ring-[var(--border-default,#e4e4e7)]"
                    : "text-[var(--ink-muted,#71717a)] hover:text-[var(--ink-primary,#18181b)]"
                }`}
              >
                Mode
              </button>
              <button
                type="button"
                onClick={() => setColorBy("tier")}
                aria-pressed={colorBy === "tier"}
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  colorBy === "tier"
                    ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)] ring-1 ring-inset ring-[var(--border-default,#e4e4e7)]"
                    : "text-[var(--ink-muted,#71717a)] hover:text-[var(--ink-primary,#18181b)]"
                }`}
              >
                Tier
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Fixed-layout Interactive Readout Bar with Equatorial & Analytical Galactic (l, b) */}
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
                <span className="shrink-0">
                  G = {fmtNum(displayActive.item.metadata.phot_g_mean_mag, 2)} mag
                </span>
                <span className="shrink-0">
                  P = {fmtNum(displayActive.item.period, 1)} d
                </span>
                <span className="min-w-0 truncate">
                  {formatMode(displayActive.item.mode)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 sm:flex-nowrap sm:overflow-hidden">
                <span className="shrink-0">
                  RA{" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {formatRaHours(displayActive.ra)}
                  </strong>{" "}
                  ({displayActive.ra.toFixed(2)}°)
                </span>
                <span className="shrink-0">
                  Dec{" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {formatSignedDec(displayActive.dec, 2)}
                  </strong>
                </span>
                <span className="min-w-0 truncate">
                  Galactic{" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    l = {formatGalacticLongitude(displayActive.galL, 1)}, b ={" "}
                    {formatGalacticLatitude(displayActive.galB, 1)}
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
                  aria-label="Unpin selected sky source"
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
                  Rejected target
                </span>
                <code className="font-code shrink-0 text-[11px] text-[var(--ink-muted,#71717a)]">
                  {displayActive.item.source_id}
                </code>
                {typeof displayActive.item.metadata?.phot_g_mean_mag === "number" ? (
                  <span className="shrink-0">
                    G = {fmtNum(displayActive.item.metadata.phot_g_mean_mag, 2)} mag
                  </span>
                ) : null}
                <span className="min-w-0 truncate">
                  {formatNicheLabel(displayActive.item.niche)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 sm:flex-nowrap sm:overflow-hidden">
                <span className="shrink-0">
                  RA{" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {formatRaHours(displayActive.ra)}
                  </strong>{" "}
                  ({displayActive.ra.toFixed(2)}°)
                </span>
                <span className="shrink-0">
                  Dec{" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    {formatSignedDec(displayActive.dec, 2)}
                  </strong>
                </span>
                <span className="min-w-0 truncate">
                  Galactic{" "}
                  <strong className="font-medium text-[var(--ink-primary,#18181b)]">
                    l = {formatGalacticLongitude(displayActive.galL, 1)}, b ={" "}
                    {formatGalacticLatitude(displayActive.galB, 1)}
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
                  aria-label="Unpin selected sky source"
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
            Hover or tap any sky marker for ICRS equatorial and J2000 Galactic (l, b) coordinates;
            click to pin, double-click or press Enter to open dossier.
          </span>
        )}
      </div>

      {/* Mollweide SVG */}
      <div className="px-2 pt-2 pb-2 sm:px-4">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label={`${title}. Mollweide projection showing ${visibleDiscoveries.length} passed candidates${showRejected ? ` and ${rejectedPoints.length} rejected sources` : ""} with the J2000 Galactic plane.`}
          onMouseLeave={() => setHovered(null)}
          className="block h-auto w-full select-none tnum"
        >
          {/* Sky sphere fill (click clears pin) */}
          <path
            d={graticule.outline}
            fill={DV_COLORS.bgSubtle}
            stroke="none"
            onClick={() => {
              setPinned(null);
              setHovered(null);
            }}
          />

          {/* Graticule parallels (30 deg intervals) */}
          {graticule.parallels.map((p) => (
            <g key={`dec-${p.dec}`} pointerEvents="none">
              <path
                d={p.d}
                fill="none"
                stroke={DV_COLORS.grid}
                strokeWidth={p.dec === 0 ? "1.1" : "0.8"}
              />
              <text
                x={p.labelLeft.x - 8}
                y={p.labelLeft.y + 4}
                textAnchor="end"
                fontSize="11.5"
                fill={DV_COLORS.inkSecondary}
              >
                {p.label}
              </text>
            </g>
          ))}

          {/* Graticule meridians (60 deg = 4h intervals) */}
          {graticule.meridians.map((m) => (
            <g key={`ra-${m.ra}`} pointerEvents="none">
              <path
                d={m.d}
                fill="none"
                stroke={DV_COLORS.grid}
                strokeWidth={m.ra === 180 ? "1.0" : "0.8"}
              />
              <text
                x={m.labelEq.x}
                y={m.labelEq.y - 6}
                textAnchor="middle"
                fontSize="11.5"
                fill={DV_COLORS.inkSecondary}
                stroke="#ffffff"
                strokeWidth="3"
                paintOrder="stroke"
              >
                {m.label}
              </text>
            </g>
          ))}

          {/* Boundary RA endpoints & pole labels */}
          <text
            x={CX - RX + 15}
            y={CY - 6}
            textAnchor="start"
            fontSize="11"
            fill={DV_COLORS.inkSecondary}
            stroke="#ffffff"
            strokeWidth="3"
            paintOrder="stroke"
            pointerEvents="none"
          >
            24h
          </text>
          <text
            x={CX + RX - 14}
            y={CY - 6}
            textAnchor="end"
            fontSize="11"
            fill={DV_COLORS.inkSecondary}
            stroke="#ffffff"
            strokeWidth="3"
            paintOrder="stroke"
            pointerEvents="none"
          >
            0h
          </text>
          <text
            x={CX}
            y={CY - RY - 11}
            textAnchor="middle"
            fontSize="11.5"
            fill={DV_COLORS.inkSecondary}
            pointerEvents="none"
          >
            +90° (North)
          </text>
          <text
            x={CX}
            y={CY + RY + 20}
            textAnchor="middle"
            fontSize="11.5"
            fill={DV_COLORS.inkSecondary}
            pointerEvents="none"
          >
            −90° (South) · ICRS equatorial RA (East left)
          </text>

          {/* Analytical J2000 Galactic plane (b = 0 deg) */}
          {galacticCurves.map((seg, idx) => (
            <path
              key={`gal-${idx}`}
              d={seg.d}
              fill="none"
              stroke={DV_COLORS.inkMuted}
              strokeWidth="1.4"
              strokeDasharray="4 3"
              opacity="0.82"
              pointerEvents="none"
            />
          ))}

          {/* Galactic Center marker */}
          <g aria-hidden="true" pointerEvents="none">
            <line
              x1={galacticCenter.x - 4.5}
              x2={galacticCenter.x + 4.5}
              y1={galacticCenter.y}
              y2={galacticCenter.y}
              stroke={DV_COLORS.inkSecondary}
              strokeWidth="1.25"
            />
            <line
              x1={galacticCenter.x}
              x2={galacticCenter.x}
              y1={galacticCenter.y - 4.5}
              y2={galacticCenter.y + 4.5}
              stroke={DV_COLORS.inkSecondary}
              strokeWidth="1.25"
            />
            <text
              x={galacticCenter.x + 6}
              y={galacticCenter.y - 5}
              fontSize="10.5"
              fontWeight="600"
              fill={DV_COLORS.inkSecondary}
              stroke="#ffffff"
              strokeWidth="2.8"
              paintOrder="stroke"
            >
              GC
            </text>
          </g>

          {/* Outer Mollweide ellipse frame */}
          <path
            d={graticule.outline}
            fill="none"
            stroke={DV_COLORS.axis}
            strokeWidth="1.1"
            pointerEvents="none"
          />

          {/* Rejected targets */}
          {showRejected
            ? rejectedPoints.map((pt) => {
                const isActive =
                  displayActive?.kind === "rejected" &&
                  displayActive.item.source_id === pt.item.source_id;
                const isThisPinned =
                  pinned?.kind === "rejected" && pinned.item.source_id === pt.item.source_id;
                const isFocused = focusedKey === `sky-rej-${pt.item.source_id}`;
                return (
                  <g
                    key={`sky-rej-${pt.item.source_id}`}
                    tabIndex={0}
                    role="button"
                    aria-label={`Rejected source ${pt.item.source_id} at RA ${pt.ra.toFixed(1)} degrees, Dec ${pt.dec.toFixed(1)} degrees, Galactic l ${pt.galL.toFixed(1)} degrees, b ${pt.galB.toFixed(1)} degrees. Press Space to pin.`}
                    onMouseEnter={() => setHovered(pt)}
                    onFocus={() => {
                      setFocusedKey(`sky-rej-${pt.item.source_id}`);
                      setHovered(pt);
                    }}
                    onBlur={() => {
                      setFocusedKey(null);
                      setHovered(null);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePinToggle(pt);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === " " || e.key === "Enter") {
                        e.preventDefault();
                        handlePinToggle(pt);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                  >
                    <circle cx={pt.x} cy={pt.y} r={8.5} fill="transparent" />
                    {isActive || isFocused ? (
                      <circle
                        data-export-ignore="true"
                        pointerEvents="none"
                        cx={pt.x}
                        cy={pt.y}
                        r={isFocused ? 9 : 7.5}
                        fill={isFocused || isThisPinned ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                        fillOpacity="0.12"
                        stroke={isFocused || isThisPinned ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                        strokeWidth={isFocused ? "2.1" : isThisPinned ? "1.6" : "1.35"}
                      />
                    ) : null}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? 3.8 : 2.8}
                      fill={isActive ? DV_COLORS.neutral : "none"}
                      stroke={DV_COLORS.neutral}
                      strokeWidth="1.15"
                      opacity={isActive ? 0.95 : 0.55}
                    />
                  </g>
                );
              })
            : null}

          {/* Passed discoveries */}
          {visibleDiscoveries.map((pt) => {
            const style = skyStyle(pt.item, colorBy);
            const isActive =
              displayActive?.kind === "discovery" &&
              displayActive.item.source_id === pt.item.source_id;
            const isThisPinned =
              pinned?.kind === "discovery" && pinned.item.source_id === pt.item.source_id;
            const isFocused = focusedKey === `sky-disc-${pt.item.source_id}`;
            const radius = isActive ? 5.4 : 4.3;
            const label = pt.item.designation ?? `Gaia DR4 ${pt.item.source_id}`;

            return (
              <g
                key={`sky-disc-${pt.item.source_id}`}
                tabIndex={0}
                role="button"
                aria-label={`${label}, ${style.label}, RA ${formatRaHours(pt.ra)}, Dec ${formatSignedDec(pt.dec, 1)}, Galactic l ${pt.galL.toFixed(1)} degrees, b ${pt.galB.toFixed(1)} degrees. Press Space to pin or Enter to open dossier.`}
                onMouseEnter={() => setHovered(pt)}
                onFocus={() => {
                  setFocusedKey(`sky-disc-${pt.item.source_id}`);
                  setHovered(pt);
                }}
                onBlur={() => {
                  setFocusedKey(null);
                  setHovered(null);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePinToggle(pt);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  navigateToSource(pt.item.source_id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    navigateToSource(pt.item.source_id);
                  } else if (e.key === " ") {
                    e.preventDefault();
                    handlePinToggle(pt);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                <circle cx={pt.x} cy={pt.y} r={10.5} fill="transparent" />
                {isActive || isFocused ? (
                  <circle
                    data-export-ignore="true"
                    pointerEvents="none"
                    cx={pt.x}
                    cy={pt.y}
                    r={isFocused ? 10 : 8.8}
                    fill={isFocused || isThisPinned ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                    fillOpacity="0.12"
                    stroke={isFocused || isThisPinned ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                    strokeWidth={isFocused ? "2.2" : isThisPinned ? "1.75" : "1.45"}
                  />
                ) : null}
                {style.shape === "circle" ? (
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={radius}
                    fill={style.color}
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                ) : style.shape === "diamond" ? (
                  <path
                    d={diamondPath(pt.x, pt.y, radius)}
                    fill={style.color}
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                ) : (
                  <path
                    d={triangleUpPath(pt.x, pt.y, radius)}
                    fill={style.color}
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                )}
              </g>
            );
          })}

          {/* Highlighted on-map coordinate callout & top focus ring (non-exported) */}
          {displayActive && calloutSpec ? (
            <g data-export-ignore="true" pointerEvents="none">
              <circle
                cx={displayActive.x}
                cy={displayActive.y}
                r={isActiveFocused ? 10 : 8.8}
                fill="none"
                stroke={isActiveFocused || isPinnedActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                strokeWidth={isActiveFocused ? "2.2" : isPinnedActive ? "1.8" : "1.5"}
              />
              <line
                x1={displayActive.x}
                y1={displayActive.y}
                x2={calloutSpec.x + (displayActive.x > CX ? calloutSpec.boxW : 0)}
                y2={calloutSpec.y + calloutSpec.boxH / 2}
                stroke={isPinnedActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                strokeWidth="1"
                strokeDasharray="2.5 2.5"
                opacity="0.7"
              />
              <rect
                x={calloutSpec.x}
                y={calloutSpec.y}
                width={calloutSpec.boxW}
                height={calloutSpec.boxH}
                rx={4}
                fill="#ffffff"
                stroke={isPinnedActive ? DV_COLORS.accent : DV_COLORS.inkPrimary}
                strokeWidth="1.2"
              />
              <text
                x={calloutSpec.x + 8}
                y={calloutSpec.y + 15}
                fontSize="10.5"
                fontWeight="600"
                fill={DV_COLORS.inkPrimary}
              >
                {calloutSpec.line1}
              </text>
              <text
                x={calloutSpec.x + 8}
                y={calloutSpec.y + 30}
                fontSize="10"
                fill={DV_COLORS.inkSecondary}
              >
                {calloutSpec.line2}
              </text>
            </g>
          ) : null}
        </svg>
      </div>

      {/* Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
        Mollweide equal-area all-sky projection (ICRS J2000 equatorial coordinates, centered at RA
        12h, East left) of{" "}
        {skyFilter === "joint"
          ? `N = ${visibleDiscoveries.length} joint astrometry + RV passed candidates`
          : `N = ${visibleDiscoveries.length} passed candidates`}
        {showRejected ? ` and ${rejectedPoints.length} rejected targets` : ""}. Graticule intervals
        are 30° in declination and 60° (4h) in right ascension. The dashed curve traces the J2000
        Galactic plane (b = 0°, pole α = 192.8595°, δ = +27.1284°); GC marks the Galactic Center.
      </figcaption>
    </figure>
  );
}
