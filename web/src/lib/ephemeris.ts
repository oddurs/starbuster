/**
 * Pure TypeScript observing ephemeris library for Gaia DR4 binary/triple orbits.
 *
 * Zero React or Next.js imports so standalone `tsc` in `npm test` compiles and
 * verifies all astrometric/spectroscopic geometry directly.
 */

/** Gaia DR4 astrometric reference epoch J2017.5 = JD 2455197.5 + 7.5 * 365.25. */
export const GAIA_DR4_EPOCH_BJD = 2457936.875;

/** Julian Date corresponding to the Unix epoch 1970-01-01T00:00:00Z. */
export const UNIX_EPOCH_JD = 2440587.5;

/** Exact milliseconds per Julian day. */
export const MS_PER_DAY = 86_400_000;

/** Conversion factor from AU / day to km / s (IAU 2012 AU / 86400 s). */
export const AU_PER_DAY_TO_KM_S = 1731.4568368;

/** Explicit physics caveat for pure-astrometry/triple fits lacking resolved RV sign. */
export const ASTROMETRIC_DEGENERACY_NOTE =
  "Sign (±) pending RV due to ω ↔ ω+180° astrometric degeneracy";

/** Explicit photocenter lower-bound caveat when K1 is predicted from astrometric a0. */
export const PHOTOCENTER_K1_NOTE =
  "Predicted from photocenter a₀; lower bound on the primary star's true spectroscopic K₁ if the companion contributes flux.";

export type Hemisphere = "Northern" | "Equatorial" | "Southern";

export interface ObservatoryAccess {
  hemisphere: Hemisphere;
  northAccessible: boolean;
  southAccessible: boolean;
  label: string;
}

export type EphemerisEventKind =
  | "periastron"
  | "rv_max"
  | "rv_min"
  | "quadrature_a"
  | "quadrature_b";

export interface EphemerisWindow {
  kind: EphemerisEventKind;
  label: string;
  shortLabel: string;
  trueAnomalyDeg: number;
  meanAnomalyDeg: number;
  phaseFraction: number;
  cycleCount: number;
  bjd: number;
  utc: string;
  utcDate: string;
  daysFromReference: number;
  sigmaDays: number | null;
  sigmaLabel: string;
}

export interface RadialVelocityAmplitude {
  k1Kms: number | null;
  peakToPeakKms: number | null;
  isPredictedFromPhotocenter: boolean;
  gammaKms: number | null;
  note: string | null;
}

export interface EphemerisOrbitInput {
  mode: string;
  period: number;
  period_error?: number | null;
  eccentricity: number;
  t_periastron: number;
  t_periastron_error?: number | null;
  arg_periastron: number;
  inclination: number;
  semi_major_axis: number;
  parallax: number;
  semi_amplitude_kms?: number | null;
  gamma_kms?: number | null;
  metadata?: {
    ra?: number | null;
    dec?: number | null;
    phot_g_mean_mag?: number | null;
  } | null;
}

export interface ObservingEphemerisResult {
  isValid: boolean;
  referenceBjd: number;
  referenceUtc: string;
  tpBjd: number;
  raDeg: number | null;
  decDeg: number | null;
  raSexagesimal: string;
  decSexagesimal: string;
  coordinatesCopyText: string;
  gMag: number | null;
  observatory: ObservatoryAccess | null;
  hasOmegaDegeneracy: boolean;
  degeneracyNote: string | null;
  rvAmplitude: RadialVelocityAmplitude;
  nextPeriastron: EphemerisWindow | null;
  nextQuadratures: [EphemerisWindow, EphemerisWindow] | null;
  nextQuadrature: EphemerisWindow | null;
}

export interface ObservingListCsvRow {
  designation: string | null;
  sourceId: string;
  simbadId: string | null;
  raSexagesimal: string;
  decSexagesimal: string;
  raDeg: number | null;
  decDeg: number | null;
  hemisphere: string;
  gMag: number | null;
  mode: string;
  classification: string;
  periodDays: number;
  periodErrorDays: number | null;
  eccentricity: number;
  k1Kms: number | null;
  peakToPeakKms: number | null;
  isPredictedFromPhotocenter: boolean;
  nextQuadratureLabel: string;
  nextQuadratureUtc: string;
  nextQuadratureBjd: number | null;
  nextQuadratureSigmaDays: number | null;
  nextQuadratureCycleCount: number | null;
  hasOmegaDegeneracy: boolean;
  nextPeriastronUtc: string;
  nextPeriastronBjd: number | null;
  nssStatus: string;
  priorStatus: string;
  verificationVerdict: string;
  verificationPassed: number | null;
  verificationTested: number | null;
}

const TWO_PI = 2 * Math.PI;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function pad2(n: number): string {
  return String(Math.trunc(n)).padStart(2, "0");
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Wrap an angle in radians cleanly into [0, 2π). */
export function mod2Pi(rad: number): number {
  const wrapped = ((rad % TWO_PI) + TWO_PI) % TWO_PI;
  if (Math.abs(wrapped) < 1e-15 || Math.abs(wrapped - TWO_PI) < 1e-15) {
    return 0;
  }
  return wrapped;
}

/** Convert Unix milliseconds (UTC) to Julian Date (UTC approximation of BJD). */
export function unixMsToBjd(unixMs: number): number {
  return UNIX_EPOCH_JD + unixMs / MS_PER_DAY;
}

/** Convert a Date object or ISO-8601 UTC string to Julian Date. */
export function dateToBjd(input: Date | string): number {
  const ms = input instanceof Date ? input.getTime() : Date.parse(input);
  if (!Number.isFinite(ms)) {
    throw new RangeError(`Invalid UTC date input: ${String(input)}`);
  }
  return unixMsToBjd(ms);
}

/** Convert a BJD value to a UTC Date instance. */
export function bjdToDate(bjd: number): Date {
  return new Date(Math.round((bjd - UNIX_EPOCH_JD) * MS_PER_DAY));
}

/**
 * Deterministic BJD -> UTC string formatted as `YYYY-MM-DD HH:MM UTC`.
 * Rounds to the nearest whole minute so seconds never truncate unpredictably.
 */
export function formatBjdUtc(bjd: number): string {
  if (!Number.isFinite(bjd)) return "—";
  const roundedMs =
    Math.round(((bjd - UNIX_EPOCH_JD) * MS_PER_DAY) / 60_000) * 60_000;
  const d = new Date(roundedMs);
  const year = String(d.getUTCFullYear()).padStart(4, "0");
  const month = pad2(d.getUTCMonth() + 1);
  const day = pad2(d.getUTCDate());
  const hour = pad2(d.getUTCHours());
  const minute = pad2(d.getUTCMinutes());
  return `${year}-${month}-${day} ${hour}:${minute} UTC`;
}

/** Deterministic BJD -> UTC calendar date formatted as `YYYY-MM-DD`. */
export function formatBjdUtcDate(bjd: number): string {
  if (!Number.isFinite(bjd)) return "—";
  const formatted = formatBjdUtc(bjd);
  return formatted.slice(0, 10);
}

/** Format right ascension (degrees) as sexagesimal `HH:MM:SS.ss` with clean rollover. */
export function formatRaSexagesimal(raDeg: number | null | undefined): string {
  if (!isFiniteNumber(raDeg)) return "—";
  const norm = ((raDeg % 360) + 360) % 360;
  const maxCentiseconds = 24 * 3600 * 100;
  const totalCs =
    Math.round((norm / 15) * 3600 * 100) % maxCentiseconds;
  const hours = Math.floor(totalCs / 360_000);
  const remAfterHours = totalCs % 360_000;
  const minutes = Math.floor(remAfterHours / 6_000);
  const secCs = remAfterHours % 6_000;
  const seconds = Math.floor(secCs / 100);
  const centiseconds = secCs % 100;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}.${pad2(centiseconds)}`;
}

/** Format declination (degrees) as sexagesimal `±DD:MM:SS.s` with ASCII sign and clean rollover. */
export function formatDecSexagesimal(decDeg: number | null | undefined): string {
  if (!isFiniteNumber(decDeg)) return "—";
  const clamped = Math.max(-90, Math.min(90, decDeg));
  const totalTenths = Math.round(Math.abs(clamped) * 3600 * 10);
  const sign = clamped < 0 && totalTenths > 0 ? "-" : "+";
  const degrees = Math.floor(totalTenths / 36_000);
  const remAfterDeg = totalTenths % 36_000;
  const arcmin = Math.floor(remAfterDeg / 600);
  const arcsecTenths = remAfterDeg % 600;
  const arcsec = Math.floor(arcsecTenths / 10);
  const tenths = arcsecTenths % 10;
  return `${sign}${pad2(degrees)}:${pad2(arcmin)}:${pad2(arcsec)}.${tenths}`;
}

/** Classify sky hemisphere: Northern (> +25°), Equatorial (−25°..+25°), Southern (< −25°). */
export function classifyHemisphere(decDeg: number): Hemisphere {
  if (decDeg > 25) return "Northern";
  if (decDeg < -25) return "Southern";
  return "Equatorial";
}

/** Determine ground-based spectroscopic observatory access from target declination. */
export function getObservatoryAccess(decDeg: number): ObservatoryAccess {
  const hemisphere = classifyHemisphere(decDeg);
  const northAccessible = decDeg > -25;
  const southAccessible = decDeg < 25;
  const label =
    northAccessible && southAccessible
      ? "North & South"
      : northAccessible
        ? "Northern observatories"
        : "Southern observatories";
  return {
    hemisphere,
    northAccessible,
    southAccessible,
    label,
  };
}

/**
 * Exact mapping from true anomaly `nuRad` (radians) to mean anomaly `M` in [0, 2π):
 *   E = atan2(sqrt(1 - e^2) * sin(nu), e + cos(nu))
 *   M = (E - e * sin(E)) mod 2π
 */
export function trueAnomalyToMeanAnomaly(
  nuRad: number,
  eccentricity: number
): number {
  if (!Number.isFinite(nuRad) || !Number.isFinite(eccentricity)) {
    return Number.NaN;
  }
  if (eccentricity < 0 || eccentricity >= 1) {
    return Number.NaN;
  }
  const eAnom = Math.atan2(
    Math.sqrt(1 - eccentricity * eccentricity) * Math.sin(nuRad),
    eccentricity + Math.cos(nuRad)
  );
  return mod2Pi(eAnom - eccentricity * Math.sin(eAnom));
}

/**
 * Predict photocenter RV semi-amplitude K1 (km/s) from astrometric elements:
 *   K1 = 1731.4568368 * (2π * (a0 / parallax)) / (P * sqrt(1 - e^2)) * |sin(i)|
 */
export function predictPhotocenterK1(params: {
  semiMajorAxisMas: number;
  parallaxMas: number;
  periodDays: number;
  eccentricity: number;
  inclinationDeg: number;
}): number | null {
  const {
    semiMajorAxisMas,
    parallaxMas,
    periodDays,
    eccentricity,
    inclinationDeg,
  } = params;
  if (
    !isFiniteNumber(semiMajorAxisMas) ||
    !isFiniteNumber(parallaxMas) ||
    !isFiniteNumber(periodDays) ||
    !isFiniteNumber(eccentricity) ||
    !isFiniteNumber(inclinationDeg)
  ) {
    return null;
  }
  if (
    semiMajorAxisMas < 0 ||
    parallaxMas <= 0 ||
    periodDays <= 0 ||
    eccentricity < 0 ||
    eccentricity >= 1
  ) {
    return null;
  }
  const a0Au = semiMajorAxisMas / parallaxMas;
  const sinInc = Math.abs(Math.sin(inclinationDeg * DEG_TO_RAD));
  return (
    (AU_PER_DAY_TO_KM_S * (TWO_PI * a0Au) * sinInc) /
    (periodDays * Math.sqrt(1 - eccentricity * eccentricity))
  );
}

/**
 * Resolve K1 and peak-to-peak 2·K1 for an orbit solution.
 * Uses fitted `semi_amplitude_kms` for `joint` fits; predicts photocenter lower
 * bound K1 for `astro`/`triple` fits (explicitly flagging `isPredictedFromPhotocenter`).
 */
export function computeRvAmplitude(
  orbit: EphemerisOrbitInput
): RadialVelocityAmplitude {
  const gammaKms = isFiniteNumber(orbit.gamma_kms) ? orbit.gamma_kms : null;
  const isJoint = orbit.mode === "joint";

  if (
    isJoint &&
    isFiniteNumber(orbit.semi_amplitude_kms) &&
    orbit.semi_amplitude_kms >= 0
  ) {
    const k1 = orbit.semi_amplitude_kms;
    return {
      k1Kms: k1,
      peakToPeakKms: 2 * k1,
      isPredictedFromPhotocenter: false,
      gammaKms,
      note: null,
    };
  }

  const predicted = predictPhotocenterK1({
    semiMajorAxisMas: orbit.semi_major_axis,
    parallaxMas: orbit.parallax,
    periodDays: orbit.period,
    eccentricity: orbit.eccentricity,
    inclinationDeg: orbit.inclination,
  });

  return {
    k1Kms: predicted,
    peakToPeakKms: predicted !== null ? 2 * predicted : null,
    isPredictedFromPhotocenter: true,
    gammaKms,
    note: PHOTOCENTER_K1_NOTE,
  };
}

/** Propagate epoch uncertainty: sigma_t = sqrt(sigma_Tp^2 + (n * sigma_P)^2). */
export function propagateEpochSigma(
  cycleCount: number,
  sigmaTpDays: number | null | undefined,
  sigmaPeriodDays: number | null | undefined
): number | null {
  if (
    !Number.isFinite(cycleCount) ||
    !isFiniteNumber(sigmaTpDays) ||
    !isFiniteNumber(sigmaPeriodDays) ||
    sigmaTpDays < 0 ||
    sigmaPeriodDays < 0
  ) {
    return null;
  }
  return Math.hypot(sigmaTpDays, cycleCount * sigmaPeriodDays);
}

/** Human-readable tabular formatting for epoch uncertainty ±σ_t in days. */
export function formatSigmaDays(sigmaDays: number | null | undefined): string {
  if (!isFiniteNumber(sigmaDays)) return "—";
  if (sigmaDays < 0.01) return "±<0.01 d";
  if (sigmaDays < 1) return `±${sigmaDays.toFixed(2)} d`;
  if (sigmaDays < 10) return `±${sigmaDays.toFixed(1)} d`;
  return `±${Math.round(sigmaDays)} d`;
}

function buildWindowForTrueAnomaly(params: {
  kind: EphemerisEventKind;
  label: string;
  shortLabel: string;
  nuRad: number;
  tpBjd: number;
  period: number;
  eccentricity: number;
  refBjd: number;
  sigmaTpDays?: number | null;
  sigmaPeriodDays?: number | null;
}): EphemerisWindow {
  const {
    kind,
    label,
    shortLabel,
    nuRad,
    tpBjd,
    period,
    eccentricity,
    refBjd,
    sigmaTpDays,
    sigmaPeriodDays,
  } = params;
  const wrappedNu = mod2Pi(nuRad);
  const meanAnomalyRad = trueAnomalyToMeanAnomaly(wrappedNu, eccentricity);
  const phaseFraction = meanAnomalyRad / TWO_PI;

  let cycleCount = Math.ceil((refBjd - tpBjd) / period - phaseFraction);
  let bjd = tpBjd + period * (phaseFraction + cycleCount);

  // Guard against floating-point boundary rounding around refBjd.
  while (bjd < refBjd - 1e-12) {
    cycleCount += 1;
    bjd = tpBjd + period * (phaseFraction + cycleCount);
  }
  while (bjd - period >= refBjd) {
    cycleCount -= 1;
    bjd = tpBjd + period * (phaseFraction + cycleCount);
  }

  const sigmaDays = propagateEpochSigma(
    cycleCount,
    sigmaTpDays,
    sigmaPeriodDays
  );

  return {
    kind,
    label,
    shortLabel,
    trueAnomalyDeg: wrappedNu * RAD_TO_DEG,
    meanAnomalyDeg: meanAnomalyRad * RAD_TO_DEG,
    phaseFraction,
    cycleCount,
    bjd,
    utc: formatBjdUtc(bjd),
    utcDate: formatBjdUtcDate(bjd),
    daysFromReference: Math.max(0, bjd - refBjd),
    sigmaDays,
    sigmaLabel: formatSigmaDays(sigmaDays),
  };
}

/**
 * Compute exact observing ephemeris windows (next periastron and next two
 * quadrature extrema), RV swing, coordinates, and observatory access relative
 * to `refTime` (a numeric BJD, Date, or ISO UTC string).
 */
export function computeObservingEphemeris(
  orbit: EphemerisOrbitInput,
  refTime: number | Date | string = dateToBjd(new Date())
): ObservingEphemerisResult {
  const refBjd =
    typeof refTime === "number" ? refTime : dateToBjd(refTime);
  const referenceUtc = formatBjdUtc(refBjd);

  const raDeg = isFiniteNumber(orbit.metadata?.ra) ? orbit.metadata.ra : null;
  const decDeg = isFiniteNumber(orbit.metadata?.dec)
    ? orbit.metadata.dec
    : null;
  const gMag = isFiniteNumber(orbit.metadata?.phot_g_mean_mag)
    ? orbit.metadata.phot_g_mean_mag
    : null;

  const raSexagesimal = formatRaSexagesimal(raDeg);
  const decSexagesimal = formatDecSexagesimal(decDeg);
  const coordinatesCopyText =
    raDeg !== null && decDeg !== null
      ? `${raSexagesimal} ${decSexagesimal}`
      : "";
  const observatory = decDeg !== null ? getObservatoryAccess(decDeg) : null;

  const isJoint = orbit.mode === "joint";
  const hasOmegaDegeneracy = !isJoint;
  const degeneracyNote = hasOmegaDegeneracy
    ? ASTROMETRIC_DEGENERACY_NOTE
    : null;
  const rvAmplitude = computeRvAmplitude(orbit);

  const validOrbit =
    isFiniteNumber(orbit.period) &&
    orbit.period > 0 &&
    isFiniteNumber(orbit.eccentricity) &&
    orbit.eccentricity >= 0 &&
    orbit.eccentricity < 1 &&
    isFiniteNumber(orbit.t_periastron) &&
    isFiniteNumber(orbit.arg_periastron) &&
    Number.isFinite(refBjd);

  const tpBjd = isFiniteNumber(orbit.t_periastron)
    ? GAIA_DR4_EPOCH_BJD + orbit.t_periastron
    : Number.NaN;

  if (!validOrbit) {
    return {
      isValid: false,
      referenceBjd: refBjd,
      referenceUtc,
      tpBjd,
      raDeg,
      decDeg,
      raSexagesimal,
      decSexagesimal,
      coordinatesCopyText,
      gMag,
      observatory,
      hasOmegaDegeneracy,
      degeneracyNote,
      rvAmplitude,
      nextPeriastron: null,
      nextQuadratures: null,
      nextQuadrature: null,
    };
  }

  const omegaRad = orbit.arg_periastron * DEG_TO_RAD;
  const nuMax = mod2Pi(-omegaRad);
  const nuMin = mod2Pi(Math.PI - omegaRad);

  const nextPeriastron = buildWindowForTrueAnomaly({
    kind: "periastron",
    label: "Periastron",
    shortLabel: "Periastron",
    nuRad: 0,
    tpBjd,
    period: orbit.period,
    eccentricity: orbit.eccentricity,
    refBjd,
    sigmaTpDays: orbit.t_periastron_error,
    sigmaPeriodDays: orbit.period_error,
  });

  const quadA = buildWindowForTrueAnomaly({
    kind: isJoint ? "rv_max" : "quadrature_a",
    label: isJoint ? "RV maximum" : "Quadrature A",
    shortLabel: isJoint ? "RV max" : "Quad A (±)",
    nuRad: nuMax,
    tpBjd,
    period: orbit.period,
    eccentricity: orbit.eccentricity,
    refBjd,
    sigmaTpDays: orbit.t_periastron_error,
    sigmaPeriodDays: orbit.period_error,
  });

  const quadB = buildWindowForTrueAnomaly({
    kind: isJoint ? "rv_min" : "quadrature_b",
    label: isJoint ? "RV minimum" : "Quadrature B",
    shortLabel: isJoint ? "RV min" : "Quad B (±)",
    nuRad: nuMin,
    tpBjd,
    period: orbit.period,
    eccentricity: orbit.eccentricity,
    refBjd,
    sigmaTpDays: orbit.t_periastron_error,
    sigmaPeriodDays: orbit.period_error,
  });

  const orderedQuads: [EphemerisWindow, EphemerisWindow] =
    quadA.bjd <= quadB.bjd ? [quadA, quadB] : [quadB, quadA];

  return {
    isValid: true,
    referenceBjd: refBjd,
    referenceUtc,
    tpBjd,
    raDeg,
    decDeg,
    raSexagesimal,
    decSexagesimal,
    coordinatesCopyText,
    gMag,
    observatory,
    hasOmegaDegeneracy,
    degeneracyNote,
    rvAmplitude,
    nextPeriastron,
    nextQuadratures: orderedQuads,
    nextQuadrature: orderedQuads[0],
  };
}

function csvEscape(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

/**
 * Build a telescope-ready observing-list CSV preserving exact 64-bit string
 * Gaia DR4 source_ids, sexagesimal & decimal ICRS coordinates, next quadrature
 * ephemeris, 2·K1 velocity swing, orbital parameters, and prior/verification status.
 */
export function buildObservingListCsv(
  rows: readonly ObservingListCsvRow[]
): string {
  const headers = [
    "designation",
    "source_id",
    "simbad_id",
    "ra_hms",
    "dec_dms",
    "ra_deg",
    "dec_deg",
    "hemisphere",
    "g_mag",
    "mode",
    "classification",
    "period_d",
    "period_err_d",
    "eccentricity",
    "k1_kms",
    "rv_swing_2k1_kms",
    "k1_origin",
    "next_quadrature_label",
    "next_quadrature_utc",
    "next_quadrature_bjd",
    "next_quadrature_sigma_d",
    "next_quadrature_cycle_n",
    "omega_degeneracy",
    "next_periastron_utc",
    "next_periastron_bjd",
    "nss_status",
    "prior_status",
    "verification_verdict",
    "verification_passed",
    "verification_tested",
  ];

  const lines = [headers.join(",")];
  for (const row of rows) {
    const cells = [
      row.designation ?? "",
      row.sourceId,
      row.simbadId ?? "",
      row.raSexagesimal,
      row.decSexagesimal,
      row.raDeg !== null ? row.raDeg.toFixed(6) : "",
      row.decDeg !== null ? row.decDeg.toFixed(6) : "",
      row.hemisphere,
      row.gMag !== null ? row.gMag.toFixed(3) : "",
      row.mode,
      row.classification,
      Number.isFinite(row.periodDays) ? row.periodDays.toFixed(5) : "",
      row.periodErrorDays !== null && Number.isFinite(row.periodErrorDays)
        ? row.periodErrorDays.toFixed(5)
        : "",
      Number.isFinite(row.eccentricity) ? row.eccentricity.toFixed(4) : "",
      row.k1Kms !== null && Number.isFinite(row.k1Kms)
        ? row.k1Kms.toFixed(3)
        : "",
      row.peakToPeakKms !== null && Number.isFinite(row.peakToPeakKms)
        ? row.peakToPeakKms.toFixed(3)
        : "",
      row.isPredictedFromPhotocenter ? "photocenter_lower_bound" : "fitted_rv",
      row.nextQuadratureLabel,
      row.nextQuadratureUtc,
      row.nextQuadratureBjd !== null && Number.isFinite(row.nextQuadratureBjd)
        ? row.nextQuadratureBjd.toFixed(4)
        : "",
      row.nextQuadratureSigmaDays !== null &&
      Number.isFinite(row.nextQuadratureSigmaDays)
        ? row.nextQuadratureSigmaDays.toFixed(4)
        : "",
      row.nextQuadratureCycleCount !== null ? row.nextQuadratureCycleCount : "",
      row.hasOmegaDegeneracy ? "omega_plus_180_pending_rv" : "resolved",
      row.nextPeriastronUtc,
      row.nextPeriastronBjd !== null && Number.isFinite(row.nextPeriastronBjd)
        ? row.nextPeriastronBjd.toFixed(4)
        : "",
      row.nssStatus,
      row.priorStatus,
      row.verificationVerdict,
      row.verificationPassed !== null ? row.verificationPassed : "",
      row.verificationTested !== null ? row.verificationTested : "",
    ];
    lines.push(cells.map(csvEscape).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}
