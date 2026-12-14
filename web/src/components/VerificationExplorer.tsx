"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { fmtNum, formatScientificReason } from "@/lib/format";
import { WORKBENCH_COPY } from "@/lib/copy";
import {
  DEFAULT_VERIFICATION_FILTERS,
  syncUrlParams,
  type QualificationFilter,
  type VerdictFilter,
  type VerificationExplorerFilters,
} from "@/lib/url-state";
import type {
  VerificationExplorerCheck,
  VerificationExplorerData,
  VerificationExplorerRow,
  WriterJob,
} from "@/lib/verification";
import {
  Badge,
  Button,
  Callout,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableCodeCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
  EmptyState,
  MetricStrip,
  SearchInput,
  SectionHeader,
  Select,
  formatStatusLabel,
  verificationTone,
  type MetricStripItem,
  type SelectOption,
} from "@/components/ui";

function resolveCheckDetail(
  data: VerificationExplorerData,
  check: VerificationExplorerCheck
): string {
  return data.checkDetails[check.detailIndex] ?? "";
}

function formatJobStatus(status: string): string {
  switch (status.toLowerCase()) {
    case "written":
      return "Written";
    case "superseded":
      return "Superseded";
    case "error":
      return "Error";
    case "pending":
      return "Pending";
    case "writing":
      return "Writing";
    default: {
      const cleaned = status.replaceAll("_", " ").trim();
      return cleaned
        ? `${cleaned[0].toUpperCase()}${cleaned.slice(1).toLowerCase()}`
        : status;
    }
  }
}

function JobList({
  jobs,
  draftHrefByHash,
  pubHrefByHash,
}: {
  jobs: WriterJob[];
  draftHrefByHash: ReadonlyMap<string, string>;
  pubHrefByHash: ReadonlyMap<string, string>;
}) {
  return (
    <DataTable
      caption="Verification-qualified research draft writer jobs"
      minWidthClassName="min-w-[660px]"
      className="text-xs tnum"
    >
      <DataTableHead>
        <tr>
          <DataTableHeaderCell>Gaia DR4 source ID</DataTableHeaderCell>
          <DataTableHeaderCell>Job status</DataTableHeaderCell>
          <DataTableHeaderCell numeric>Attempts</DataTableHeaderCell>
          <DataTableHeaderCell>Updated</DataTableHeaderCell>
          <DataTableHeaderCell>Dossier SHA-256</DataTableHeaderCell>
          <DataTableHeaderCell align="right">Draft</DataTableHeaderCell>
        </tr>
      </DataTableHead>
      <DataTableBody>
        {jobs.map((job) => {
          const draftHref = draftHrefByHash.get(job.dossier_sha256);
          const pubHref = pubHrefByHash.get(job.dossier_sha256);
          return (
            <DataTableRow key={job.dossier_sha256} interactive>
              <DataTableCell>
                <code className="font-code text-xs text-[var(--ink-primary)]">
                  {job.source_id}
                </code>
                {job.last_error ? (
                  <div className="mt-0.5 text-[11px] text-[var(--tone-fail-ink)]">
                    {job.last_error}
                  </div>
                ) : null}
              </DataTableCell>
              <DataTableCell nowrap>
                <Badge
                  tone={
                    job.status === "written"
                      ? "pass"
                      : job.status === "error"
                        ? "fail"
                        : "neutral"
                  }
                >
                  {formatJobStatus(job.status)}
                </Badge>
              </DataTableCell>
              <DataTableNumericCell muted>{job.attempts}</DataTableNumericCell>
              <DataTableCell muted nowrap>
                {job.updated_at}
              </DataTableCell>
              <DataTableCodeCell muted>
                {job.dossier_sha256.slice(0, 16)}…
              </DataTableCodeCell>
              <DataTableCell align="right" nowrap>
                <div className="flex items-center justify-end gap-3">
                  {pubHref ? (
                    <Link
                      href={pubHref}
                      className="font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                    >
                      Publication
                    </Link>
                  ) : null}
                  {draftHref ? (
                    <Link
                      href={draftHref}
                      className="font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                    >
                      {pubHref ? "Library" : "Read draft"}
                    </Link>
                  ) : !pubHref ? (
                    <span className="text-[var(--ink-muted)]">—</span>
                  ) : null}
                </div>
              </DataTableCell>
            </DataTableRow>
          );
        })}
      </DataTableBody>
    </DataTable>
  );
}

function ExpandableDecisionRow({
  row,
  data,
  expanded,
  onToggle,
}: {
  row: VerificationExplorerRow;
  data: VerificationExplorerData;
  expanded: boolean;
  onToggle: (sourceId: string) => void;
}) {
  const draftState = !row.current
    ? "Stale"
    : row.qualificationStatus === "READY"
      ? "Ready"
      : "Blocked";
  const panelId = `verification-panel-${row.sourceId}`;

  const submissionBlockers = expanded
    ? [...data.sharedSubmissionBlockers, ...row.extraSubmissionBlockers]
    : [];

  return (
    <div id={row.sourceId} className="scroll-mt-20">
      <button
        type="button"
        onClick={() => onToggle(row.sourceId)}
        aria-expanded={expanded}
        aria-controls={expanded ? panelId : undefined}
        className="w-full cursor-pointer px-4 py-3 text-left transition-colors hover:bg-[var(--bg-subtle)]"
      >
        <span className="grid grid-cols-2 items-center gap-2 text-xs text-[var(--ink-primary)] tnum sm:grid-cols-[2.2fr_1fr_1fr_0.9fr]">
          <span className="col-span-2 flex min-w-0 items-start gap-2 sm:col-span-1">
            {expanded ? (
              <ChevronDown
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-primary)]"
              />
            ) : (
              <ChevronRight
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]"
              />
            )}
            <span className="min-w-0">
              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                {row.designation ? (
                  <span className="font-semibold text-[var(--ink-primary)]">
                    {row.designation}
                  </span>
                ) : null}
                <code className="font-code font-medium text-[var(--accent)]">
                  {row.sourceId}
                </code>
              </span>
            </span>
          </span>

          <span>
            <span className="mb-0.5 block text-[11px] text-[var(--ink-muted)] sm:hidden">
              Draft status
            </span>
            <Badge
              tone={
                !row.current
                  ? "warn"
                  : row.qualificationStatus === "READY"
                    ? "pass"
                    : "fail"
              }
            >
              {draftState}
            </Badge>
          </span>

          <span>
            <span className="mb-0.5 block text-[11px] text-[var(--ink-muted)] sm:hidden">
              Time-block test
            </span>
            <Badge tone={verificationTone(row.validationStatus)}>
              {formatStatusLabel(row.validationStatus)}
            </Badge>
          </span>

          <span className="col-span-2 text-[var(--ink-secondary)] sm:col-span-1 sm:text-right">
            {row.failedChecks.length}{" "}
            {row.failedChecks.length === 1 ? "blocker" : "blockers"}
          </span>
        </span>
      </button>

      {expanded ? (
        <div
          id={panelId}
          className="space-y-3 border-t border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-4 text-xs leading-5 text-[var(--ink-secondary)]"
        >
          <div className="max-w-3xl space-y-3">
            {!row.current ? (
              <p className="font-medium text-[var(--tone-warn-ink)]">
                {row.invalidationReason ?? "Evidence changed."} Re-evaluation
                required. The earlier decision was{" "}
                {row.qualificationStatus.toLowerCase()}. The checks below are
                historical.
              </p>
            ) : null}

            <p className="tnum">
              Primary screen {row.primaryPassed ? "passed" : "did not pass"}.
              Input provenance checks:{" "}
              {formatStatusLabel(row.provenanceStatus).toLowerCase()}.{" "}
              {row.satisfiedCheckCount} of {row.totalCheckCount} qualification
              checks satisfied.
            </p>

            {row.pooled ? (
              <p className="tnum">
                Across {row.nCompleted ?? "—"} chronological blocks and{" "}
                {row.nTransits ?? "—"} transits, held-out RMS was{" "}
                {fmtNum(row.pooled.orbitRmsMas, 4)} mas for the orbit vs{" "}
                {fmtNum(row.pooled.nullRmsMas, 4)} mas for acceleration alone.
                Total log-score gain: {fmtNum(row.pooled.deltaLogScore)} (worst
                block: {fmtNum(row.pooled.worstBlockDeltaLogScore)}).
              </p>
            ) : (
              <p>
                Time-block holdout test:{" "}
                {formatScientificReason(row.validationReason)}.
              </p>
            )}

            {row.failedChecks.length > 0 ? (
              <div>
                <h3 className="font-semibold text-[var(--ink-primary)]">
                  Draft blockers ({row.failedChecks.length})
                </h3>
                <ul className="mt-1.5 space-y-1.5">
                  {row.failedChecks.map((check) => {
                    const detail = resolveCheckDetail(data, check);
                    return (
                      <li key={check.name}>
                        <span className="font-medium text-[var(--ink-primary)]">
                          {formatScientificReason(check.name)} (
                          {formatStatusLabel(check.status).toLowerCase()})
                        </span>
                        {detail ? (
                          <span className="text-[var(--ink-secondary)]">
                            {" "}
                            — {detail}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <p className="text-[var(--tone-pass-ink)]">
                {row.allowedClaims.join(" ")}
              </p>
            )}

            {submissionBlockers.length > 0 ? (
              <p className="text-[var(--ink-muted)]">
                {submissionBlockers.join(" ")}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-4 pt-1">
              {row.current && row.primaryPassed ? (
                <>
                  <Link
                    className="font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                    href={`/star/${row.sourceId}`}
                  >
                    Open star dossier
                  </Link>
                  <Link
                    className="font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                    href={`/scholarly?source_id=${row.sourceId}`}
                  >
                    Scholarly review
                  </Link>
                </>
              ) : null}
              {row.pubHref ? (
                <Link
                  className="font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                  href={row.pubHref}
                >
                  Open draft in publications
                </Link>
              ) : null}
              {row.draftHref ? (
                <Link
                  className="font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                  href={row.draftHref}
                >
                  Read raw draft dossier
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function serializeVerificationSyncState(
  filters: VerificationExplorerFilters
): string {
  return JSON.stringify({
    q: filters.q.trim(),
    verdict: filters.verdict,
    qual: filters.qual,
  });
}

export function VerificationExplorer({
  data,
  initialFilters = DEFAULT_VERIFICATION_FILTERS,
}: {
  data: VerificationExplorerData;
  initialFilters?: VerificationExplorerFilters;
}) {
  const [query, setQuery] = useState(initialFilters.q);
  const deferredQuery = useDeferredValue(query);
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>(
    initialFilters.verdict
  );
  const [qualFilter, setQualFilter] = useState<QualificationFilter>(
    initialFilters.qual
  );
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [showStale, setShowStale] = useState(false);
  const [showHistoryJobs, setShowHistoryJobs] = useState(false);
  const [showRejected, setShowRejected] = useState(false);
  const [rejectedQuery, setRejectedQuery] = useState("");
  const deferredRejectedQuery = useDeferredValue(rejectedQuery);

  const incomingInitialKey = serializeVerificationSyncState(initialFilters);
  const prevInitialKeyRef = useRef<string>(incomingInitialKey);
  const lastSyncedKeyRef = useRef<string>(incomingInitialKey);

  useEffect(() => {
    if (prevInitialKeyRef.current !== incomingInitialKey) {
      prevInitialKeyRef.current = incomingInitialKey;
      lastSyncedKeyRef.current = incomingInitialKey;
      setQuery(initialFilters.q);
      setVerdictFilter(initialFilters.verdict);
      setQualFilter(initialFilters.qual);
    }
  }, [incomingInitialKey, initialFilters]);

  const currentSyncKey = serializeVerificationSyncState({
    q: deferredQuery,
    verdict: verdictFilter,
    qual: qualFilter,
  });

  useEffect(() => {
    if (currentSyncKey === lastSyncedKeyRef.current) return;
    lastSyncedKeyRef.current = currentSyncKey;
    syncUrlParams(
      {
        q: deferredQuery.trim(),
        verdict: verdictFilter,
        qual: qualFilter,
      },
      {
        q: "",
        verdict: "ALL",
        qual: "ALL",
      }
    );
  }, [currentSyncKey, deferredQuery, verdictFilter, qualFilter]);

  const { draftHrefByHash, pubHrefByHash } = useMemo(() => {
    const draftMap = new Map<string, string>();
    const pubMap = new Map<string, string>();
    for (const row of [
      ...data.passedRows,
      ...data.rejectedRows,
      ...data.staleRows,
    ]) {
      if (row.dossierSha256 && row.draftHref) {
        draftMap.set(row.dossierSha256, row.draftHref);
      }
      if (row.dossierSha256 && row.pubHref) {
        pubMap.set(row.dossierSha256, row.pubHref);
      }
    }
    return { draftHrefByHash: draftMap, pubHrefByHash: pubMap };
  }, [data.passedRows, data.rejectedRows, data.staleRows]);

  const verdictOptions = useMemo<SelectOption[]>(() => {
    const opts: SelectOption[] = [
      { value: "ALL", label: "All holdout verdicts" },
      { value: "PASS", label: `Pass (${data.counts.holdoutPass})` },
      { value: "WARN", label: `Warn (${data.counts.holdoutWarn})` },
      { value: "FAIL", label: `Fail (${data.counts.holdoutFail})` },
      { value: "ERROR", label: `Error (${data.counts.holdoutError})` },
    ];
    if (data.counts.holdoutUnavailable > 0) {
      opts.push({
        value: "UNAVAILABLE",
        label: `Unavailable (${data.counts.holdoutUnavailable})`,
      });
    }
    return opts;
  }, [data.counts]);

  const qualificationOptions = useMemo<SelectOption[]>(
    () => [
      { value: "ALL", label: "All qualification states" },
      { value: "READY", label: `Ready (${data.counts.ready})` },
      {
        value: "BLOCKED",
        label: `Blocked (${data.counts.primaryPassed - data.counts.ready})`,
      },
    ],
    [data.counts]
  );

  const filteredPassed = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return data.passedRows.filter((row) => {
      if (verdictFilter !== "ALL" && row.validationStatus !== verdictFilter) {
        return false;
      }
      if (qualFilter !== "ALL" && row.qualificationStatus !== qualFilter) {
        return false;
      }
      if (q) {
        const hay = `${row.sourceId} ${row.designation ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.passedRows, deferredQuery, verdictFilter, qualFilter]);

  const filteredRejected = useMemo(() => {
    if (!showRejected) return [];
    const q = deferredRejectedQuery.trim().toLowerCase();
    if (!q) return data.rejectedRows;
    return data.rejectedRows.filter((row) =>
      `${row.sourceId} ${row.designation ?? ""}`.toLowerCase().includes(q)
    );
  }, [data.rejectedRows, showRejected, deferredRejectedQuery]);

  const toggleRow = (sourceId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(sourceId)) {
        next.delete(sourceId);
      } else {
        next.add(sourceId);
      }
      return next;
    });
  };

  useEffect(() => {
    const syncHashTarget = () => {
      const hash = window.location.hash.replace(/^#/, "").trim();
      if (!hash) return;

      const inPassed = data.passedRows.some((r) => r.sourceId === hash);
      const inRejected =
        !inPassed && data.rejectedRows.some((r) => r.sourceId === hash);
      const inStale =
        !inPassed &&
        !inRejected &&
        data.staleRows.some((r) => r.sourceId === hash);

      if (!inPassed && !inRejected && !inStale) return;

      if (inPassed) {
        setQuery("");
        setVerdictFilter("ALL");
        setQualFilter("ALL");
      } else if (inRejected) {
        setShowRejected(true);
        setRejectedQuery("");
      } else if (inStale) {
        setShowStale(true);
      }

      setExpandedIds((prev) => {
        if (prev.has(hash)) return prev;
        const next = new Set(prev);
        next.add(hash);
        return next;
      });

      window.requestAnimationFrame(() => {
        const el = document.getElementById(hash);
        const prefersReducedMotion = window.matchMedia(
          "(prefers-reduced-motion: reduce)"
        ).matches;
        el?.scrollIntoView({
          behavior: prefersReducedMotion ? "auto" : "smooth",
          block: "start",
        });
      });
    };

    syncHashTarget();
    window.addEventListener("hashchange", syncHashTarget);
    return () => window.removeEventListener("hashchange", syncHashTarget);
  }, [data.passedRows, data.rejectedRows, data.staleRows]);

  const hasFilters =
    query.trim().length > 0 ||
    verdictFilter !== "ALL" ||
    qualFilter !== "ALL";

  const resetFilters = () => {
    setQuery("");
    setVerdictFilter("ALL");
    setQualFilter("ALL");
  };

  const metrics: MetricStripItem[] = [
    {
      label: "Current decisions",
      value: data.counts.active,
      detail: `${data.counts.primaryPassed} primary passes · ${data.counts.stale} stale`,
    },
    {
      label: "Draft-qualified (Ready)",
      value: data.counts.ready,
      tone: data.counts.ready > 0 ? "pass" : "default",
      detail: `${data.counts.blocked} blocked`,
    },
    {
      label: "Chronological holdout",
      value: `${data.counts.holdoutPass}/${data.counts.primaryPassed}`,
      detail: "3-fold time-block passes",
    },
    {
      label: "Policy and author",
      value: data.policyVersion,
      detail: `${data.author.name}, ${data.author.affiliation}`,
    },
  ];

  return (
    <div className="space-y-8">
      <MetricStrip items={metrics} bordered="bottom" columns={4} />

      {WORKBENCH_COPY.verification.caveat ? (
        <Callout tone="neutral" title="Scope of a Ready verdict">
          {WORKBENCH_COPY.verification.caveat}
        </Callout>
      ) : null}

      {data.staleRows.length > 0 ? (
        <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--tone-warn-border)] bg-[var(--tone-warn-bg)]">
          <button
            type="button"
            onClick={() => setShowStale((v) => !v)}
            aria-expanded={showStale}
            className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left text-xs font-medium text-[var(--tone-warn-ink)]"
          >
            {showStale ? (
              <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="tnum">
              Evidence changed — re-evaluation required ({data.staleRows.length})
            </span>
          </button>
          {showStale ? (
            <div className="divide-y divide-[var(--border-default)] border-t border-[var(--tone-warn-border)] bg-[var(--bg-canvas)]">
              {data.staleRows.map((row) => (
                <ExpandableDecisionRow
                  key={row.sourceId}
                  row={row}
                  data={data}
                  expanded={expandedIds.has(row.sourceId)}
                  onToggle={toggleRow}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Draft Queue */}
      <section className="space-y-3">
        <SectionHeader
          as="h2"
          title="Research draft queue"
          description={`Snapshot ${data.generatedAt}. Qualification binds evidence digests and allows writing a local, unsubmitted draft.`}
        />
        {data.currentJobs.length > 0 ? (
          <JobList
            jobs={data.currentJobs}
            draftHrefByHash={draftHrefByHash}
            pubHrefByHash={pubHrefByHash}
          />
        ) : (
          <EmptyState
            compact
            title="No active draft jobs in this snapshot"
            description="Targets enter the draft queue only after clearing all ten pillars and chronological holdout validation."
          />
        )}
        {data.historyJobs.length > 0 ? (
          <div className="pt-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowHistoryJobs((v) => !v)}
              aria-expanded={showHistoryJobs}
              className="-ml-2"
            >
              {showHistoryJobs ? (
                <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              <span className="tnum">
                Earlier or superseded jobs ({data.historyJobs.length})
              </span>
            </Button>
            {showHistoryJobs ? (
              <div className="mt-2">
                <JobList
                  jobs={data.historyJobs}
                  draftHrefByHash={draftHrefByHash}
                  pubHrefByHash={pubHrefByHash}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Primary Passes */}
      {data.passedRows.length > 0 ? (
        <section className="space-y-4">
          <SectionHeader
            as="h2"
            title={`Primary passes (${data.passedRows.length})`}
            description="The chronological time-block test predicts held-out astrometry. Passing requires lower pooled RMS error than acceleration alone and positive log-score gain in every block. Open a row to inspect scores and draft blockers."
          />

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <SearchInput
              size="sm"
              value={query}
              onValueChange={setQuery}
              placeholder="Search source ID or designation..."
              aria-label="Filter primary passes by source ID or designation"
              wrapperClassName="w-full sm:max-w-xs sm:flex-1"
            />
            <Select
              size="sm"
              value={verdictFilter}
              onChange={(e) =>
                setVerdictFilter(e.target.value as VerdictFilter)
              }
              options={verdictOptions}
              aria-label="Filter by chronological holdout verdict"
              wrapperClassName="w-full sm:w-48"
            />
            <Select
              size="sm"
              value={qualFilter}
              onChange={(e) =>
                setQualFilter(e.target.value as QualificationFilter)
              }
              options={qualificationOptions}
              aria-label="Filter by qualification status"
              wrapperClassName="w-full sm:w-48"
            />
            <div className="flex items-center gap-3 text-xs text-[var(--ink-muted)] tnum sm:ml-auto">
              <span>
                Showing {filteredPassed.length} of {data.passedRows.length}
              </span>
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
          </div>

          {filteredPassed.length === 0 ? (
            <EmptyState
              compact
              title="No primary passes match these filters"
              description="Clear the search query or holdout verdict filter to view all primary passes."
              action={
                <Button size="sm" variant="secondary" onClick={resetFilters}>
                  Reset filters
                </Button>
              }
            />
          ) : (
            <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)]">
              <div className="hidden grid-cols-[2.2fr_1fr_1fr_0.9fr] gap-2 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-2.5 text-xs font-medium text-[var(--ink-secondary)] sm:grid">
                <span>Gaia DR4 source</span>
                <span>Draft status</span>
                <span>Time-block test</span>
                <span className="text-right">Blockers</span>
              </div>
              <div className="divide-y divide-[var(--border-default)]">
                {filteredPassed.map((row) => (
                  <ExpandableDecisionRow
                    key={row.sourceId}
                    row={row}
                    data={data}
                    expanded={expandedIds.has(row.sourceId)}
                    onToggle={toggleRow}
                  />
                ))}
              </div>
            </div>
          )}
        </section>
      ) : null}

      {/* Outside Primary Selection (lazy-mounted drawer) */}
      {data.rejectedRows.length > 0 ? (
        <section
          aria-label="Sources outside primary selection"
          className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)]"
        >
          <button
            type="button"
            onClick={() => setShowRejected((v) => !v)}
            aria-expanded={showRejected}
            className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
          >
            <span className="inline-flex items-center gap-2 tnum">
              {showRejected ? (
                <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              <span>
                Outside primary selection ({data.rejectedRows.length})
              </span>
            </span>
            <span className="text-[var(--ink-muted)]">
              {showRejected ? "Hide list" : "Show rejected sources"}
            </span>
          </button>

          {showRejected ? (
            <div className="border-t border-[var(--border-default)]">
              <div className="flex flex-col gap-2 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <SearchInput
                  size="sm"
                  value={rejectedQuery}
                  onValueChange={setRejectedQuery}
                  placeholder="Filter rejected source IDs..."
                  aria-label="Filter sources outside primary selection"
                  wrapperClassName="w-full sm:max-w-xs"
                />
                <span className="text-xs text-[var(--ink-muted)] tnum">
                  Showing {filteredRejected.length} of{" "}
                  {data.rejectedRows.length}
                </span>
              </div>

              {filteredRejected.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    compact
                    title="No rejected sources match this filter"
                    description="Clear the source ID filter to browse all sources outside primary selection."
                  />
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-default)]">
                  {filteredRejected.map((row) => (
                    <ExpandableDecisionRow
                      key={row.sourceId}
                      row={row}
                      data={data}
                      expanded={expandedIds.has(row.sourceId)}
                      onToggle={toggleRow}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
