import type { PosteriorInterval, PosteriorSummary } from "./types";

export type ScaleFn = (value: number) => number;

export interface TickItem {
  value: number;
  label: string;
  major: boolean;
}

export interface ValueInterval {
  center: number;
  low: number;
  high: number;
  plus: number;
  minus: number;
  source: "posterior" | "symmetric" | "point";
  posteriorMedian?: number | null;
  posteriorLow?: number | null;
  posteriorHigh?: number | null;
  ess?: number | null;
  lowEssFallback?: boolean;
}

export interface MollweidePoint {
  x: number;
  y: number;
  xNorm: number;
  yNorm: number;
}

export interface SkyPolyline {
  points: MollweidePoint[];
  d: string;
}

export interface MollweideGraticule {
  parallels: Array<{
    dec: number;
    label: string;
    d: string;
    labelLeft: MollweidePoint;
    labelRight: MollweidePoint;
  }>;
  meridians: Array<{
    ra: number;
    hours: number;
    label: string;
    d: string;
    labelEq: MollweidePoint;
  }>;
  outline: string;
}

export interface ColorContrastPair {
  fill: string;
  textColor: string;
}

export interface SvgExportOptions {
  backgroundColor?: string;
  fontFamily?: string;
}

/**
 * Concrete Okabe-Ito and neutral hex values for color math and standalone SVG export.
 */
export const DV_HEX = {
  blue: "#0072b2",
  vermilion: "#d55e00",
  vermilionFill: "#b84b00",
  teal: "#009e73",
  tealFill: "#007a58",
  amber: "#e69f00",
  sky: "#56b4e9",
  neutral: "#64748b",
  slateLight: "#cbd5e1",
  crimsonDark: "#991b1b",
  grid: "#e4e4e7",
  axis: "#52525b",
  inkPrimary: "#18181b",
  inkSecondary: "#52525b",
  inkMuted: "#71717a",
  bgCanvas: "#ffffff",
  bgSubtle: "#fafafa",
  border: "#e4e4e7",
  accent: "#1d4ed8",
  accentSubtle: "#eff6ff",
  accentBorder: "#bfdbfe",
} as const;

/**
 * CSS-token-backed SVG paint values with concrete Okabe-Ito hex fallbacks.
 */
export const DV_COLORS = {
  blue: "var(--dv-blue, #0072b2)",
  vermilion: "var(--dv-vermilion, #d55e00)",
  vermilionFill: "#b84b00",
  teal: "var(--dv-teal, #009e73)",
  tealFill: "#007a58",
  amber: "var(--dv-amber, #e69f00)",
  sky: "var(--dv-sky, #56b4e9)",
  neutral: "var(--dv-neutral, #64748b)",
  slateLight: "#cbd5e1",
  crimsonDark: "#991b1b",
  grid: "var(--dv-grid, #e4e4e7)",
  axis: "var(--dv-axis, #52525b)",
  inkPrimary: "var(--ink-primary, #18181b)",
  inkSecondary: "var(--ink-secondary, #52525b)",
  inkMuted: "var(--ink-muted, #71717a)",
  bgCanvas: "var(--bg-canvas, #ffffff)",
  bgSubtle: "var(--bg-subtle, #fafafa)",
  border: "var(--border-default, #e4e4e7)",
  accent: "var(--accent, #1d4ed8)",
  accentSubtle: "var(--accent-subtle, #eff6ff)",
  accentBorder: "var(--accent-border, #bfdbfe)",
} as const;

export const GAIA_REFERENCE_PERIODS = {
  precessionDays: 63.0,
  yearDays: 365.25,
  dr4BaselineDays: 2008.0,
} as const;

export const MASS_REGIME_BOUNDARIES = {
  planetBrownDwarfMsun: 0.013,
  hydrogenBurningMsun: 0.08,
  chandrasekharMsun: 1.4,
} as const;

/**
 * J2000 ICRS Galactic North Pole and ascending node constants (IAU / Hipparcos).
 */
export const GALACTIC_J2000 = {
  poleRaDeg: 192.8595,
  poleDecDeg: 27.1284,
  lNcpDeg: 122.932,
} as const;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function createLinearScale(
  domain: readonly [number, number],
  range: readonly [number, number]
): ScaleFn {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  if (!Number.isFinite(span) || Math.abs(span) < 1e-15) {
    const mid = 0.5 * (r0 + r1);
    return () => mid;
  }
  const factor = (r1 - r0) / span;
  return (value: number) => r0 + (value - d0) * factor;
}

export function createLogScale(
  domain: readonly [number, number],
  range: readonly [number, number]
): ScaleFn {
  const safeD0 = Math.max(domain[0], 1e-12);
  const safeD1 = Math.max(domain[1], safeD0 * 1.0001);
  const log0 = Math.log10(safeD0);
  const log1 = Math.log10(safeD1);
  const linear = createLinearScale([log0, log1], range);
  return (value: number) => linear(Math.log10(Math.max(value, safeD0 * 0.1)));
}

export function formatScientificTick(value: number): string {
  if (!Number.isFinite(value)) return "";
  if (value === 0) return "0";
  const abs = Math.abs(value);
  if (abs >= 10000) {
    const k = value / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  if (abs >= 1) {
    return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(3)));
  }
  if (abs >= 0.001) {
    return String(Number(value.toPrecision(2)));
  }
  return value.toExponential(0);
}

/**
 * Generates clean publication logarithmic ticks such as 10, 30, 100, 300, 1000, 3000.
 */
export function generateLogTicks(
  min: number,
  max: number,
  multipliers: readonly number[] = [1, 3]
): TickItem[] {
  const safeMin = Math.max(min, 1e-12);
  const safeMax = Math.max(max, safeMin * 1.01);
  const expMin = Math.floor(Math.log10(safeMin)) - 1;
  const expMax = Math.ceil(Math.log10(safeMax)) + 1;
  const ticks: TickItem[] = [];

  for (let exp = expMin; exp <= expMax; exp += 1) {
    const base = Math.pow(10, exp);
    for (const mult of multipliers) {
      const val = Number((mult * base).toPrecision(6));
      if (val >= safeMin * (1 - 1e-9) && val <= safeMax * (1 + 1e-9)) {
        ticks.push({
          value: val,
          label: formatScientificTick(val),
          major: mult === 1,
        });
      }
    }
  }
  return ticks;
}

export function generateLogMinorTicks(min: number, max: number): number[] {
  const safeMin = Math.max(min, 1e-12);
  const safeMax = Math.max(max, safeMin * 1.01);
  const expMin = Math.floor(Math.log10(safeMin)) - 1;
  const expMax = Math.ceil(Math.log10(safeMax)) + 1;
  const minorMultipliers = [2, 4, 5, 6, 7, 8, 9];
  const out: number[] = [];

  for (let exp = expMin; exp <= expMax; exp += 1) {
    const base = Math.pow(10, exp);
    for (const mult of minorMultipliers) {
      const val = Number((mult * base).toPrecision(6));
      if (val > safeMin && val < safeMax) {
        out.push(val);
      }
    }
  }
  return out;
}

/**
 * Generates publication-clean logarithmic ticks adapted to narrow zoomed domains
 * while enforcing a minimum pixel spacing so adjacent tick labels never collide.
 */
export function generateAdaptiveLogTicks(
  min: number,
  max: number,
  scale: ScaleFn,
  minGapPx = 48
): TickItem[] {
  const safeMin = Math.max(min, 1e-12);
  const safeMax = Math.max(max, safeMin * 1.01);
  const decades = Math.log10(safeMax / safeMin);

  const multipliers =
    decades <= 0.65
      ? [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8]
      : decades <= 1.2
        ? [1, 1.5, 2, 3, 4, 5, 6, 8]
        : decades <= 1.85
          ? [1, 2, 3, 5]
          : [1, 3];

  const candidates = generateLogTicks(safeMin, safeMax, multipliers);
  if (candidates.length <= 2) return candidates;

  const priorityOf = (value: number): number => {
    const exp = Math.floor(Math.log10(value) + 1e-9);
    const mantissa = Number((value / Math.pow(10, exp)).toPrecision(3));
    if (Math.abs(mantissa - 1) < 1e-3) return 0;
    if (Math.abs(mantissa - 2) < 1e-3 || Math.abs(mantissa - 5) < 1e-3) return 1;
    if (Math.abs(mantissa - 3) < 1e-3) return 2;
    return 3;
  };

  const ordered = [...candidates].sort((a, b) => {
    const pa = priorityOf(a.value);
    const pb = priorityOf(b.value);
    if (pa !== pb) return pa - pb;
    return a.value - b.value;
  });

  const kept: TickItem[] = [];
  for (const tick of ordered) {
    const pos = scale(tick.value);
    const collides = kept.some((other) => Math.abs(scale(other.value) - pos) < minGapPx);
    if (!collides) {
      kept.push(tick);
    }
  }

  return kept.sort((a, b) => a.value - b.value);
}

export function generateLinearTicks(
  min: number,
  max: number,
  step: number,
  digits = 1
): TickItem[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step) || step <= 0) {
    return [];
  }
  const ticks: TickItem[] = [];
  const start = Math.ceil((min - 1e-9) / step) * step;
  const maxCount = 200;
  for (let i = 0; i < maxCount; i += 1) {
    const raw = start + i * step;
    if (raw > max + 1e-9) break;
    const val = Math.abs(raw) < 1e-12 ? 0 : Number(raw.toFixed(Math.max(digits + 2, 6)));
    ticks.push({
      value: val,
      label: digits === 0 ? String(Math.round(val)) : val.toFixed(digits),
      major: true,
    });
  }
  return ticks;
}

function readPosteriorEss(posterior: PosteriorSummary | null | undefined): number | null {
  if (!posterior || typeof posterior !== "object") return null;
  const raw = typeof posterior.ess === "number" ? posterior.ess : posterior.ess_min;
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
}

function extractPosteriorEntry(
  posterior: PosteriorSummary | null | undefined,
  keys: readonly string[]
): { median: number; low: number; high: number } | null {
  if (!posterior || typeof posterior !== "object") return null;
  const map = (posterior.quantiles ??
    posterior.intervals ??
    posterior.percentiles ??
    null) as Record<string, PosteriorInterval> | null;
  if (!map || typeof map !== "object") return null;

  for (const key of keys) {
    const entry = map[key];
    if (!entry || typeof entry !== "object") continue;

    const median =
      typeof entry.p50 === "number"
        ? entry.p50
        : typeof entry.median === "number"
          ? entry.median
          : typeof entry.q50 === "number"
            ? entry.q50
            : null;
    if (median === null || !Number.isFinite(median)) continue;

    const high =
      typeof entry.p84 === "number"
        ? entry.p84
        : typeof entry.q84 === "number"
          ? entry.q84
          : typeof entry.plus === "number"
            ? median + Math.abs(entry.plus)
            : typeof entry.hi === "number"
              ? median + Math.abs(entry.hi)
              : null;

    const low =
      typeof entry.p16 === "number"
        ? entry.p16
        : typeof entry.q16 === "number"
          ? entry.q16
          : typeof entry.minus === "number"
            ? median - Math.abs(entry.minus)
            : typeof entry.lo === "number"
              ? median - Math.abs(entry.lo)
              : null;

    if (
      low !== null &&
      high !== null &&
      Number.isFinite(low) &&
      Number.isFinite(high) &&
      high >= low
    ) {
      return { median, low, high };
    }
  }
  return null;
}

/**
 * Resolves asymmetric posterior 16th-84th intervals or symmetric formal error bars.
 * When `requireConsistentPosterior` is true, poorly mixed low-ESS chains whose 16-84% interval
 * excludes the primary point estimate fall back to the formal symmetric error while preserving
 * the posterior numbers for transparent readout disclosure.
 */
export function resolveValueInterval(
  point: number | null | undefined,
  symmetricError: number | null | undefined,
  posterior: PosteriorSummary | null | undefined,
  keys: readonly string[],
  options?: {
    minBound?: number;
    requireConsistentPosterior?: boolean;
    minEss?: number;
  }
): ValueInterval | null {
  const hasPoint = typeof point === "number" && Number.isFinite(point);
  const postEntry = extractPosteriorEntry(posterior, keys);
  const ess = readPosteriorEss(posterior);
  const minBound = options?.minBound ?? -Infinity;
  const minEss = options?.minEss ?? 100;
  const requireConsistent = options?.requireConsistentPosterior ?? false;

  if (postEntry) {
    const lowEss = ess !== null && ess < minEss;
    const excludesPoint = hasPoint && (point < postEntry.low || point > postEntry.high);
    const shouldFallback = requireConsistent && hasPoint && lowEss && excludesPoint;

    if (!shouldFallback) {
      const low = Math.max(minBound, postEntry.low);
      const high = Math.max(low, postEntry.high);
      const center = clamp(postEntry.median, low, high);
      return {
        center,
        low,
        high,
        plus: Math.max(0, high - center),
        minus: Math.max(0, center - low),
        source: "posterior",
        posteriorMedian: postEntry.median,
        posteriorLow: postEntry.low,
        posteriorHigh: postEntry.high,
        ess,
        lowEssFallback: false,
      };
    }

    if (typeof symmetricError === "number" && Number.isFinite(symmetricError) && symmetricError > 0) {
      const low = Math.max(minBound, point - symmetricError);
      const high = point + symmetricError;
      return {
        center: point,
        low,
        high,
        plus: high - point,
        minus: point - low,
        source: "symmetric",
        posteriorMedian: postEntry.median,
        posteriorLow: postEntry.low,
        posteriorHigh: postEntry.high,
        ess,
        lowEssFallback: true,
      };
    }
  }

  if (!hasPoint) return null;

  if (typeof symmetricError === "number" && Number.isFinite(symmetricError) && symmetricError > 0) {
    const low = Math.max(minBound, point - symmetricError);
    const high = point + symmetricError;
    return {
      center: point,
      low,
      high,
      plus: high - point,
      minus: point - low,
      source: "symmetric",
      ess,
    };
  }

  return {
    center: point,
    low: point,
    high: point,
    plus: 0,
    minus: 0,
    source: "point",
    ess,
  };
}

/**
 * Exact Mollweide projection for equatorial sky coordinates (RA in degrees [0, 360), Dec in [-90, 90]).
 * Defaults to standard astronomical convention: RA increases to the left (East left), centered at 12h (180 deg).
 */
export function projectMollweide(
  raDeg: number,
  decDeg: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  options?: { raCenterDeg?: number; eastLeft?: boolean }
): MollweidePoint {
  const raCenter = options?.raCenterDeg ?? 180;
  const eastLeft = options?.eastLeft ?? true;

  const wrappedDelta = ((((raDeg - raCenter) % 360) + 540) % 360) - 180;
  const lambda = (eastLeft ? -wrappedDelta : wrappedDelta) * DEG_TO_RAD;
  const phi = clamp(decDeg, -90, 90) * DEG_TO_RAD;

  let theta: number;
  if (Math.abs(phi) >= Math.PI / 2 - 1e-12) {
    theta = Math.sign(phi) * (Math.PI / 2);
  } else {
    const target = Math.PI * Math.sin(phi);
    theta = phi;
    for (let iter = 0; iter < 15; iter += 1) {
      const f = 2 * theta + Math.sin(2 * theta) - target;
      const fp = 2 + 2 * Math.cos(2 * theta);
      if (Math.abs(fp) < 1e-12) break;
      const dt = f / fp;
      theta -= dt;
      if (Math.abs(dt) < 1e-10) break;
    }
  }

  const xNorm = (lambda / Math.PI) * Math.cos(theta);
  const yNorm = Math.sin(theta);

  return {
    x: cx + xNorm * rx,
    y: cy - yNorm * ry,
    xNorm,
    yNorm,
  };
}

/**
 * Converts Galactic longitude l and latitude b (degrees) to J2000 ICRS equatorial (ra, dec) degrees.
 */
export function galacticToEquatorial(
  lDeg: number,
  bDeg: number
): { ra: number; dec: number } {
  const l = lDeg * DEG_TO_RAD;
  const b = bDeg * DEG_TO_RAD;
  const deltaG = GALACTIC_J2000.poleDecDeg * DEG_TO_RAD;
  const lNcp = GALACTIC_J2000.lNcpDeg * DEG_TO_RAD;

  const sinDec =
    Math.sin(b) * Math.sin(deltaG) +
    Math.cos(b) * Math.cos(deltaG) * Math.cos(lNcp - l);
  const decRad = Math.asin(clamp(sinDec, -1, 1));

  const y = Math.cos(b) * Math.sin(lNcp - l);
  const x =
    Math.sin(b) * Math.cos(deltaG) -
    Math.cos(b) * Math.sin(deltaG) * Math.cos(lNcp - l);

  const raDeg = ((GALACTIC_J2000.poleRaDeg + Math.atan2(y, x) * RAD_TO_DEG) % 360 + 360) % 360;
  return { ra: raDeg, dec: decRad * RAD_TO_DEG };
}

/**
 * Converts J2000 ICRS equatorial (ra, dec) degrees to Galactic longitude l in [0, 360)
 * and latitude b in [-90, 90] degrees using exact IAU / Hipparcos J2000 pole constants.
 */
export function equatorialToGalactic(
  raDeg: number,
  decDeg: number
): { l: number; b: number } {
  const ra = raDeg * DEG_TO_RAD;
  const dec = clamp(decDeg, -90, 90) * DEG_TO_RAD;
  const alphaG = GALACTIC_J2000.poleRaDeg * DEG_TO_RAD;
  const deltaG = GALACTIC_J2000.poleDecDeg * DEG_TO_RAD;
  const dAlpha = ra - alphaG;

  const sinB =
    Math.sin(dec) * Math.sin(deltaG) +
    Math.cos(dec) * Math.cos(deltaG) * Math.cos(dAlpha);
  const bRad = Math.asin(clamp(sinB, -1, 1));

  const y = Math.cos(dec) * Math.sin(dAlpha);
  const x =
    Math.sin(dec) * Math.cos(deltaG) -
    Math.cos(dec) * Math.sin(deltaG) * Math.cos(dAlpha);

  const rawL = GALACTIC_J2000.lNcpDeg - Math.atan2(y, x) * RAD_TO_DEG;
  const lDeg = ((rawL % 360) + 360) % 360;
  return { l: lDeg >= 359.99995 ? 0 : lDeg, b: bRad * RAD_TO_DEG };
}

function pointsToPath(points: readonly MollweidePoint[]): string {
  if (points.length === 0) return "";
  return points
    .map((pt, idx) => `${idx === 0 ? "M" : "L"}${pt.x.toFixed(2)},${pt.y.toFixed(2)}`)
    .join(" ");
}

/**
 * Computes analytical J2000 Galactic plane (b = 0 deg) polylines in Mollweide equatorial projection,
 * split cleanly whenever the curve wraps across the 0h/24h outer boundary.
 */
export function buildGalacticPlaneCurves(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  stepDeg = 1.5
): SkyPolyline[] {
  const segments: MollweidePoint[][] = [];
  let current: MollweidePoint[] = [];

  for (let l = 0; l <= 360 + 1e-6; l += stepDeg) {
    const eq = galacticToEquatorial(l, 0);
    const pt = projectMollweide(eq.ra, eq.dec, cx, cy, rx, ry);

    if (current.length > 0) {
      const prev = current[current.length - 1];
      if (Math.abs(pt.x - prev.x) > rx * 0.65) {
        if (current.length >= 2) segments.push(current);
        current = [pt];
        continue;
      }
    }
    current.push(pt);
  }
  if (current.length >= 2) {
    segments.push(current);
  }

  return segments.map((pts) => ({
    points: pts,
    d: pointsToPath(pts),
  }));
}

/**
 * Generates Mollweide outer boundary and 30 deg Dec / 60 deg (4h) RA graticule paths.
 */
export function buildMollweideGraticule(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  raStepDeg = 60,
  decStepDeg = 30
): MollweideGraticule {
  const parallels: MollweideGraticule["parallels"] = [];
  for (let dec = -90 + decStepDeg; dec <= 90 - decStepDeg; dec += decStepDeg) {
    const pts: MollweidePoint[] = [];
    // Traverse across full projected width from RA 359.99 (left) to 0.01 (right)
    const steps = 96;
    for (let i = 0; i <= steps; i += 1) {
      const ra = 359.999 - (i / steps) * 359.998;
      pts.push(projectMollweide(ra, dec, cx, cy, rx, ry));
    }
    parallels.push({
      dec,
      label: dec > 0 ? `+${dec}°` : dec < 0 ? `−${Math.abs(dec)}°` : "0°",
      d: pointsToPath(pts),
      labelLeft: pts[0],
      labelRight: pts[pts.length - 1],
    });
  }

  const meridians: MollweideGraticule["meridians"] = [];
  for (let ra = raStepDeg; ra < 360; ra += raStepDeg) {
    const pts: MollweidePoint[] = [];
    for (let dec = -89.5; dec <= 89.5; dec += 2.5) {
      pts.push(projectMollweide(ra, dec, cx, cy, rx, ry));
    }
    pts.push(projectMollweide(ra, 90, cx, cy, rx, ry));
    const hours = Math.round(ra / 15);
    meridians.push({
      ra,
      hours,
      label: `${hours}h`,
      d: pointsToPath(pts),
      labelEq: projectMollweide(ra, 0, cx, cy, rx, ry),
    });
  }

  // Exact Mollweide boundary is an ellipse with semi-axes rx and ry
  const outlinePts: MollweidePoint[] = [];
  const outlineSteps = 180;
  for (let i = 0; i <= outlineSteps; i += 1) {
    const a = (i / outlineSteps) * Math.PI * 2;
    const xNorm = Math.cos(a);
    const yNorm = Math.sin(a);
    outlinePts.push({
      x: cx + xNorm * rx,
      y: cy - yNorm * ry,
      xNorm,
      yNorm,
    });
  }

  return {
    parallels,
    meridians,
    outline: `${pointsToPath(outlinePts)} Z`,
  };
}

export function formatRaHours(raDeg: number): string {
  const norm = ((raDeg % 360) + 360) % 360;
  const totalMinutes = (norm / 15) * 60;
  const h = Math.floor(totalMinutes / 60);
  const m = Math.floor(totalMinutes % 60);
  return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
}

export function formatSignedDec(decDeg: number, digits = 2): string {
  const sign = decDeg >= 0 ? "+" : "−";
  return `${sign}${Math.abs(decDeg).toFixed(digits)}°`;
}

export function formatGalacticLongitude(lDeg: number, digits = 1): string {
  const norm = ((lDeg % 360) + 360) % 360;
  return `${norm.toFixed(digits)}°`;
}

export function formatGalacticLatitude(bDeg: number, digits = 1): string {
  const sign = bDeg >= 0 ? "+" : "−";
  return `${sign}${Math.abs(bDeg).toFixed(digits)}°`;
}

export function formatAxisPeriod(days: number): string {
  if (!Number.isFinite(days)) return "—";
  if (days >= 1000) return `${days.toFixed(0)} d`;
  return `${days.toFixed(1)} d`;
}

export function formatAxisMass(msun: number): string {
  if (!Number.isFinite(msun)) return "—";
  if (msun < 0.01) return msun.toFixed(4);
  if (msun < 0.1) return msun.toFixed(3);
  return msun.toFixed(2);
}

export function diamondPath(cx: number, cy: number, r: number): string {
  const d = r * 1.18;
  return `M${cx.toFixed(2)},${(cy - d).toFixed(2)} L${(cx + d).toFixed(2)},${cy.toFixed(2)} L${cx.toFixed(2)},${(cy + d).toFixed(2)} L${(cx - d).toFixed(2)},${cy.toFixed(2)} Z`;
}

export function triangleUpPath(cx: number, cy: number, r: number): string {
  const h = r * 1.25;
  const w = r * 1.18;
  return `M${cx.toFixed(2)},${(cy - h).toFixed(2)} L${(cx + w).toFixed(2)},${(cy + h * 0.78).toFixed(2)} L${(cx - w).toFixed(2)},${(cy + h * 0.78).toFixed(2)} Z`;
}

export function squarePath(cx: number, cy: number, r: number): string {
  const s = r * 0.95;
  return `M${(cx - s).toFixed(2)},${(cy - s).toFixed(2)} L${(cx + s).toFixed(2)},${(cy - s).toFixed(2)} L${(cx + s).toFixed(2)},${(cy + s).toFixed(2)} L${(cx - s).toFixed(2)},${(cy + s).toFixed(2)} Z`;
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * clamp(t, 0, 1));
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function relativeLuminance(r: number, g: number, b: number): number {
  const chan = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
}

function bestTextColor(r: number, g: number, b: number): string {
  const lum = relativeLuminance(r, g, b);
  const contrastWhite = 1.05 / (lum + 0.05);
  const contrastBlack = (lum + 0.05) / 0.05;
  return contrastWhite >= contrastBlack ? "#ffffff" : "#000000";
}

/**
 * Colorblind-safe Okabe-Ito diverging ramp:
 *   r = -1 -> #0072b2 (blue)
 *   r =  0 -> #ffffff (white)
 *   r = +1 -> #d55e00 (vermilion)
 */
export function divergingCorrelationColor(r: number): ColorContrastPair {
  const val = clamp(r, -1, 1);
  const t = Math.abs(val);
  // Ease slightly near zero so subtle correlations remain distinguishable from empty canvas
  const eased = Math.pow(t, 0.88);
  const target: readonly [number, number, number] =
    val >= 0 ? [184, 75, 0] : [0, 114, 178];

  const red = lerpChannel(255, target[0], eased);
  const green = lerpChannel(255, target[1], eased);
  const blue = lerpChannel(255, target[2], eased);

  return {
    fill: rgbToHex(red, green, blue),
    textColor: bestTextColor(red, green, blue),
  };
}

const SEQUENTIAL_STOPS: ReadonlyArray<{ t: number; rgb: readonly [number, number, number] }> = [
  { t: 0.0, rgb: [248, 250, 252] }, // #f8fafc
  { t: 0.25, rgb: [219, 234, 254] }, // #dbeafe
  { t: 0.5, rgb: [147, 197, 253] }, // #93c5fd (11.6:1 with black text)
  { t: 0.65, rgb: [0, 114, 178] }, // #0072b2 (5.2:1 with white text; 67% cells render crisp white)
  { t: 1.0, rgb: [8, 69, 148] }, // #084594 (9.4:1 with white text)
];

/**
 * Colorblind-safe monotonic sequential slate-to-cobalt ramp for [0, 1] completeness rates.
 */
export function sequentialCompletenessColor(rate: number): ColorContrastPair {
  const t = clamp(rate, 0, 1);
  for (let i = 0; i < SEQUENTIAL_STOPS.length - 1; i += 1) {
    const a = SEQUENTIAL_STOPS[i];
    const b = SEQUENTIAL_STOPS[i + 1];
    if (t >= a.t && t <= b.t) {
      const local = (t - a.t) / Math.max(b.t - a.t, 1e-9);
      const r = lerpChannel(a.rgb[0], b.rgb[0], local);
      const g = lerpChannel(a.rgb[1], b.rgb[1], local);
      const bl = lerpChannel(a.rgb[2], b.rgb[2], local);
      return {
        fill: rgbToHex(r, g, bl),
        textColor: bestTextColor(r, g, bl),
      };
    }
  }
  const last = SEQUENTIAL_STOPS[SEQUENTIAL_STOPS.length - 1].rgb;
  return {
    fill: rgbToHex(last[0], last[1], last[2]),
    textColor: "#ffffff",
  };
}

function resolveCssVariablesInString(rawSvg: string, computedRoot: CSSStyleDeclaration | null): string {
  return rawSvg.replace(
    /var\(\s*(--[a-zA-Z0-9_-]+)\s*(?:,\s*([^)]+))?\)/g,
    (_match, varName: string, fallback: string | undefined) => {
      if (computedRoot) {
        const resolved = computedRoot.getPropertyValue(varName).trim();
        if (resolved) return resolved;
      }
      return fallback ? fallback.trim() : "#18181b";
    }
  );
}

/**
 * Produces a standalone, publication-ready SVG XML string with resolved hex colors,
 * explicit dimensions from viewBox, clean white background, and tabular sans typography.
 */
export function serializeSvgForExport(
  svg: SVGSVGElement,
  options?: SvgExportOptions
): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll('[data-export-ignore="true"]').forEach((node) => node.remove());
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");

  const vb = svg.viewBox?.baseVal;
  const width = vb && vb.width > 0 ? vb.width : svg.clientWidth || 720;
  const height = vb && vb.height > 0 ? vb.height : svg.clientHeight || 420;
  clone.setAttribute("width", String(Math.round(width)));
  clone.setAttribute("height", String(Math.round(height)));

  const fontFamily =
    options?.fontFamily ??
    'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  clone.setAttribute("font-family", fontFamily);

  // Inject crisp background rect behind figure content so exported SVGs are opaque on dark viewers.
  const bg = options?.backgroundColor ?? "#ffffff";
  if (typeof document !== "undefined") {
    const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    bgRect.setAttribute("x", "0");
    bgRect.setAttribute("y", "0");
    bgRect.setAttribute("width", String(width));
    bgRect.setAttribute("height", String(height));
    bgRect.setAttribute("fill", bg);
    clone.insertBefore(bgRect, clone.firstChild);
  }

  const serializer = new XMLSerializer();
  const rawXml = serializer.serializeToString(clone);
  const computedRoot =
    typeof window !== "undefined" ? window.getComputedStyle(document.documentElement) : null;
  const resolvedXml = resolveCssVariablesInString(rawXml, computedRoot);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${resolvedXml}`;
}

export function downloadSvgElement(
  svg: SVGSVGElement | null,
  filename: string,
  options?: SvgExportOptions
): void {
  if (!svg || typeof document === "undefined" || typeof URL === "undefined") return;
  const xml = serializeSvgForExport(svg, options);
  const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename.endsWith(".svg") ? filename : `${filename}.svg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export async function downloadSvgUrl(url: string, filename: string): Promise<void> {
  if (typeof document === "undefined") return;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch SVG (${response.status})`);
  }
  const text = await response.text();
  const blob = new Blob([text], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename.endsWith(".svg") ? filename : `${filename}.svg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
