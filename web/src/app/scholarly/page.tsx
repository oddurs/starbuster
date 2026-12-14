import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ExternalLink } from "lucide-react";
import { formatScientificReason } from "@/lib/format";
import { readScholarly, type Review } from "@/lib/scholarly";
import {
  parseScholarlyFilters,
  searchParamsRecordToUrlParams,
  type SearchParamsRecord,
} from "@/lib/url-state";
import {
  Badge,
  Breadcrumbs,
  ButtonLink,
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
  MetricStrip,
  SectionHeader,
  type BadgeTone,
  type MetricStripItem,
} from "@/components/ui";
import {
  CLAIM_KIND_LABELS,
  NOVELTY_STATUS_LABELS,
  PRIOR_STATUS_LABELS,
  ScholarlyExplorer,
  ScholarlyHitsList,
  type ScholarlyHitItem,
  type ScholarlyOverviewRow,
} from "@/components/ScholarlyExplorer";

export const dynamic = "force-dynamic";

function formatLabel(value: string): string {
  const clean = value.trim().replaceAll("_", " ");
  return clean
    ? `${clean[0].toUpperCase()}${clean.slice(1).toLowerCase()}`
    : value;
}

function statusTone(status: string): BadgeTone {
  if (
    status === "PASS" ||
    status === "COMPLETE" ||
    status === "READY" ||
    status === "SCOPE_COMPATIBLE" ||
    status === "SUPPORTED_WITHIN_SCOPE" ||
    status === "READY_FOR_AUTHOR_REVIEW"
  ) {
    return "pass";
  }
  if (
    status === "WARN" ||
    status === "INCOMPLETE" ||
    status === "TRUNCATED" ||
    status === "UNRESOLVED" ||
    status === "PARTIAL" ||
    status === "PRIOR_SIGNAL" ||
    status === "PRIOR_OBSERVATION"
  ) {
    return "warn";
  }
  if (
    status === "FAIL" ||
    status === "ERROR" ||
    status === "MALFORMED" ||
    status === "BLOCKED"
  ) {
    return "fail";
  }
  if (status === "KNOWN_ORBIT") {
    return "accent";
  }
  return "neutral";
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<SearchParamsRecord>;
}): Promise<Metadata> {
  const { source_id: sid } = await searchParams;
  if (typeof sid === "string" && sid.trim().length > 0) {
    const state = readScholarly();
    if (state.status === "current") {
      const row = state.report.rows.find((r) => r.source_id === sid);
      if (row) {
        const name = row.designation
          ? `${row.designation} (Gaia DR4 ${row.source_id})`
          : `Gaia DR4 ${row.source_id}`;
        return {
          title: `Scholarly review · ${name}`,
          description: `${PRIOR_STATUS_LABELS[row.prior_status] ?? formatLabel(row.prior_status)} · ${NOVELTY_STATUS_LABELS[row.novelty_status] ?? formatLabel(row.novelty_status)}. ${row.novelty_detail}`,
        };
      }
    }
    return {
      title: `Scholarly review · ${sid}`,
      description:
        "Prior-work audit, literature search receipts, and release-readiness gate for Gaia DR4 candidates.",
    };
  }

  return {
    title: "Scholarly review",
    description:
      "Prior-work comparison against Gaia orbit tables, PRISMA-S literature receipts, five-dimension evidence scores, and release-readiness audit.",
  };
}

function SearchEvidence({ search }: { search: Review["search"] }) {
  const required = search.queries.filter((q) => q.required);
  const completedRequired = required.filter((q) => q.status === "COMPLETE").length;
  const truncated = search.queries.filter((q) => q.truncated).length;
  const errors = search.queries.filter((q) =>
    ["ERROR", "MALFORMED"].includes(q.status)
  ).length;

  const hitItems: ScholarlyHitItem[] = search.hits.map((hit) => ({
    title: hit.title,
    url: hit.url,
    identity_status: hit.identity_evidence.status,
    matched: hit.identity_evidence.matched,
    providers: Array.from(new Set(hit.provenance.map((p) => p.provider))),
  }));

  return (
    <section className="space-y-4 border-t border-[var(--border-default)] pt-6">
      <SectionHeader
        as="h2"
        title="Literature search"
        description={`Required retrieval is ${search.retrieval_status.toLowerCase()}. Coverage is ${search.coverage_status.toLowerCase()}. ${completedRequired} of ${required.length} required queries are complete. Across all queries, ${truncated} were truncated and ${errors} returned errors. ${search.coverage_scope}`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={statusTone(search.retrieval_status)}>
              Retrieval: {formatLabel(search.retrieval_status)}
            </Badge>
            <Badge tone={statusTone(search.coverage_status)}>
              Coverage: {formatLabel(search.coverage_status)}
            </Badge>
          </div>
        }
      />

      <details className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)]">
        <summary className="cursor-pointer px-4 py-3 text-xs font-medium text-[var(--accent)] hover:bg-[var(--bg-subtle)]">
          Query log ({search.queries.length} logged queries)
        </summary>
        <div className="border-t border-[var(--border-default)]">
          <DataTable
            framed={false}
            caption="Logged Crossref, arXiv, and optional ADS queries"
            minWidthClassName="min-w-[640px]"
            className="text-xs tnum"
          >
            <DataTableHead>
              <tr>
                <DataTableHeaderCell>Provider and scope</DataTableHeaderCell>
                <DataTableHeaderCell nowrap={false}>Query</DataTableHeaderCell>
                <DataTableHeaderCell>Status</DataTableHeaderCell>
                <DataTableHeaderCell>Records and receipt</DataTableHeaderCell>
              </tr>
            </DataTableHead>
            <DataTableBody>
              {search.queries.map((q) => (
                <DataTableRow key={q.query_sha256}>
                  <DataTableCell nowrap>
                    <div className="font-medium text-[var(--ink-primary)]">
                      {q.provider}
                    </div>
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      {formatLabel(q.scope)} ·{" "}
                      {q.required ? "Required" : "Optional"}
                    </div>
                  </DataTableCell>
                  <DataTableCell className="max-w-sm">
                    <code className="font-code block break-all text-[11px] text-[var(--ink-primary)]">
                      {q.query}
                    </code>
                  </DataTableCell>
                  <DataTableCell nowrap>
                    <Badge tone={statusTone(q.status)}>
                      {formatLabel(q.status)}
                    </Badge>
                    {q.error ? (
                      <div className="mt-1 text-[11px] text-[var(--tone-fail-ink)]">
                        {q.error}
                      </div>
                    ) : null}
                  </DataTableCell>
                  <DataTableCell muted>
                    <div>
                      {q.total !== null
                        ? `${q.returned} of ${q.total} returned`
                        : `${q.returned} returned`}
                      {q.truncated && q.status !== "TRUNCATED"
                        ? " · Truncated"
                        : ""}
                    </div>
                    {q.retrieved_utc ? (
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        {q.retrieved_utc}
                      </div>
                    ) : null}
                  </DataTableCell>
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>
        </div>
      </details>

      <p className="text-xs leading-5 text-[var(--ink-muted)]">
        A metadata match requires identity review. An empty search result cannot
        establish novelty.
      </p>

      <ScholarlyHitsList hits={hitItems} />
    </section>
  );
}

function PriorRecords({ row }: { row: Review }) {
  const { orbits, signals, observations } = row.prior_evidence;
  const groups = [
    { name: "Orbit", entries: orbits },
    { name: "Signal", entries: signals },
    { name: "Observation", entries: observations },
  ];
  const hasAny = groups.some((g) => g.entries.length > 0);

  return (
    <section className="space-y-4 border-t border-[var(--border-default)] pt-6">
      <SectionHeader
        as="h2"
        title="Prior records"
        description={
          <>
            Catalog coverage: {formatLabel(row.prior_evidence.catalog_coverage)}.
            {row.prior_evidence.catalog_coverage !== "COMPLETE" ? (
              <>
                {" "}
                Earlier reports may remain outside the checked tables (see{" "}
                <GlossaryTerm term="unavailable_vs_fail">
                  Unavailable vs Fail
                </GlossaryTerm>
                ).
              </>
            ) : null}
          </>
        }
        actions={
          <Badge tone={statusTone(row.prior_evidence.catalog_coverage)}>
            Coverage: {formatLabel(row.prior_evidence.catalog_coverage)}
          </Badge>
        }
      />

      {!hasAny ? (
        <EmptyState
          compact
          title="No prior records attached"
          description="No matching entries were found in the checked Gaia orbit tables. Published work outside the reviewed catalogs may still exist."
        />
      ) : (
        <ul className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)] text-sm">
          {groups.flatMap(({ name, entries }) =>
            entries.map((r, i) => {
              const ref = row.citations.find((c) => c.id === r.reference_id);
              return (
                <li key={`${name}-${i}`} className="space-y-1.5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={name === "Orbit" ? "accent" : "neutral"}>
                      {name}
                    </Badge>
                    <span className="font-medium text-[var(--ink-primary)]">
                      {[r.solution_type, r.quantity, r.identifier, r.epoch]
                        .filter(Boolean)
                        .join(" · ") || name}
                    </span>
                  </div>
                  {r.table ? (
                    <p className="text-xs text-[var(--ink-secondary)]">
                      <code className="font-code text-[var(--ink-primary)]">
                        {r.table}
                      </code>
                      {r.source_id ? (
                        <>
                          {" · "}
                          <code className="font-code text-[var(--ink-primary)]">
                            {r.source_id}
                          </code>
                        </>
                      ) : null}
                    </p>
                  ) : null}
                  {r.reference_id ? (
                    ref ? (
                      <a
                        href={ref.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)]"
                      >
                        <span>{ref.title}</span>
                        <ExternalLink
                          strokeWidth={1.6}
                          aria-hidden="true"
                          className="h-3 w-3 shrink-0"
                        />
                      </a>
                    ) : (
                      <p className="text-xs text-[var(--ink-secondary)]">
                        Reference ·{" "}
                        <code className="font-code">{r.reference_id}</code>
                      </p>
                    )
                  ) : null}
                  {r.period_days !== undefined ? (
                    <p className="text-xs text-[var(--ink-primary)] tnum">
                      Period {Number(r.period_days.toPrecision(8))}
                      {r.period_error_days != null
                        ? ` ± ${Number(r.period_error_days.toPrecision(3))}`
                        : ""}{" "}
                      days
                    </p>
                  ) : null}
                  {r.approx_period_days !== undefined ? (
                    <p className="text-xs text-[var(--ink-primary)] tnum">
                      Approximate period {r.approx_period_days} days
                    </p>
                  ) : null}
                  {r.delta_rv_kms !== undefined ? (
                    <p className="text-xs text-[var(--ink-primary)] tnum">
                      Velocity difference {r.delta_rv_kms} km/s
                    </p>
                  ) : null}
                  {r.interpretation ? (
                    <p className="max-w-3xl text-xs leading-5 text-[var(--ink-secondary)]">
                      {r.interpretation}
                    </p>
                  ) : null}
                </li>
              );
            })
          )}
        </ul>
      )}
    </section>
  );
}

function Detail({ row, scoreScope }: { row: Review; scoreScope: string }) {
  const basis = row.evidence_basis;
  const evidence = row.prior_evidence;

  const provenanceDigests: Array<{ label: string; value: string | null }> = [
    { label: "Fit result SHA-256", value: basis.fit_result_sha256 },
    {
      label: "Verification evidence signature",
      value: basis.verification_evidence_signature,
    },
    { label: "Dossier SHA-256", value: basis.dossier_sha256 },
    { label: "Catalog prior SHA-256", value: basis.catalog_prior_sha256 },
    { label: "Search plan SHA-256", value: row.search.plan_sha256 },
    { label: "Search receipts SHA-256", value: row.search_basis_sha256 },
  ];

  const summaryMetrics: MetricStripItem[] = [
    {
      label: "Prior work",
      value:
        PRIOR_STATUS_LABELS[row.prior_status] ?? formatLabel(row.prior_status),
      detail: `${evidence.orbits.length} orbits · ${evidence.signals.length} signals · ${evidence.observations.length} obs`,
    },
    {
      label: "Claim kind",
      value: CLAIM_KIND_LABELS[row.claim_kind] ?? formatLabel(row.claim_kind),
      detail:
        row.identity_status === "UNIQUE_PROBABLE"
          ? "One probable counterpart"
          : `Identity: ${formatLabel(row.identity_status)}`,
    },
    {
      label: "Novelty verdict",
      value:
        NOVELTY_STATUS_LABELS[row.novelty_status] ??
        formatLabel(row.novelty_status),
      tone:
        row.novelty_status === "SUPPORTED_WITHIN_SCOPE"
          ? "pass"
          : row.novelty_status === "UNRESOLVED"
            ? "warn"
            : "default",
    },
    {
      label: "Author review",
      value: row.release.ready_for_author_review ? "Ready" : "Blocked",
      tone: row.release.ready_for_author_review ? "pass" : "fail",
      detail: `${row.release.blockers.length} release ${row.release.blockers.length === 1 ? "blocker" : "blockers"}`,
    },
  ];

  return (
    <div className="space-y-8">
      <MetricStrip items={summaryMetrics} bordered="bottom" columns={4} />

      <section className="space-y-3">
        <p className="max-w-3xl text-sm leading-6 text-[var(--ink-secondary)]">
          {row.novelty_detail}
        </p>

        <Callout
          tone={row.release.ready_for_author_review ? "pass" : "warn"}
          title={
            row.release.ready_for_author_review
              ? "Ready for author review"
              : "Author review blocked"
          }
          actions={
            <>
              <ButtonLink
                href={`/verification#${row.source_id}`}
                size="sm"
                variant="secondary"
              >
                View source verification
              </ButtonLink>
              <ButtonLink
                href={`/star/${row.source_id}`}
                size="sm"
                variant="secondary"
              >
                Open orbit dossier
              </ButtonLink>
            </>
          }
        >
          <p className="text-sm leading-6">
            Scientific draft qualification:{" "}
            <strong className="font-medium">
              {formatLabel(row.scientific_status)}
            </strong>
            .
          </p>

          {row.scientific_reasons.length > 0 ? (
            <div className="mt-2 space-y-1">
              <p className="text-xs font-medium">Scientific blockers</p>
              <ul className="list-disc space-y-1 pl-5 text-xs leading-5">
                {row.scientific_reasons.map((code) => (
                  <li key={code}>{formatScientificReason(code)}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {row.release.blockers.length > 0 ? (
            <div className="mt-2 space-y-1">
              <p className="text-xs font-medium">Release blockers</p>
              <ul className="list-disc space-y-1 pl-5 text-xs leading-5">
                {row.release.blockers.map((blocker, i) => (
                  <li key={i}>{blocker}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </Callout>
      </section>

      {/* Evidence by Dimension */}
      <section className="space-y-4 border-t border-[var(--border-default)] pt-6">
        <SectionHeader
          as="h2"
          title="Evidence by dimension"
          description={`Project rubric: ${scoreScope} A zero for novelty can indicate a previously reported orbit.`}
        />
        <dl className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)]">
          {row.dimensions.map((d) => (
            <div
              key={d.id}
              className="grid gap-2 py-3.5 text-sm sm:grid-cols-[1fr_3fr]"
            >
              <dt className="flex items-baseline justify-between gap-3 sm:block">
                <span className="font-medium text-[var(--ink-primary)]">
                  {d.label}
                </span>
                <span className="block text-xs text-[var(--ink-muted)] tnum sm:mt-1">
                  {d.score === null ? "Unknown" : `${d.score} / ${d.maximum}`}
                </span>
              </dt>
              <dd className="space-y-1.5 text-sm leading-6 text-[var(--ink-secondary)]">
                {d.evidence.map(
                  (e, i) =>
                    e !== row.novelty_detail && (
                      <p key={i} className="text-[var(--ink-primary)]">
                        {e}
                      </p>
                    )
                )}
                {d.limitations.map((l, i) => (
                  <p key={i} className="text-xs leading-5 text-[var(--ink-muted)]">
                    Limit: {l}
                  </p>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <PriorRecords row={row} />

      <SearchEvidence search={row.search} />

      {/* Venue Scope */}
      <section className="space-y-4 border-t border-[var(--border-default)] pt-6">
        <SectionHeader
          as="h2"
          title={`${row.venue.name} venue scope`}
          description={row.venue.scope}
          actions={
            <Badge tone={statusTone(row.venue.status)}>
              {formatLabel(row.venue.status)}
            </Badge>
          }
        />
        <ul className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)] text-sm">
          {row.venue.requirements.map((r) => (
            <li key={r.name} className="space-y-1 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={r.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)]"
                >
                  <span>{r.name}</span>
                  <ExternalLink
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0"
                  />
                </a>
                <Badge tone={statusTone(r.status)}>
                  {formatLabel(r.status)}
                </Badge>
              </div>
              <p className="max-w-3xl text-xs leading-5 text-[var(--ink-secondary)]">
                {r.detail}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {/* Citations & Provenance Digests */}
      <section className="space-y-4 border-t border-[var(--border-default)] pt-6">
        <SectionHeader
          as="h2"
          title="Sources and provenance digests"
          description="External references checked during this audit alongside SHA-256 digests linking the review to local fit and search snapshots."
        />

        {row.citations.length > 0 ? (
          <ul className="space-y-2 text-sm">
            {row.citations.map((c) => (
              <li key={c.id}>
                <a
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)]"
                >
                  <span>{c.title}</span>
                  <ExternalLink
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0"
                  />
                </a>
              </li>
            ))}
          </ul>
        ) : null}

        <dl className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)] text-xs">
          {provenanceDigests.map(({ label, value }) => (
            <div
              key={label}
              className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
            >
              <dt className="shrink-0 font-medium text-[var(--ink-secondary)]">
                {label}
              </dt>
              <dd className="flex min-w-0 items-center gap-2 sm:justify-end">
                {value ? (
                  <>
                    <code className="font-code break-all text-[11px] text-[var(--ink-primary)]">
                      {value}
                    </code>
                    <CopyButton
                      text={value}
                      ariaLabel={`Copy ${label}`}
                      iconOnly
                      size="sm"
                      variant="ghost"
                    />
                  </>
                ) : (
                  <span className="text-[var(--ink-muted)]">Unavailable</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

export default async function ScholarlyPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsRecord>;
}) {
  const resolvedSearchParams = await searchParams;
  const sid = resolvedSearchParams.source_id;
  const state = readScholarly();

  if (state.status !== "current") {
    return (
      <div className="space-y-6">
        <Breadcrumbs
          items={[
            { label: "Catalog", href: "/catalog" },
            { label: "Scholarly review" },
          ]}
        />
        <SectionHeader as="h1" title="Scholarly review" />
        <EmptyState
          tone={state.status === "invalid" ? "error" : "unavailable"}
          title={`${formatLabel(state.status)} review snapshot`}
          description={`${state.reason} Author review readiness is unavailable.`}
          codeDetail="results/scholarly-review.json"
          action={
            <ButtonLink href="/verification" size="sm" variant="secondary">
              View scientific verification
            </ButtonLink>
          }
        />
      </div>
    );
  }

  const { report } = state;
  const { summary, rows } = report;

  const isMultiSourceParam = Array.isArray(sid);
  const singleSourceId =
    typeof sid === "string" && sid.trim().length > 0 ? sid.trim() : null;
  const selectedIdx = singleSourceId
    ? rows.findIndex((r) => r.source_id === singleSourceId)
    : -1;
  const selected = selectedIdx >= 0 ? rows[selectedIdx] : null;
  const prevReview = selectedIdx > 0 ? rows[selectedIdx - 1] : null;
  const nextReview =
    selectedIdx >= 0 && selectedIdx < rows.length - 1
      ? rows[selectedIdx + 1]
      : null;

  const overviewRows: ScholarlyOverviewRow[] =
    !isMultiSourceParam && !singleSourceId
      ? rows.map((row) => ({
          source_id: row.source_id,
          designation: row.designation,
          prior_status: row.prior_status,
          novelty_status: row.novelty_status,
          claim_kind: row.claim_kind,
          search_coverage_status: row.search.coverage_status,
          scientific_status: row.scientific_status,
          ready_for_author_review: row.release.ready_for_author_review,
          blocker_count: row.release.blockers.length,
          orbit_count: row.prior_evidence.orbits.length,
          hit_count: row.search.hits.length,
        }))
      : [];

  const initialFilters =
    !isMultiSourceParam && !singleSourceId
      ? parseScholarlyFilters(
          searchParamsRecordToUrlParams(resolvedSearchParams),
          {
            validPriors: [
              "ALL",
              ...Array.from(new Set(overviewRows.map((r) => r.prior_status))),
            ],
            validNovelties: [
              "ALL",
              ...Array.from(new Set(overviewRows.map((r) => r.novelty_status))),
            ],
            validClaims: [
              "ALL",
              ...Array.from(new Set(overviewRows.map((r) => r.claim_kind))),
            ],
          }
        )
      : undefined;

  const overviewMetrics: MetricStripItem[] = [
    {
      label: "Screened",
      value: summary.screened,
      detail: "Total screened Gaia DR4 targets",
    },
    {
      label: "Audited candidates",
      value: summary.candidates,
      detail: `${summary.scientifically_qualified} scientifically qualified`,
    },
    {
      label: "Known orbit",
      value: summary.known_orbit,
      detail: "Matched in checked Gaia orbit tables",
    },
    {
      label: "Ready for author review",
      value: summary.ready_for_author_review,
      tone: summary.ready_for_author_review > 0 ? "pass" : "default",
      detail: `${summary.candidates - summary.ready_for_author_review} blocked`,
    },
  ];

  return (
    <div className="space-y-8 [overflow-wrap:anywhere]">
      <Breadcrumbs
        items={
          selected
            ? [
                { label: "Catalog", href: "/catalog" },
                { label: "Scholarly review", href: "/scholarly" },
                { label: selected.source_id, code: true },
              ]
            : [
                { label: "Catalog", href: "/catalog" },
                { label: "Scholarly review" },
              ]
        }
      />

      <SectionHeader
        as="h1"
        title={
          selected ? (
            <>
              {selected.designation ? `${selected.designation} · ` : ""}Gaia DR4{" "}
              <code className="font-code font-semibold">
                {selected.source_id}
              </code>
            </>
          ) : (
            "Scholarly review"
          )
        }
        description={report.scope}
        actions={
          selected ? (
            <>
              <CopyButton
                text={selected.source_id}
                label="Copy source ID"
                copiedLabel="Copied source ID"
                ariaLabel={`Copy Gaia DR4 source ID ${selected.source_id}`}
                size="sm"
                variant="secondary"
              />
              <ButtonLink
                href={`/star/${selected.source_id}`}
                size="sm"
                variant="secondary"
              >
                Orbit dossier
              </ButtonLink>
              <ButtonLink href="/scholarly" size="sm" variant="secondary">
                All reviews
              </ButtonLink>
            </>
          ) : (
            <>
              <ButtonLink
                href="/publications/companion-prior-work-audit"
                size="sm"
                variant="secondary"
              >
                Prior-work companion report
              </ButtonLink>
              <ButtonLink
                href="/api/paper-bundle/pdfs/stjarna-prior-work.pdf?inline=1"
                target="_blank"
                rel="noopener noreferrer"
                external
                size="sm"
                variant="secondary"
              >
                <span>stjarna-prior-work.pdf</span>
                <ExternalLink
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-[var(--ink-muted)]"
                />
              </ButtonLink>
            </>
          )
        }
        meta={
          selected ? (
            <>
              <Link href="/verification" className="editorial-link">
                Scientific verification
              </Link>
              <Link
                href="/publications/companion-prior-work-audit"
                className="editorial-link"
              >
                Prior-work companion report
              </Link>
              <a
                href="/api/paper-bundle/pdfs/stjarna-prior-work.pdf?inline=1"
                target="_blank"
                rel="noopener noreferrer"
                className="editorial-link inline-flex items-center gap-1"
              >
                <span>stjarna-prior-work.pdf</span>
                <ExternalLink
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="h-3 w-3"
                />
              </a>
            </>
          ) : (
            <Link href="/verification" className="editorial-link">
              Scientific verification
            </Link>
          )
        }
      />

      {!isMultiSourceParam && !singleSourceId ? (
        <>
          <MetricStrip items={overviewMetrics} bordered="bottom" columns={4} />

          <Callout tone="neutral" title="Prior-work audit scope">
            Of {summary.screened} screened sources, {summary.candidates} passed
            primary screening: {summary.known_orbit} match a previously reported
            orbit in checked Gaia DR4/DR3 tables,{" "}
            {summary.scientifically_qualified} qualify for a research draft, and{" "}
            {summary.ready_for_author_review} are ready for author review.
            Missing catalog matches or empty searches do not establish novelty.
          </Callout>

          <ScholarlyExplorer
            rows={overviewRows}
            initialFilters={initialFilters}
          />
        </>
      ) : isMultiSourceParam ? (
        <EmptyState
          tone="error"
          title="Multiple source IDs requested"
          description="Specify a single Gaia DR4 source_id query parameter to inspect one candidate review."
          action={
            <ButtonLink href="/scholarly" size="sm" variant="secondary">
              Back to all source reviews
            </ButtonLink>
          }
        />
      ) : selected ? (
        <>
          <Detail row={selected} scoreScope={report.policy.score_scope} />

          <nav
            aria-label="Adjacent scholarly reviews"
            className="no-print grid grid-cols-1 gap-4 border-t border-[var(--border-default)] pt-6 sm:grid-cols-3 sm:items-center"
          >
            <div>
              {prevReview ? (
                <Link
                  href={`/scholarly?source_id=${prevReview.source_id}`}
                  className="group block space-y-1 text-left"
                >
                  <span className="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)]">
                    <ArrowLeft
                      strokeWidth={1.6}
                      aria-hidden="true"
                      className="h-3.5 w-3.5"
                    />
                    <span>Previous reviewed source</span>
                  </span>
                  <span className="block text-sm font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 group-hover:text-[var(--accent-hover)]">
                    {prevReview.designation
                      ? `${prevReview.designation} · `
                      : ""}
                    <code className="font-code text-xs">
                      {prevReview.source_id}
                    </code>
                  </span>
                </Link>
              ) : (
                <Link
                  href="/scholarly"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)]"
                >
                  <ArrowLeft
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className="h-3.5 w-3.5"
                  />
                  <span>Back to all reviews</span>
                </Link>
              )}
            </div>

            <div className="text-left text-xs text-[var(--ink-muted)] tnum sm:text-center">
              <div>
                Review {selectedIdx + 1} of {rows.length}
              </div>
              <div>
                <Link
                  href="/scholarly"
                  className="editorial-link text-[var(--ink-secondary)]"
                >
                  All scholarly reviews
                </Link>
              </div>
            </div>

            <div className="sm:text-right">
              {nextReview ? (
                <Link
                  href={`/scholarly?source_id=${nextReview.source_id}`}
                  className="group inline-block space-y-1 sm:text-right"
                >
                  <span className="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)] sm:justify-end">
                    <span>Next reviewed source</span>
                    <ArrowRight
                      strokeWidth={1.6}
                      aria-hidden="true"
                      className="h-3.5 w-3.5"
                    />
                  </span>
                  <span className="block text-sm font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 group-hover:text-[var(--accent-hover)]">
                    {nextReview.designation
                      ? `${nextReview.designation} · `
                      : ""}
                    <code className="font-code text-xs">
                      {nextReview.source_id}
                    </code>
                  </span>
                </Link>
              ) : (
                <Link
                  href="/scholarly"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 hover:text-[var(--accent-hover)]"
                >
                  <span>All reviewed sources</span>
                  <ArrowRight
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className="h-3.5 w-3.5"
                  />
                </Link>
              )}
            </div>
          </nav>
        </>
      ) : (
        <EmptyState
          tone="empty"
          title="No candidate review matches this source ID"
          description="Only candidates passing primary screening receive a scholarly prior-work audit in this snapshot."
          codeDetail={singleSourceId ?? undefined}
          action={
            <ButtonLink href="/scholarly" size="sm" variant="secondary">
              Back to all source reviews
            </ButtonLink>
          }
        />
      )}

      <footer className="space-y-1.5 border-t border-[var(--border-default)] pt-4 text-xs leading-5 text-[var(--ink-muted)] tnum">
        <p>
          {report.author.name} · {report.author.affiliation}
        </p>
        <p>
          Reviewed {report.generated_at} · Expires {report.expires_at}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span>
            {report.policy.version} ·{" "}
            <code className="font-code break-all text-[var(--ink-secondary)]">
              {report.policy.sha256}
            </code>
          </span>
          <CopyButton
            text={report.policy.sha256}
            label="Copy policy SHA-256"
            copiedLabel="Copied policy SHA-256"
            size="sm"
            variant="ghost"
            className="no-print"
          />
        </div>
      </footer>
    </div>
  );
}
