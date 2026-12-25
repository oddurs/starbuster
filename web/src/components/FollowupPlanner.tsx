"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Download } from "lucide-react";
import {
  buildObservingListCsv,
  type Hemisphere,
  type ObservingListCsvRow,
} from "@/lib/ephemeris";
import { formatClassification, formatMode } from "@/lib/format";
import {
  DEFAULT_PLANNER_FILTERS,
  syncUrlParams,
  type PlannerFilters,
  type PlannerFocusFilter,
  type PlannerHemisphereFilter,
  type PlannerMagFilter,
  type PlannerSortKey,
} from "@/lib/url-state";
import {
  Badge,
  Button,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
  EmptyState,
  SearchInput,
  Select,
  formatStatusLabel,
  verificationTone,
  type BadgeTone,
  type SelectOption,
} from "@/components/ui";

export interface PlannerTargetRow {
  sourceId: string;
  designation: string | null;
  customName: string | null;
  simbadId: string | null;
  mode: string;
  classification: string;
  niche: string;
  isDarkCompact: boolean;
  isUnmodeledNss: boolean;
  isPass10: boolean;
  raDeg: number | null;
  decDeg: number | null;
  raSexagesimal: string;
  decSexagesimal: string;
  hemisphere: Hemisphere | null;
  northAccessible: boolean;
  southAccessible: boolean;
  gMag: number | null;
  periodDays: number;
  periodErrorDays: number | null;
  eccentricity: number;
  k1Kms: number | null;
  peakToPeakKms: number | null;
  isPredictedFromPhotocenter: boolean;
  hasOmegaDegeneracy: boolean;
  nextQuadratureLabel: string;
  nextQuadratureShortLabel: string;
  nextQuadratureUtc: string;
  nextQuadratureBjd: number | null;
  nextQuadratureDaysAhead: number | null;
  nextQuadratureSigmaDays: number | null;
  nextQuadratureSigmaLabel: string;
  nextQuadratureCycleCount: number | null;
  nextPeriastronUtc: string;
  nextPeriastronBjd: number | null;
  nssLabel: string;
  priorStatus: string;
  priorLabel: string;
  verificationVerdict: string;
  verificationPassed: number | null;
  verificationTested: number | null;
}

export interface FollowupPlannerProps {
  targets: readonly PlannerTargetRow[];
  referenceUtc: string;
  referenceDateIso: string;
  initialFilters?: PlannerFilters;
}

const FOCUS_OPTIONS: readonly SelectOption[] = [
  { value: "ALL", label: "Focus: All targets" },
  { value: "DARK", label: "Focus: Dark compact leads" },
  { value: "UNMODELED", label: "Focus: Unmodeled in Gaia tables" },
  { value: "PASS10", label: "Focus: 10/10 verification pass" },
  { value: "JOINT", label: "Focus: Joint astro+RV" },
];

const HEMI_OPTIONS: readonly SelectOption[] = [
  { value: "ALL", label: "Sky: All hemispheres" },
  { value: "NORTH", label: "Sky: North-accessible (Dec > −25°)" },
  { value: "SOUTH", label: "Sky: South-accessible (Dec < +25°)" },
];

const MAG_OPTIONS: readonly SelectOption[] = [
  { value: "ALL", label: "Brightness: All G mag" },
  { value: "G11", label: "Brightness: G ≤ 11" },
  { value: "G13", label: "Brightness: G ≤ 13" },
];

const SORT_OPTIONS: readonly SelectOption[] = [
  { value: "quadrature", label: "Sort: Next quadrature" },
  { value: "k1", label: "Sort: Peak-to-peak 2·K₁" },
  { value: "mag", label: "Sort: Brightness G" },
  { value: "verification", label: "Sort: Verification status" },
];

const VERDICT_RANK: Record<string, number> = {
  PASS: 0,
  WARN: 1,
  FAIL: 2,
  ERROR: 3,
  UNAVAILABLE: 4,
  PENDING: 5,
};

function priorTone(status: string, isUnmodeledNss: boolean): BadgeTone {
  if (status === "KNOWN_ORBIT") return "accent";
  if (status === "PRIOR_OBSERVATION" || status === "PRIOR_SIGNAL") {
    return "warn";
  }
  if (isUnmodeledNss || status === "NO_MATCH_IN_SCOPE") return "neutral";
  return "neutral";
}

function formatDaysAheadCompact(days: number | null): string {
  if (days === null || !Number.isFinite(days)) return "";
  if (days < 0.05) return "Today";
  if (days < 1) return `in ${Math.max(1, Math.round(days * 24))} h`;
  if (days < 10) return `in ${days.toFixed(1)} d`;
  return `in ${Math.round(days)} d`;
}

function serializePlannerSyncState(filters: PlannerFilters): string {
  return JSON.stringify({
    focus: filters.focus,
    hemi: filters.hemi,
    mag: filters.mag,
    q: filters.q.trim(),
    sort: filters.sort,
  });
}

function toCsvRow(t: PlannerTargetRow): ObservingListCsvRow {
  return {
    designation: t.designation,
    sourceId: t.sourceId,
    simbadId: t.simbadId,
    raSexagesimal: t.raSexagesimal,
    decSexagesimal: t.decSexagesimal,
    raDeg: t.raDeg,
    decDeg: t.decDeg,
    hemisphere: t.hemisphere ?? "",
    gMag: t.gMag,
    mode: t.mode,
    classification: t.classification,
    periodDays: t.periodDays,
    periodErrorDays: t.periodErrorDays,
    eccentricity: t.eccentricity,
    k1Kms: t.k1Kms,
    peakToPeakKms: t.peakToPeakKms,
    isPredictedFromPhotocenter: t.isPredictedFromPhotocenter,
    nextQuadratureLabel: t.nextQuadratureLabel,
    nextQuadratureUtc: t.nextQuadratureUtc,
    nextQuadratureBjd: t.nextQuadratureBjd,
    nextQuadratureSigmaDays: t.nextQuadratureSigmaDays,
    nextQuadratureCycleCount: t.nextQuadratureCycleCount,
    hasOmegaDegeneracy: t.hasOmegaDegeneracy,
    nextPeriastronUtc: t.nextPeriastronUtc,
    nextPeriastronBjd: t.nextPeriastronBjd,
    nssStatus: t.nssLabel,
    priorStatus: t.priorLabel,
    verificationVerdict: t.verificationVerdict,
    verificationPassed: t.verificationPassed,
    verificationTested: t.verificationTested,
  };
}

export function FollowupPlanner({
  targets,
  referenceUtc,
  referenceDateIso,
  initialFilters = DEFAULT_PLANNER_FILTERS,
}: FollowupPlannerProps) {
  const [focus, setFocus] = useState<PlannerFocusFilter>(initialFilters.focus);
  const [hemi, setHemi] = useState<PlannerHemisphereFilter>(
    initialFilters.hemi
  );
  const [mag, setMag] = useState<PlannerMagFilter>(initialFilters.mag);
  const [query, setQuery] = useState<string>(initialFilters.q);
  const deferredQuery = useDeferredValue(query);
  const [sortKey, setSortKey] = useState<PlannerSortKey>(initialFilters.sort);

  const incomingInitialKey = serializePlannerSyncState(initialFilters);
  const prevInitialKeyRef = useRef<string>(incomingInitialKey);
  const lastSyncedKeyRef = useRef<string>(incomingInitialKey);

  useEffect(() => {
    if (prevInitialKeyRef.current !== incomingInitialKey) {
      prevInitialKeyRef.current = incomingInitialKey;
      lastSyncedKeyRef.current = incomingInitialKey;
      setFocus(initialFilters.focus);
      setHemi(initialFilters.hemi);
      setMag(initialFilters.mag);
      setQuery(initialFilters.q);
      setSortKey(initialFilters.sort);
    }
  }, [incomingInitialKey, initialFilters]);

  const currentSyncKey = serializePlannerSyncState({
    focus,
    hemi,
    mag,
    q: deferredQuery,
    sort: sortKey,
  });

  useEffect(() => {
    if (currentSyncKey === lastSyncedKeyRef.current) return;
    lastSyncedKeyRef.current = currentSyncKey;
    syncUrlParams(
      {
        focus,
        hemi,
        mag,
        q: deferredQuery.trim(),
        sort: sortKey,
      },
      {
        focus: "ALL",
        hemi: "ALL",
        mag: "ALL",
        q: "",
        sort: "quadrature",
      }
    );
  }, [currentSyncKey, focus, hemi, mag, deferredQuery, sortKey]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();

    const list = targets.filter((t) => {
      if (focus === "DARK" && !t.isDarkCompact) return false;
      if (focus === "UNMODELED" && !t.isUnmodeledNss) return false;
      if (focus === "PASS10" && !t.isPass10) return false;
      if (focus === "JOINT" && t.mode !== "joint") return false;

      if (hemi === "NORTH" && !t.northAccessible) return false;
      if (hemi === "SOUTH" && !t.southAccessible) return false;

      if (mag === "G11" && (t.gMag === null || t.gMag > 11)) return false;
      if (mag === "G13" && (t.gMag === null || t.gMag > 13)) return false;

      if (q) {
        const hay = [
          t.designation ?? "",
          t.customName ?? "",
          t.sourceId,
          t.simbadId ?? "",
          t.raSexagesimal,
          t.decSexagesimal,
          t.hemisphere ?? "",
          t.mode,
          formatMode(t.mode),
          t.classification,
          formatClassification(t.classification),
          t.nssLabel,
          t.priorLabel,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const sorted = [...list].sort((a, b) => {
      if (sortKey === "quadrature") {
        const aBjd = a.nextQuadratureBjd ?? Number.POSITIVE_INFINITY;
        const bBjd = b.nextQuadratureBjd ?? Number.POSITIVE_INFINITY;
        if (aBjd !== bBjd) return aBjd - bBjd;
        return a.sourceId.localeCompare(b.sourceId);
      }
      if (sortKey === "k1") {
        const aSwing = a.peakToPeakKms ?? Number.NEGATIVE_INFINITY;
        const bSwing = b.peakToPeakKms ?? Number.NEGATIVE_INFINITY;
        if (aSwing !== bSwing) return bSwing - aSwing;
        return a.sourceId.localeCompare(b.sourceId);
      }
      if (sortKey === "mag") {
        const aG = a.gMag ?? Number.POSITIVE_INFINITY;
        const bG = b.gMag ?? Number.POSITIVE_INFINITY;
        if (aG !== bG) return aG - bG;
        return a.sourceId.localeCompare(b.sourceId);
      }
      // sortKey === "verification"
      const aRank = VERDICT_RANK[a.verificationVerdict] ?? 99;
      const bRank = VERDICT_RANK[b.verificationVerdict] ?? 99;
      if (aRank !== bRank) return aRank - bRank;
      const aPass = a.verificationPassed ?? -1;
      const bPass = b.verificationPassed ?? -1;
      if (aPass !== bPass) return bPass - aPass;
      const aBjd = a.nextQuadratureBjd ?? Number.POSITIVE_INFINITY;
      const bBjd = b.nextQuadratureBjd ?? Number.POSITIVE_INFINITY;
      if (aBjd !== bBjd) return aBjd - bBjd;
      return a.sourceId.localeCompare(b.sourceId);
    });

    return sorted;
  }, [targets, focus, hemi, mag, deferredQuery, sortKey]);

  const hasFilters =
    focus !== "ALL" ||
    hemi !== "ALL" ||
    mag !== "ALL" ||
    query.trim().length > 0 ||
    sortKey !== "quadrature";

  const resetFilters = () => {
    setFocus("ALL");
    setHemi("ALL");
    setMag("ALL");
    setQuery("");
    setSortKey("quadrature");
  };

  const handleExportCsv = () => {
    if (filtered.length === 0) return;
    const csv = buildObservingListCsv(filtered.map(toCsvRow));
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `starbuster-observing-list-${referenceDateIso}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section aria-label="Follow-up target table" className="space-y-4">
      {/* Filter & Sort Controls */}
      <div className="no-print space-y-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:flex-wrap lg:items-center">
          <SearchInput
            size="sm"
            value={query}
            onValueChange={setQuery}
            placeholder="Search designation, source ID, SIMBAD, or coords..."
            aria-label="Filter follow-up targets by identifier, SIMBAD name, or coordinates"
            wrapperClassName="w-full lg:max-w-xs lg:flex-1"
          />

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:flex lg:flex-wrap lg:items-center">
            <Select
              size="sm"
              aria-label="Filter by target focus"
              value={focus}
              onChange={(e) => setFocus(e.target.value as PlannerFocusFilter)}
              options={FOCUS_OPTIONS}
              wrapperClassName="w-full lg:w-auto"
            />

            <Select
              size="sm"
              aria-label="Filter by sky hemisphere"
              value={hemi}
              onChange={(e) =>
                setHemi(e.target.value as PlannerHemisphereFilter)
              }
              options={HEMI_OPTIONS}
              wrapperClassName="w-full lg:w-auto"
            />

            <Select
              size="sm"
              aria-label="Filter by Gaia G magnitude"
              value={mag}
              onChange={(e) => setMag(e.target.value as PlannerMagFilter)}
              options={MAG_OPTIONS}
              wrapperClassName="w-full lg:w-auto"
            />
          </div>
        </div>

        <div className="flex flex-col gap-2 text-xs text-[var(--ink-muted)] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tnum">
            <span>
              Showing {filtered.length} of {targets.length} targets
            </span>
            <span>Reference epoch {referenceUtc}</span>
            {hasFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="cursor-pointer font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
              >
                Reset filters
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              size="sm"
              aria-label="Sort follow-up targets"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as PlannerSortKey)}
              options={SORT_OPTIONS}
              wrapperClassName="w-auto"
            />

            <Button
              size="sm"
              variant="secondary"
              disabled={filtered.length === 0}
              onClick={handleExportCsv}
              className="no-print"
            >
              <Download
                aria-hidden="true"
                className="h-3.5 w-3.5 text-[var(--ink-muted)]"
              />
              <span className="tnum">
                Export observing list CSV ({filtered.length})
              </span>
            </Button>
          </div>
        </div>
      </div>

      {/* Empty State or Data Views */}
      {targets.length === 0 ? (
        <EmptyState
          tone="unavailable"
          title="No vetted candidates available for scheduling"
          description="Run the discovery pipeline to populate Gaia DR4 orbital elements before generating an observing list."
          codeDetail="results/discoveries.json"
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          compact
          tone="empty"
          title="No follow-up targets match these filters"
          description="Widen the sky hemisphere, magnitude cut, focus filter, or search query to inspect available quadrature windows."
          action={
            <Button size="sm" variant="secondary" onClick={resetFilters}>
              Reset filters
            </Button>
          }
        />
      ) : (
        <>
          {/* Mobile 390px Cards */}
          <ul
            aria-label="Follow-up observing targets"
            className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)] bg-[var(--bg-canvas)] text-xs tnum md:hidden"
          >
            {filtered.map((t) => (
              <li key={t.sourceId} className="py-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      {t.designation ? (
                        <span className="text-sm font-semibold text-[var(--ink-primary)]">
                          {t.designation}
                        </span>
                      ) : null}
                      <code className="font-code text-[11px] text-[var(--ink-secondary)]">
                        {t.sourceId}
                      </code>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                      {t.simbadId ? `${t.simbadId} · ` : ""}
                      {formatMode(t.mode)} · P = {t.periodDays.toFixed(2)} d
                    </p>
                  </div>
                  <Link
                    href={`/star/${t.sourceId}`}
                    className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                  >
                    <span>Dossier</span>
                    <ArrowUpRight
                      aria-hidden="true"
                      className="h-3.5 w-3.5"
                    />
                  </Link>
                </div>

                <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2">
                  <div className="min-w-0">
                    <span className="block text-[11px] text-[var(--ink-muted)]">
                      ICRS coordinates
                    </span>
                    <code className="block font-code text-[11px] text-[var(--ink-primary)]">
                      {t.raSexagesimal}
                    </code>
                    <code className="block font-code text-[11px] text-[var(--ink-secondary)]">
                      {t.decSexagesimal}
                    </code>
                  </div>

                  <div className="min-w-0">
                    <span className="block text-[11px] text-[var(--ink-muted)]">
                      G mag · 2·K₁ swing
                    </span>
                    <span className="block font-medium text-[var(--ink-primary)]">
                      {t.gMag !== null ? `G = ${t.gMag.toFixed(2)}` : "G = —"}
                    </span>
                    <span className="block text-[11px] text-[var(--ink-secondary)]">
                      {t.peakToPeakKms !== null
                        ? `${t.isPredictedFromPhotocenter ? "≥ " : ""}${t.peakToPeakKms.toFixed(1)} km/s (${t.isPredictedFromPhotocenter ? "phot." : "fitted"})`
                        : "—"}
                    </span>
                  </div>

                  <div className="col-span-2 min-w-0">
                    <span className="block text-[11px] text-[var(--ink-muted)]">
                      Next quadrature ({t.nextQuadratureShortLabel})
                    </span>
                    <span className="font-medium text-[var(--ink-primary)]">
                      {t.nextQuadratureUtc}
                    </span>
                    <span className="ml-2 text-[11px] text-[var(--ink-secondary)]">
                      {t.nextQuadratureSigmaLabel}
                      {t.nextQuadratureDaysAhead !== null
                        ? ` · ${formatDaysAheadCompact(t.nextQuadratureDaysAhead)}`
                        : ""}
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <Badge tone={verificationTone(t.verificationVerdict)}>
                    {formatStatusLabel(t.verificationVerdict)}
                    {t.verificationPassed !== null &&
                    t.verificationTested !== null
                      ? ` · ${t.verificationPassed}/${t.verificationTested}`
                      : ""}
                  </Badge>
                  <Badge tone={priorTone(t.priorStatus, t.isUnmodeledNss)}>
                    {t.priorLabel}
                  </Badge>
                  {t.isDarkCompact ? (
                    <Badge tone="warn">Dark compact</Badge>
                  ) : null}
                  {t.hemisphere ? (
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {t.hemisphere}
                    </span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop Fixed-Layout DataTable (0px column jitter) */}
          <div className="hidden md:block">
            <DataTable
              caption="Spectroscopic follow-up schedule with sexagesimal coordinates, peak-to-peak radial-velocity swings, and next quadrature epochs"
              minWidthClassName="min-w-[960px]"
              className="table-fixed text-xs tnum"
            >
              <DataTableHead>
                <tr>
                  <DataTableHeaderCell className="w-[19%]">
                    Candidate
                  </DataTableHeaderCell>
                  <DataTableHeaderCell className="w-[17%]">
                    ICRS coordinates
                  </DataTableHeaderCell>
                  <DataTableHeaderCell numeric className="w-[7%]">
                    G mag
                  </DataTableHeaderCell>
                  <DataTableHeaderCell numeric className="w-[12%]">
                    2·K₁ (km/s)
                  </DataTableHeaderCell>
                  <DataTableHeaderCell className="w-[18%]">
                    Next quadrature
                  </DataTableHeaderCell>
                  <DataTableHeaderCell className="w-[19%]">
                    Prior &amp; verification
                  </DataTableHeaderCell>
                  <DataTableHeaderCell align="right" className="w-[8%]">
                    Dossier
                  </DataTableHeaderCell>
                </tr>
              </DataTableHead>
              <DataTableBody>
                {filtered.map((t) => (
                  <DataTableRow key={t.sourceId} interactive>
                    <DataTableCell>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                          {t.designation ? (
                            <span className="font-semibold text-[var(--ink-primary)]">
                              {t.designation}
                            </span>
                          ) : null}
                          {t.isDarkCompact ? (
                            <Badge tone="warn">Dark</Badge>
                          ) : null}
                        </div>
                        <code className="mt-0.5 block truncate font-code text-[11px] text-[var(--ink-secondary)]">
                          {t.sourceId}
                        </code>
                        <div className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
                          {t.simbadId ? `${t.simbadId} · ` : ""}
                          {formatMode(t.mode)}
                        </div>
                      </div>
                    </DataTableCell>

                    <DataTableCell>
                      <code className="block font-code text-[11px] text-[var(--ink-primary)]">
                        {t.raSexagesimal}
                      </code>
                      <code className="mt-0.5 block font-code text-[11px] text-[var(--ink-secondary)]">
                        {t.decSexagesimal}
                      </code>
                      {t.hemisphere ? (
                        <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                          {t.hemisphere}
                        </div>
                      ) : null}
                    </DataTableCell>

                    <DataTableNumericCell>
                      <span className="font-medium text-[var(--ink-primary)]">
                        {t.gMag !== null ? t.gMag.toFixed(2) : "—"}
                      </span>
                    </DataTableNumericCell>

                    <DataTableNumericCell>
                      <div className="font-medium text-[var(--ink-primary)]">
                        {t.peakToPeakKms !== null
                          ? `${t.isPredictedFromPhotocenter ? "≥ " : ""}${t.peakToPeakKms.toFixed(1)}`
                          : "—"}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                        {t.isPredictedFromPhotocenter
                          ? "Photocenter"
                          : "Fitted RV"}
                      </div>
                    </DataTableNumericCell>

                    <DataTableCell>
                      <div className="font-medium text-[var(--ink-primary)]">
                        {t.nextQuadratureUtc}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--ink-secondary)]">
                        {t.nextQuadratureShortLabel} ·{" "}
                        {t.nextQuadratureSigmaLabel}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                        P = {t.periodDays.toFixed(1)} d
                        {t.nextQuadratureDaysAhead !== null
                          ? ` · ${formatDaysAheadCompact(t.nextQuadratureDaysAhead)}`
                          : ""}
                      </div>
                    </DataTableCell>

                    <DataTableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tone={verificationTone(t.verificationVerdict)}>
                          {formatStatusLabel(t.verificationVerdict)}
                          {t.verificationPassed !== null &&
                          t.verificationTested !== null
                            ? ` ${t.verificationPassed}/${t.verificationTested}`
                            : ""}
                        </Badge>
                        <Badge
                          tone={priorTone(t.priorStatus, t.isUnmodeledNss)}
                        >
                          {t.priorLabel}
                        </Badge>
                      </div>
                      <div className="mt-1 truncate text-[11px] text-[var(--ink-muted)]">
                        {t.nssLabel}
                      </div>
                    </DataTableCell>

                    <DataTableCell align="right" nowrap>
                      <Link
                        href={`/star/${t.sourceId}`}
                        className="inline-flex items-center gap-0.5 font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                      >
                        <span>Open</span>
                        <ArrowUpRight
                          aria-hidden="true"
                          className="h-3.5 w-3.5"
                        />
                      </Link>
                    </DataTableCell>
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>
          </div>
        </>
      )}
    </section>
  );
}
