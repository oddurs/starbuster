"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import type { Discovery, RejectedCandidate } from "@/lib/types";
import { fmtNum, formatMode } from "@/lib/format";
import {
  DV_COLORS,
  buildGalacticPlaneCurves,
  buildMollweideGraticule,
  diamondPath,
  downloadSvgElement,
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
  x: number;
  y: number;
}

interface SkyRejectedPoint {
  kind: "rejected";
  item: RejectedWithMeta;
  ra: number;
  dec: number;
  x: number;
  y: number;
}

type SkyPoint = SkyDiscoveryPoint | SkyRejectedPoint;

const VIEW_W = 680;
const VIEW_H = 370;
const CX = 340;
const CY = 186;
const RX = 284;
const RY = 142;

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
  const [showRejected, setShowRejected] = useState(defaultShowRejected);
  const [colorBy, setColorBy] = useState<"mode" | "tier">(initialColorBy);
  const [active, setActive] = useState<SkyPoint | null>(null);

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
      out.push({ kind: "discovery", item: d, ra, dec, x: pt.x, y: pt.y });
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
      out.push({ kind: "rejected", item: r, ra, dec, x: pt.x, y: pt.y });
    }
    return out;
  }, [rejected]);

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
    for (const pt of discoveryPoints) {
      const style = skyStyle(pt.item, colorBy);
      const existing = map.get(style.key);
      if (existing) existing.count += 1;
      else map.set(style.key, { ...style, count: 1 });
    }
    return Array.from(map.values());
  }, [discoveryPoints, colorBy]);

  const navigateToSource = (sourceId: string) => {
    if (onSelectSource) {
      onSelectSource(sourceId);
      return;
    }
    router.push(`/star/${sourceId}`);
  };

  if (discoveryPoints.length === 0 && rejectedPoints.length === 0) {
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
          No equatorial sky coordinates are available to project.
        </p>
        <figcaption className="mt-3 text-xs text-[var(--ink-muted,#71717a)] tnum">
          N = 0 sources. Mollweide equal-area projection, ICRS J2000 equatorial frame.
        </figcaption>
      </figure>
    );
  }

  return (
    <figure
      className={`rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] ${className}`}
    >
      {/* Header & Controls */}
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
            {showRejected && rejectedPoints.length > 0 ? (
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
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
                  ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)]"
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
                  ? "bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-primary,#18181b)]"
                  : "text-[var(--ink-muted,#71717a)] hover:text-[var(--ink-primary,#18181b)]"
              }`}
            >
              Tier
            </button>
          </div>

          {rejectedPoints.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowRejected((v) => !v)}
              aria-pressed={showRejected}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors tnum ${
                showRejected
                  ? "border-[var(--accent,#1d4ed8)] bg-[var(--accent-subtle,#eff6ff)] text-[var(--accent,#1d4ed8)]"
                  : "border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)]"
              }`}
            >
              {showRejected ? "Hide" : "Show"} rejected ({rejectedPoints.length})
            </button>
          ) : null}

          {showDownload ? (
            <button
              type="button"
              onClick={() => downloadSvgElement(svgRef.current, "stjarna-skymap-mollweide.svg")}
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
        {active?.kind === "discovery" ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--ink-secondary,#52525b)]">
              <span className="font-semibold text-[var(--ink-primary,#18181b)]">
                {active.item.designation ?? "Candidate"}
              </span>
              <code className="font-code text-[11px] text-[var(--ink-muted,#71717a)]">
                {active.item.source_id}
              </code>
              <span>
                RA <strong className="font-medium text-[var(--ink-primary,#18181b)]">{formatRaHours(active.ra)}</strong> ({active.ra.toFixed(2)}°)
              </span>
              <span>
                Dec <strong className="font-medium text-[var(--ink-primary,#18181b)]">{formatSignedDec(active.dec, 2)}</strong>
              </span>
              <span>G = {fmtNum(active.item.metadata.phot_g_mean_mag, 2)} mag</span>
              <span>P = {fmtNum(active.item.period, 1)} d</span>
              <span>{formatMode(active.item.mode)}</span>
            </div>
            <Link
              href={`/star/${active.item.source_id}`}
              className="font-medium text-[var(--accent,#1d4ed8)] hover:underline"
            >
              Open dossier →
            </Link>
          </div>
        ) : active?.kind === "rejected" ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--ink-secondary,#52525b)]">
            <span className="font-semibold text-[var(--ink-primary,#18181b)]">
              Rejected target
            </span>
            <code className="font-code text-[11px] text-[var(--ink-muted,#71717a)]">
              {active.item.source_id}
            </code>
            <span>
              RA <strong className="font-medium text-[var(--ink-primary,#18181b)]">{formatRaHours(active.ra)}</strong> ({active.ra.toFixed(2)}°)
            </span>
            <span>
              Dec <strong className="font-medium text-[var(--ink-primary,#18181b)]">{formatSignedDec(active.dec, 2)}</strong>
            </span>
            {typeof active.item.metadata?.phot_g_mean_mag === "number" ? (
              <span>G = {fmtNum(active.item.metadata.phot_g_mean_mag, 2)} mag</span>
            ) : null}
            <span>{formatNicheLabel(active.item.niche)}</span>
          </div>
        ) : (
          <span className="text-[var(--ink-muted,#71717a)]">
            Hover or focus any sky marker for ICRS J2000 coordinates; click a passing source to open its dossier.
          </span>
        )}
      </div>

      {/* Mollweide SVG */}
      <div className="px-2 pt-2 pb-2 sm:px-4">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label={`${title}. Mollweide projection showing ${discoveryPoints.length} passed candidates${showRejected ? ` and ${rejectedPoints.length} rejected sources` : ""} with the J2000 Galactic plane.`}
          className="block h-auto w-full tnum"
        >
          {/* Sky sphere fill */}
          <path d={graticule.outline} fill={DV_COLORS.bgSubtle} stroke="none" />

          {/* Graticule parallels (30 deg intervals) */}
          {graticule.parallels.map((p) => (
            <g key={`dec-${p.dec}`}>
              <path
                d={p.d}
                fill="none"
                stroke={DV_COLORS.grid}
                strokeWidth={p.dec === 0 ? "1.1" : "0.8"}
              />
              <text
                x={p.labelLeft.x - 8}
                y={p.labelLeft.y + 3.5}
                textAnchor="end"
                fontSize="10.5"
                fill={DV_COLORS.inkMuted}
              >
                {p.label}
              </text>
            </g>
          ))}

          {/* Graticule meridians (60 deg = 4h intervals) */}
          {graticule.meridians.map((m) => (
            <g key={`ra-${m.ra}`}>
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
                fontSize="10.5"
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
            x={CX - RX + 16}
            y={CY - 6}
            textAnchor="start"
            fontSize="10"
            fill={DV_COLORS.inkMuted}
            stroke="#ffffff"
            strokeWidth="3"
            paintOrder="stroke"
          >
            24h
          </text>
          <text
            x={CX + RX - 14}
            y={CY - 6}
            textAnchor="end"
            fontSize="10"
            fill={DV_COLORS.inkMuted}
            stroke="#ffffff"
            strokeWidth="3"
            paintOrder="stroke"
          >
            0h
          </text>
          <text
            x={CX}
            y={CY - RY - 11}
            textAnchor="middle"
            fontSize="10.5"
            fill={DV_COLORS.inkMuted}
          >
            +90° (North)
          </text>
          <text
            x={CX}
            y={CY + RY + 18}
            textAnchor="middle"
            fontSize="10.5"
            fill={DV_COLORS.inkMuted}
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
              strokeWidth="1.35"
              strokeDasharray="4 3"
              opacity="0.8"
            />
          ))}

          {/* Galactic Center marker */}
          <g aria-hidden="true">
            <line
              x1={galacticCenter.x - 4}
              x2={galacticCenter.x + 4}
              y1={galacticCenter.y}
              y2={galacticCenter.y}
              stroke={DV_COLORS.inkSecondary}
              strokeWidth="1.2"
            />
            <line
              x1={galacticCenter.x}
              x2={galacticCenter.x}
              y1={galacticCenter.y - 4}
              y2={galacticCenter.y + 4}
              stroke={DV_COLORS.inkSecondary}
              strokeWidth="1.2"
            />
            <text
              x={galacticCenter.x + 6}
              y={galacticCenter.y - 5}
              fontSize="9.5"
              fontWeight="500"
              fill={DV_COLORS.inkSecondary}
              stroke="#ffffff"
              strokeWidth="2.5"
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
          />

          {/* Rejected targets */}
          {showRejected
            ? rejectedPoints.map((pt) => {
                const isActive =
                  active?.kind === "rejected" && active.item.source_id === pt.item.source_id;
                return (
                  <g
                    key={`sky-rej-${pt.item.source_id}`}
                    tabIndex={0}
                    role="button"
                    aria-label={`Rejected source ${pt.item.source_id} at RA ${pt.ra.toFixed(1)} degrees, Dec ${pt.dec.toFixed(1)} degrees`}
                    onMouseEnter={() => setActive(pt)}
                    onFocus={() => setActive(pt)}
                    className="cursor-default outline-none"
                  >
                    <circle cx={pt.x} cy={pt.y} r={8} fill="transparent" />
                    {isActive ? (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={6.5}
                        fill="none"
                        stroke={DV_COLORS.inkPrimary}
                        strokeWidth="1.5"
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
          {discoveryPoints.map((pt) => {
            const style = skyStyle(pt.item, colorBy);
            const isActive =
              active?.kind === "discovery" && active.item.source_id === pt.item.source_id;
            const radius = isActive ? 5.2 : 4.2;
            const label = pt.item.designation ?? `Gaia DR4 ${pt.item.source_id}`;

            return (
              <g
                key={`sky-disc-${pt.item.source_id}`}
                tabIndex={0}
                role="button"
                aria-label={`${label}, ${style.label}, RA ${formatRaHours(pt.ra)}, Dec ${formatSignedDec(pt.dec, 1)}. Activate to open dossier.`}
                onMouseEnter={() => setActive(pt)}
                onFocus={() => setActive(pt)}
                onClick={() => navigateToSource(pt.item.source_id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    navigateToSource(pt.item.source_id);
                  }
                }}
                className="cursor-pointer outline-none"
              >
                <circle cx={pt.x} cy={pt.y} r={10} fill="transparent" />
                {isActive ? (
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={8}
                    fill="none"
                    stroke={DV_COLORS.inkPrimary}
                    strokeWidth="1.6"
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
        </svg>
      </div>

      {/* Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
        Mollweide equal-area all-sky projection (ICRS J2000 equatorial coordinates, centered at RA
        12h, East left) of N = {discoveryPoints.length} passed candidates
        {showRejected && rejectedPoints.length > 0
          ? ` and ${rejectedPoints.length} rejected targets`
          : ""}
        . Graticule intervals are 30° in declination and 60° (4h) in right ascension. The dashed
        curve traces the J2000 Galactic plane (b = 0°, pole α = 192.8595°, δ = +27.1284°); GC marks
        the Galactic Center.
      </figcaption>
    </figure>
  );
}
