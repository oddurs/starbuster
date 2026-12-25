"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Plus, X } from "lucide-react";
import type {
  ComparisonCandidate,
  ComparisonPayload,
  SelectableComparisonCandidate,
} from "@/lib/results";
import {
  fmtAliasDbic,
  fmtMassFunction,
  fmtNum,
  fmtValErr,
  formatClassification,
  formatMode,
  formatNicheLabel,
  formatPublicationStatus,
} from "@/lib/format";
import {
  Badge,
  Button,
  Callout,
  CopyButton,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableRow,
  EmptyState,
  GlossaryTerm,
  SectionHeader,
  Select,
  formatStatusLabel,
  formatTierLabel,
  verificationTone,
  type BadgeTone,
  type SelectOption,
} from "@/components/ui";
import {
  NOVELTY_STATUS_LABELS,
  PRIOR_STATUS_LABELS,
} from "@/components/ScholarlyExplorer";

function candidateToken(c: {
  designation: string | null;
  source_id: string;
}): string {
  return c.designation ?? c.source_id;
}

function formatSelectableLabel(c: SelectableComparisonCandidate): string {
  const head = c.designation ? `${c.designation} · ${c.source_id}` : c.source_id;
  const simbad = c.simbad_id ? ` · ${c.simbad_id}` : "";
  return `${head}${simbad} (${formatTierLabel(c.tier)}, P=${fmtNum(c.period, 1)} d)`;
}

function formatEnum(value: string | null): string {
  if (!value) return "—";
  const cleaned = value.trim().replaceAll("_", " ");
  return cleaned
    ? `${cleaned[0].toUpperCase()}${cleaned.slice(1).toLowerCase()}`
    : value;
}

function scholarlyTone(status: string | null): BadgeTone {
  if (!status) return "neutral";
  if (
    status === "COMPLETE" ||
    status === "READY" ||
    status === "SUPPORTED_WITHIN_SCOPE" ||
    status === "SCOPE_COMPATIBLE" ||
    status === "READY_FOR_AUTHOR_REVIEW"
  ) {
    return "pass";
  }
  if (
    status === "INCOMPLETE" ||
    status === "UNRESOLVED" ||
    status === "PRIOR_SIGNAL" ||
    status === "PRIOR_OBSERVATION" ||
    status === "PARTIAL"
  ) {
    return "warn";
  }
  if (status === "BLOCKED" || status === "FAIL" || status === "ERROR") {
    return "fail";
  }
  if (status === "KNOWN_ORBIT") return "accent";
  return "neutral";
}

function CandidateColumnHeaders({
  candidates,
}: {
  candidates: readonly ComparisonCandidate[];
}) {
  return (
    <DataTableHead>
      <tr>
        <DataTableHeaderCell className="w-[180px] min-w-[160px]">
          Metric
        </DataTableHeaderCell>
        {candidates.map((c) => (
          <DataTableHeaderCell key={c.source_id} nowrap={false}>
            <div className="space-y-0.5">
              <Link
                href={c.star_href}
                className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
              >
                <span>{c.designation ?? c.source_id}</span>
                <ArrowUpRight aria-hidden="true" className="h-3 w-3 shrink-0" />
              </Link>
              <div className="font-code text-[11px] font-normal text-[var(--ink-muted)]">
                {c.source_id}
              </div>
            </div>
          </DataTableHeaderCell>
        ))}
      </tr>
    </DataTableHead>
  );
}

export function CandidateComparison({
  payload,
  siteOrigin = "https://starbuster.oddurs.com",
}: {
  payload: ComparisonPayload;
  siteOrigin?: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const { candidates, selectable, unmatchedIds, truncated, maxCandidates } =
    payload;

  const selectedSourceIds = useMemo(
    () => new Set(candidates.map((c) => c.source_id)),
    [candidates]
  );

  const availableToAdd = useMemo(
    () => selectable.filter((c) => !selectedSourceIds.has(c.source_id)),
    [selectable, selectedSourceIds]
  );

  const [pendingAdd, setPendingAdd] = useState<string>("");
  const resolvedAddValue =
    pendingAdd && availableToAdd.some((c) => candidateToken(c) === pendingAdd)
      ? pendingAdd
      : availableToAdd[0]
        ? candidateToken(availableToAdd[0])
        : "";

  const navigateWithTokens = (tokens: string[]) => {
    const href =
      tokens.length > 0
        ? `/catalog/compare?ids=${encodeURIComponent(tokens.join(","))}`
        : "/catalog/compare";
    startTransition(() => {
      router.replace(href, { scroll: false });
    });
  };

  const currentTokens = candidates.map(candidateToken);

  const handleAdd = () => {
    if (!resolvedAddValue || candidates.length >= maxCandidates) return;
    navigateWithTokens([...currentTokens, resolvedAddValue]);
    setPendingAdd("");
  };

  const handleRemove = (sourceId: string) => {
    const nextTokens = candidates
      .filter((c) => c.source_id !== sourceId)
      .map(candidateToken);
    navigateWithTokens(nextTokens);
  };

  const handleSwap = (slotIndex: number, nextToken: string) => {
    if (!nextToken) return;
    const nextTokens = [...currentTokens];
    nextTokens[slotIndex] = nextToken;
    navigateWithTokens(nextTokens);
  };

  const addOptions: SelectOption[] = useMemo(
    () =>
      availableToAdd.map((c) => ({
        value: candidateToken(c),
        label: formatSelectableLabel(c),
      })),
    [availableToAdd]
  );

  const shareUrl =
    currentTokens.length > 0
      ? `${siteOrigin}/catalog/compare?ids=${encodeURIComponent(currentTokens.join(","))}`
      : `${siteOrigin}/catalog/compare`;

  // Collect canonical union of ten-pillar check names across compared candidates.
  const allPillars = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of candidates) {
      for (const check of c.verification.checks) {
        if (!seen.has(check.name)) {
          seen.set(check.name, check.label);
        }
      }
    }
    return Array.from(seen.entries()).map(([name, label]) => ({ name, label }));
  }, [candidates]);

  // Real preset pairs from the live selectable catalog for empty state quick-start.
  const presets = useMemo(() => {
    const items: Array<{ label: string; tokens: string[] }> = [];
    const byDes = new Map(
      selectable
        .filter((c) => c.designation)
        .map((c) => [c.designation as string, c])
    );
    if (byDes.has("BH-039") && byDes.has("BH-048")) {
      items.push({
        label: "Compare BH-039 and BH-048",
        tokens: ["BH-039", "BH-048"],
      });
    }
    if (selectable.length >= 2) {
      const topTwo = selectable.slice(0, 2).map(candidateToken);
      if (
        !items.some(
          (p) => p.tokens.join(",") === topTwo.join(",")
        )
      ) {
        items.push({
          label: `Compare ${topTwo.join(" and ")}`,
          tokens: topTwo,
        });
      }
    }
    if (selectable.length >= 3) {
      const topThree = selectable.slice(0, 3).map(candidateToken);
      items.push({
        label: `Compare top 3 (${topThree.join(", ")})`,
        tokens: topThree,
      });
    }
    return items;
  }, [selectable]);

  const minTableWidthClass =
    candidates.length <= 2
      ? "min-w-[540px]"
      : candidates.length === 3
        ? "min-w-[680px]"
        : "min-w-[820px]";

  const overviewGridCols =
    candidates.length === 1
      ? "grid-cols-1"
      : candidates.length === 2
        ? "grid-cols-1 sm:grid-cols-2"
        : candidates.length === 3
          ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
          : "grid-cols-1 sm:grid-cols-2 xl:grid-cols-4";

  return (
    <div className="space-y-8" aria-busy={isPending}>
      {/* Interactive Picker Bar */}
      <section
        aria-label="Comparison selector"
        className="no-print space-y-3 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <Select
              size="sm"
              aria-label="Choose a catalog candidate to add to comparison"
              value={resolvedAddValue}
              onChange={(e) => setPendingAdd(e.target.value)}
              options={
                addOptions.length > 0
                  ? addOptions
                  : [{ value: "", label: "All candidates selected" }]
              }
              disabled={
                candidates.length >= maxCandidates ||
                addOptions.length === 0 ||
                isPending
              }
              wrapperClassName="w-full sm:max-w-md sm:flex-1"
            />
            <Button
              size="sm"
              variant="primary"
              onClick={handleAdd}
              disabled={
                !resolvedAddValue ||
                candidates.length >= maxCandidates ||
                isPending
              }
            >
              <Plus aria-hidden="true" className="h-3.5 w-3.5" />
              <span className="tnum">
                Add candidate ({candidates.length}/{maxCandidates})
              </span>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isPending ? (
              <span
                role="status"
                aria-live="polite"
                className="text-xs text-[var(--ink-muted)]"
              >
                Updating comparison...
              </span>
            ) : null}
            {candidates.length > 0 ? (
              <>
                <CopyButton
                  text={shareUrl}
                  label="Copy link"
                  copiedLabel="Copied link"
                  size="sm"
                  variant="secondary"
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => navigateWithTokens([])}
                  disabled={isPending}
                >
                  Clear all
                </Button>
              </>
            ) : null}
          </div>
        </div>

        {candidates.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-default)] pt-3 text-xs">
            <span className="text-[var(--ink-muted)]">Active slots:</span>
            {candidates.map((c) => {
              const label = c.designation ?? c.source_id;
              return (
                <span
                  key={c.source_id}
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-0.5 text-xs text-[var(--ink-primary)] tnum"
                >
                  <span className="font-medium">{label}</span>
                  {c.designation ? (
                    <code className="font-code text-[11px] text-[var(--ink-muted)]">
                      {c.source_id}
                    </code>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => handleRemove(c.source_id)}
                    disabled={isPending}
                    aria-label={`Remove ${label} from comparison`}
                    className="inline-flex cursor-pointer items-center justify-center rounded text-[var(--ink-muted)] hover:text-[var(--ink-primary)] disabled:opacity-40"
                  >
                    <X aria-hidden="true" className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* URL Warnings */}
      {unmatchedIds.length > 0 ? (
        <Callout tone="warn" title="Unrecognized candidate identifiers skipped">
          Could not match{" "}
          {unmatchedIds.map((tok, idx) => (
            <span key={tok}>
              {idx > 0 ? ", " : ""}
              <code className="font-code text-xs">{tok}</code>
            </span>
          ))}{" "}
          in the live vetted catalog.
        </Callout>
      ) : null}

      {truncated ? (
        <Callout tone="neutral" title="Comparison capped at four candidates">
          Showing the first {maxCandidates} matched candidates from the URL.
          Remove a slot above to swap in another candidate.
        </Callout>
      ) : null}

      {/* Empty State */}
      {candidates.length === 0 ? (
        <div className="space-y-4">
          <EmptyState
            tone="empty"
            title="Select candidates to compare"
            description="Choose up to four Gaia DR4 orbit candidates above to inspect orbital elements, ten-pillar verification checks, holdout scores, radial-velocity mode ambiguity, and prior-work status side by side."
            action={
              presets.length > 0 ? (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {presets.map((preset) => (
                    <Button
                      key={preset.label}
                      size="sm"
                      variant="secondary"
                      onClick={() => navigateWithTokens(preset.tokens)}
                      disabled={isPending}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          {/* 1. Candidate Overview & Diagnostic Orbit Plots */}
          <section aria-label="Selected candidate overview" className="space-y-3">
            <SectionHeader
              as="h2"
              title={`Selected candidates (${candidates.length})`}
              description="Inspect diagnostic plots side by side or swap any slot directly. Select a plot or designation to open the full candidate dossier."
            />

            <div
              className={`grid overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] divide-y divide-[var(--border-default)] sm:divide-x ${overviewGridCols}`}
            >
              {candidates.map((c, idx) => {
                const slotSwapOptions: SelectOption[] = selectable
                  .filter(
                    (s) =>
                      s.source_id === c.source_id ||
                      !selectedSourceIds.has(s.source_id)
                  )
                  .map((s) => ({
                    value: candidateToken(s),
                    label: s.designation
                      ? `${s.designation} · ${s.source_id}`
                      : s.source_id,
                  }));

                return (
                  <div
                    key={c.source_id}
                    className="flex min-w-0 flex-col justify-between gap-3 p-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            href={c.star_href}
                            className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
                          >
                            <span>{c.designation ?? c.source_id}</span>
                            <ArrowUpRight
                              aria-hidden="true"
                              className="h-3.5 w-3.5 shrink-0"
                            />
                          </Link>
                          <div className="mt-0.5 font-code text-[11px] text-[var(--ink-secondary)]">
                            {c.source_id}
                          </div>
                          {c.simbad_id ? (
                            <div className="mt-0.5 text-xs text-[var(--ink-muted)]">
                              {c.simbad_id}
                              {c.simbad_sp_type ? ` · ${c.simbad_sp_type}` : ""}
                            </div>
                          ) : null}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemove(c.source_id)}
                          disabled={isPending}
                          aria-label={`Remove ${c.designation ?? c.source_id}`}
                          className="no-print inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--ink-muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                        >
                          <X aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="neutral">{formatTierLabel(c.tier)}</Badge>
                        {c.verification.overall_status ? (
                          <Badge
                            tone={verificationTone(
                              c.verification.overall_status
                            )}
                          >
                            {formatStatusLabel(c.verification.overall_status)}
                          </Badge>
                        ) : (
                          <Badge tone="neutral">Pending</Badge>
                        )}
                        <Badge
                          tone={
                            c.qualification.status === "READY"
                              ? "pass"
                              : c.qualification.status === "BLOCKED"
                                ? "fail"
                                : "neutral"
                          }
                        >
                          Draft: {formatStatusLabel(c.qualification.status)}
                        </Badge>
                      </div>

                      <p className="text-xs leading-5 text-[var(--ink-secondary)] tnum">
                        {formatClassification(c.classification)} ·{" "}
                        {formatMode(c.mode)} · P = {fmtNum(c.period, 2)} d
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      {(() => {
                        const hasRv =
                          c.mode === "joint" ||
                          (typeof c.n_rv === "number" && c.n_rv > 0);
                        return (
                          <Link
                            href={c.star_href}
                            className="block overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-white p-1.5 transition-colors hover:border-[var(--accent-border)]"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={c.plot_url}
                              alt={`Diagnostic orbit plot for ${c.designation ?? c.source_id}`}
                              width={hasRv ? 1150 : 772}
                              height={382}
                              style={{
                                aspectRatio: hasRv
                                  ? "1150 / 382"
                                  : "772 / 382",
                              }}
                              className="block h-auto w-full"
                            />
                          </Link>
                        );
                      })()}

                      <div className="no-print">
                        <Select
                          size="sm"
                          aria-label={`Swap candidate in slot ${idx + 1}`}
                          value={candidateToken(c)}
                          onChange={(e) => handleSwap(idx, e.target.value)}
                          options={slotSwapOptions}
                          disabled={isPending}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 2. Orbital Parameters & Uncertainties */}
          <section aria-label="Orbital parameters and uncertainties" className="space-y-3">
            <SectionHeader
              as="h2"
              title="Orbital parameters and host baseline"
              description="Best-fit Keplerian elements, uncertainties, mass estimates, and host astrometry."
            />
            <DataTable
              caption="Side-by-side orbital elements and uncertainties"
              minWidthClassName={minTableWidthClass}
              className="text-xs tnum"
            >
              <CandidateColumnHeaders candidates={candidates} />
              <DataTableBody>
                <DataTableRow interactive>
                  <DataTableCell muted>Tier and fit mode</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {formatTierLabel(c.tier)} · {formatMode(c.mode)}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Class and niche</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      <div>{formatClassification(c.classification)}</div>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        {formatNicheLabel(c.niche)}
                      </div>
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Orbital period P</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id} className="font-medium">
                      {fmtValErr(c.period, c.period_error, 2, "d")}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Eccentricity e</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {fmtValErr(c.eccentricity, c.eccentricity_error, 3)}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>
                    Photocenter <GlossaryTerm term="a0">a₀</GlossaryTerm>
                  </DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {fmtValErr(
                        c.semi_major_axis,
                        c.semi_major_axis_error,
                        3,
                        "mas"
                      )}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Inclination i</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {fmtValErr(c.inclination, c.inclination_error, 1, "°")}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Angles ω / Ω</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id} muted>
                      {fmtNum(c.arg_periastron, 1)}° /{" "}
                      {fmtNum(c.pos_ascending_node, 1)}°
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>
                    Mass function <GlossaryTerm term="f_m" />
                  </DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {fmtMassFunction(c.mass_function)} M☉
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Primary mass M₁</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id} muted>
                      {c.m1 !== null ? `${fmtNum(c.m1, 2)} M☉` : "—"}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Companion mass M₂</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id} className="font-medium">
                      {c.m2 !== null
                        ? fmtValErr(c.m2, c.m2_error ?? undefined, 3, "M☉")
                        : "—"}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Parallax</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id} muted>
                      {fmtValErr(c.parallax, c.parallax_error, 3, "mas")}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>
                    G mag · BP − RP · <GlossaryTerm term="ruwe" />
                  </DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id} muted>
                      {fmtNum(c.phot_g_mean_mag, 2)} · {fmtNum(c.bp_rp, 2)} ·{" "}
                      {fmtNum(c.ruwe, 2)}
                    </DataTableCell>
                  ))}
                </DataTableRow>
              </DataTableBody>
            </DataTable>
          </section>

          {/* 3. Fit Quality & Selection Statistics */}
          <section aria-label="Fit diagnostics and vetting statistics" className="space-y-3">
            <SectionHeader
              as="h2"
              title="Fit quality and stability diagnostics"
              description="Astrometric transit coverage, residual scatter, model selection margins, and leave-one-transit-out stability."
            />
            <DataTable
              caption="Side-by-side fit quality and stability metrics"
              minWidthClassName={minTableWidthClass}
              className="text-xs tnum"
            >
              <CandidateColumnHeaders candidates={candidates} />
              <DataTableBody>
                <DataTableRow interactive>
                  <DataTableCell muted>Transits and CCDs</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {c.n_transits} transits · {c.n_ccd_kept}/{c.n_ccd_total}{" "}
                      CCDs
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Cycles / max phase gap</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {fmtNum(c.n_cycles, 2)} cycles · gap{" "}
                      {fmtNum(c.max_phase_gap, 2)}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Orbit / single RMS</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {fmtNum(c.rms_mas, 3)} /{" "}
                      {fmtNum(c.single_star_rms_mas, 3)} mas
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Transit jitter</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id} muted>
                      {fmtNum(c.jitter, 3)} mas
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>
                    <GlossaryTerm term="tuwe" /> (single → orbit)
                  </DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {fmtNum(c.tuwe_single, 2)} → {fmtNum(c.tuwe_orbit, 2)}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>
                    <GlossaryTerm term="dbic_j">ΔBIC</GlossaryTerm> (single /
                    accel / jerk)
                  </DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {fmtNum(c.dbic_vs_single, 1)} /{" "}
                      {fmtNum(c.dbic_vs_accel, 1)} /{" "}
                      <span className="font-semibold">
                        {fmtNum(c.dbic_vs_jerk, 1)}
                      </span>
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Alias ΔBIC</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id} muted>
                      {fmtAliasDbic(c.alias_dbic)}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>
                    <GlossaryTerm term="loto" /> max shift
                  </DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {c.loto_max_sigma !== null
                        ? `${fmtNum(c.loto_max_sigma, 2)}σ`
                        : "—"}
                      {c.loto_max_dp_rel !== null ? (
                        <span className="text-[var(--ink-muted)]">
                          {" "}
                          (ΔP/P {fmtNum(c.loto_max_dp_rel * 100, 2)}%)
                        </span>
                      ) : null}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>
                    Posterior <GlossaryTerm term="ess" />
                  </DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {c.posterior_ess !== null
                        ? fmtNum(c.posterior_ess, 1)
                        : "—"}
                    </DataTableCell>
                  ))}
                </DataTableRow>
              </DataTableBody>
            </DataTable>
          </section>

          {/* 4. Ten-Pillar Verification Comparison Matrix */}
          <section aria-label="Ten-pillar verification comparison" className="space-y-3">
            <SectionHeader
              as="h2"
              title="Ten-pillar verification matrix"
              description="Per-pillar check outcomes across compared candidates. Unavailable indicates missing archive or external coverage and never counts as Pass."
            />
            <DataTable
              caption="Side-by-side ten-pillar verification matrix"
              minWidthClassName={minTableWidthClass}
              className="text-xs tnum"
            >
              <CandidateColumnHeaders candidates={candidates} />
              <DataTableBody>
                <DataTableRow interactive>
                  <DataTableCell muted>Overall verdict</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          tone={verificationTone(
                            c.verification.overall_status ?? "UNAVAILABLE"
                          )}
                        >
                          {c.verification.overall_status
                            ? formatStatusLabel(c.verification.overall_status)
                            : "Pending"}
                        </Badge>
                        <span className="text-[11px] text-[var(--ink-muted)]">
                          {c.verification.n_pass}P · {c.verification.n_warn}W ·{" "}
                          {c.verification.n_fail}F ·{" "}
                          {c.verification.n_unavailable}U
                        </span>
                      </div>
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>DR4 NSS status</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id} muted>
                      {c.verification.nss_publication_status
                        ? formatPublicationStatus(
                            c.verification.nss_publication_status
                          )
                        : "—"}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Blend risk / class</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id} muted>
                      {formatEnum(c.verification.blend_risk)} ·{" "}
                      {c.verification.companion_class
                        ? formatClassification(c.verification.companion_class)
                        : "—"}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                {allPillars.map((pillar) => (
                  <DataTableRow key={pillar.name} interactive>
                    <DataTableCell>
                      <div className="font-medium text-[var(--ink-primary)]">
                        {pillar.label}
                      </div>
                      <code className="font-code text-[11px] text-[var(--ink-muted)]">
                        {pillar.name}
                      </code>
                    </DataTableCell>
                    {candidates.map((c) => {
                      const check = c.verification.checks.find(
                        (item) => item.name === pillar.name
                      );
                      if (!check) {
                        return (
                          <DataTableCell key={c.source_id} muted>
                            —
                          </DataTableCell>
                        );
                      }
                      return (
                        <DataTableCell key={c.source_id}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={verificationTone(check.status)}>
                              {formatStatusLabel(check.status)}
                            </Badge>
                          </div>
                          {check.value ? (
                            <div className="mt-1 text-[11px] leading-4 text-[var(--ink-secondary)]">
                              {check.value}
                            </div>
                          ) : null}
                        </DataTableCell>
                      );
                    })}
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>
          </section>

          {/* 5. Holdout Qualification & RV Mode Ambiguity */}
          <section aria-label="Holdout validation and RV mode ambiguity" className="space-y-3">
            <SectionHeader
              as="h2"
              title="Holdout validation and RV mode ambiguity"
              description="Three-fold chronological holdout prediction scores and multi-mode radial-velocity period rankings."
            />
            <DataTable
              caption="Side-by-side chronological holdout and RV mode ambiguity metrics"
              minWidthClassName={minTableWidthClass}
              className="text-xs tnum"
            >
              <CandidateColumnHeaders candidates={candidates} />
              <DataTableBody>
                <DataTableRow interactive>
                  <DataTableCell muted>Draft qualification</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          tone={
                            !c.qualification.current &&
                            c.qualification.status !== "UNAVAILABLE"
                              ? "warn"
                              : c.qualification.status === "READY"
                                ? "pass"
                                : c.qualification.status === "BLOCKED"
                                  ? "fail"
                                  : "neutral"
                          }
                        >
                          {!c.qualification.current &&
                          c.qualification.status !== "UNAVAILABLE"
                            ? "Stale"
                            : formatStatusLabel(c.qualification.status)}
                        </Badge>
                        {c.qualification.reasons.length > 0 ? (
                          <span className="text-[11px] text-[var(--ink-muted)]">
                            {c.qualification.reasons.length}{" "}
                            {c.qualification.reasons.length === 1
                              ? "blocker"
                              : "blockers"}
                          </span>
                        ) : null}
                      </div>
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Time-block holdout</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {c.qualification.validation_status ? (
                        <Badge
                          tone={verificationTone(
                            c.qualification.validation_status
                          )}
                        >
                          {formatStatusLabel(c.qualification.validation_status)}
                        </Badge>
                      ) : (
                        <span className="text-[var(--ink-muted)]">—</span>
                      )}
                      {c.qualification.validation_orbit_rms_mas !== null &&
                      c.qualification.validation_null_rms_mas !== null ? (
                        <div className="mt-1 text-[11px] text-[var(--ink-secondary)]">
                          RMS{" "}
                          {fmtNum(c.qualification.validation_null_rms_mas, 3)} →{" "}
                          {fmtNum(c.qualification.validation_orbit_rms_mas, 4)}{" "}
                          mas
                        </div>
                      ) : null}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Holdout Δ log-score</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {c.qualification.validation_delta_log_score !== null ? (
                        <>
                          <span>
                            {fmtNum(
                              c.qualification.validation_delta_log_score,
                              2
                            )}
                          </span>
                          {c.qualification
                            .validation_worst_block_delta_log_score !== null ? (
                            <span className="text-[var(--ink-muted)]">
                              {" "}
                              (worst{" "}
                              {fmtNum(
                                c.qualification
                                  .validation_worst_block_delta_log_score,
                                2
                              )}
                              )
                            </span>
                          ) : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>RV epochs and K₁</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {c.n_rv !== null ? `${c.n_rv} RVs` : "0 RVs"}
                      {c.semi_amplitude_kms !== null
                        ? ` · K₁ = ${fmtNum(c.semi_amplitude_kms, 2)} km/s`
                        : ""}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>RV mode ranking</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          tone={
                            c.rv_modes.status === "scored"
                              ? c.rv_modes.top_two_delta_bic !== null &&
                                c.rv_modes.top_two_delta_bic < 10
                                ? "warn"
                                : "pass"
                              : c.rv_modes.status === "error"
                                ? "fail"
                                : "neutral"
                          }
                        >
                          {formatEnum(c.rv_modes.status)}
                        </Badge>
                        {c.rv_modes.status === "scored" ? (
                          <span className="text-[11px] text-[var(--ink-muted)]">
                            {c.rv_modes.n_modes} modes ·{" "}
                            {c.rv_modes.converged_trials}/
                            {c.rv_modes.total_trials} converged
                          </span>
                        ) : null}
                      </div>
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Top / second RV period</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {c.rv_modes.top_period_days !== null
                        ? `${fmtNum(c.rv_modes.top_period_days, 3)} d`
                        : "—"}{" "}
                      /{" "}
                      {c.rv_modes.second_period_days !== null
                        ? `${fmtNum(c.rv_modes.second_period_days, 3)} d`
                        : "—"}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>RV top-two ΔBIC / gap</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {c.rv_modes.top_two_delta_bic !== null
                        ? `ΔBIC ${fmtNum(c.rv_modes.top_two_delta_bic, 2)}`
                        : "—"}
                      {c.rv_modes.largest_gap_kms !== null
                        ? ` · max gap ${fmtNum(c.rv_modes.largest_gap_kms, 1)} km/s`
                        : ""}
                    </DataTableCell>
                  ))}
                </DataTableRow>
              </DataTableBody>
            </DataTable>
          </section>

          {/* 6. Scholarly Prior-Work & Release Readiness */}
          <section aria-label="Scholarly prior-work status" className="space-y-3">
            <SectionHeader
              as="h2"
              title="Scholarly prior-work status"
              description="Cross-match against published Gaia orbit tables, PRISMA-S literature receipts, and author-review readiness."
            />
            <DataTable
              caption="Side-by-side scholarly prior-work audit summary"
              minWidthClassName={minTableWidthClass}
              className="text-xs tnum"
            >
              <CandidateColumnHeaders candidates={candidates} />
              <DataTableBody>
                <DataTableRow interactive>
                  <DataTableCell muted>Prior work</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {c.scholarly.available ? (
                        <div className="space-y-1">
                          <Badge tone={scholarlyTone(c.scholarly.prior_status)}>
                            {c.scholarly.prior_status
                              ? PRIOR_STATUS_LABELS[c.scholarly.prior_status] ??
                                formatEnum(c.scholarly.prior_status)
                              : "—"}
                          </Badge>
                          <div className="text-[11px] text-[var(--ink-muted)]">
                            {c.scholarly.prior_orbit_count} orbits ·{" "}
                            {c.scholarly.prior_signal_count} signals ·{" "}
                            {c.scholarly.prior_observation_count} obs
                          </div>
                        </div>
                      ) : (
                        <span className="text-[var(--ink-muted)]">
                          Unavailable
                        </span>
                      )}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Novelty verdict</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {c.scholarly.available && c.scholarly.novelty_status ? (
                        <Badge tone={scholarlyTone(c.scholarly.novelty_status)}>
                          {NOVELTY_STATUS_LABELS[c.scholarly.novelty_status] ??
                            formatEnum(c.scholarly.novelty_status)}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Search coverage</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {c.scholarly.available &&
                      c.scholarly.search_coverage_status ? (
                        <Badge
                          tone={scholarlyTone(
                            c.scholarly.search_coverage_status
                          )}
                        >
                          {formatEnum(c.scholarly.search_coverage_status)}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Author review</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      {c.scholarly.available ? (
                        <Badge
                          tone={
                            c.scholarly.ready_for_author_review
                              ? "pass"
                              : "fail"
                          }
                        >
                          {c.scholarly.ready_for_author_review
                            ? "Ready"
                            : "Blocked"}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </DataTableCell>
                  ))}
                </DataTableRow>
                <DataTableRow interactive>
                  <DataTableCell muted>Audit links</DataTableCell>
                  {candidates.map((c) => (
                    <DataTableCell key={c.source_id}>
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <Link
                          href={c.star_href}
                          className="font-medium text-[var(--accent)] hover:underline"
                        >
                          Dossier
                        </Link>
                        <Link
                          href={`/verification#${c.source_id}`}
                          className="font-medium text-[var(--accent)] hover:underline"
                        >
                          Verification
                        </Link>
                        <Link
                          href={`/scholarly?source_id=${c.source_id}`}
                          className="font-medium text-[var(--accent)] hover:underline"
                        >
                          Scholarly
                        </Link>
                      </div>
                    </DataTableCell>
                  ))}
                </DataTableRow>
              </DataTableBody>
            </DataTable>
          </section>
        </>
      )}
    </div>
  );
}
