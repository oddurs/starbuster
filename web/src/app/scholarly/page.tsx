import Link from "next/link";
import { EmptyState, SectionHeader } from "@/components/ui";
import { readScholarly, type Review } from "@/lib/scholarly";

export const dynamic = "force-dynamic";

const prior: Record<string, string> = {
  KNOWN_ORBIT: "Known orbit",
  PRIOR_SIGNAL: "Prior signal",
  PRIOR_OBSERVATION: "Prior observation",
  NO_MATCH_IN_SCOPE: "No match in scope",
  UNASSESSED: "Unassessed",
};
const claims: Record<string, string> = {
  recovery: "Known-system recovery",
  measurement_extension: "Potential measurement extension",
  new_orbit: "Proposed orbit",
  new_companion: "Proposed companion",
  reanalysis: "Reanalysis",
};
const novelty: Record<string, string> = {
  PRIOR_ORBIT_FOUND: "Prior orbit found",
  PRIOR_SIGNAL_FOUND: "Prior signal found",
  UNRESOLVED: "Unresolved",
  SUPPORTED_WITHIN_SCOPE: "Supported within the reviewed scope",
};
const link = "font-medium text-blue-700 hover:underline";
const section = "space-y-3 border-t border-zinc-200 pt-5";
const heading = "text-base font-semibold text-zinc-950";
const note = "text-sm leading-6 text-zinc-600";
const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase().replaceAll("_", " ");

function Sources({ rows }: { rows: Review[] }) {
  return (
    <section className={section}>
      <h2 className={heading}>Source reviews</h2>
      <div className="hidden grid-cols-[1.3fr_1fr_1fr_1fr] gap-3 text-xs text-zinc-500 md:grid">
        <span>Gaia DR4 source</span><span>Prior work</span><span>Search coverage</span><span>Author review</span>
      </div>
      <div className="divide-y divide-zinc-200 border-y border-zinc-200">
        {rows.map((row) => (
          <Link key={row.source_id} href={`/scholarly?source_id=${row.source_id}`}
            className="group grid grid-cols-2 gap-x-3 gap-y-1 py-3 text-xs text-zinc-700 hover:bg-zinc-50 md:grid-cols-[1.3fr_1fr_1fr_1fr]">
            <span className="col-span-2 text-sm font-medium text-blue-700 group-hover:underline md:col-span-1">
              <span className="tnum">{row.source_id}</span>
              {row.designation && <span className="ml-2 text-xs text-zinc-500 md:ml-0 md:block">{row.designation}</span>}
            </span>
            <span>{prior[row.prior_status]}</span>
            <span><span className="md:hidden">Search · </span>{label(row.search.coverage_status)}</span>
            <span className="col-span-2 md:col-span-1">
              <span className="md:hidden">Author review · </span>
              {row.release.ready_for_author_review ? "Ready" : `Blocked (${row.release.blockers.length})`}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function SearchEvidence({ search }: { search: Review["search"] }) {
  const required = search.queries.filter((q) => q.required);
  const truncated = search.queries.filter((q) => q.truncated).length;
  const errors = search.queries.filter((q) => ["ERROR", "MALFORMED"].includes(q.status)).length;
  const associated = search.hits.filter((h) => h.identity_evidence.status !== "NONE");
  const background = search.hits.filter((h) => h.identity_evidence.status === "NONE");
  return (
    <section className={section}>
      <h2 className={heading}>Literature search</h2>
      <p className={note}>
        Required retrieval is {search.retrieval_status.toLowerCase()}. Coverage is {search.coverage_status.toLowerCase()}.
        {" "}{required.filter((q) => q.status === "COMPLETE").length} of {required.length} required queries are complete.
        {" "}Across all queries, {truncated} were truncated and {errors} returned errors. {search.coverage_scope}
      </p>
      <details>
        <summary className={`cursor-pointer text-sm ${link}`}>Query log ({search.queries.length})</summary>
        <ul className="mt-2 divide-y divide-zinc-200 text-xs">
          {search.queries.map((q) => (
            <li key={q.query_sha256} className="space-y-1 py-3">
              <p className="font-medium text-zinc-900">{q.provider} · {q.scope} · {q.required ? "Required" : "Optional"}</p>
              <code className="block break-all">{q.query}</code>
              <p>{label(q.status)}{q.error && ` · ${q.error}`}
                {q.total !== null && ` · ${q.returned} of ${q.total} records returned`}
                {q.truncated && q.status !== "TRUNCATED" && " · Truncated"}
                {q.retrieved_utc && ` · ${q.retrieved_utc}`}</p>
            </li>
          ))}
        </ul>
      </details>
      <p className={note}>A metadata match needs identity review. An empty result cannot establish novelty.</p>
      {[associated, background].map((hits, i) => (
        <details key={i} open={i === 0 && hits.length > 0}>
          <summary className={`cursor-pointer text-sm ${link}`}>
            {i === 0 ? "Possible source matches" : "Other search results"} ({hits.length})
          </summary>
          <ul className="mt-2 space-y-2 text-sm">
            {hits.map((hit, index) => (
              <li key={index}>
                <a href={hit.url} className={link}>{hit.title}</a>
                <p className="text-xs text-zinc-600">
                  {label(hit.identity_evidence.status)} {hit.identity_evidence.matched.join(", ")}
                  {" · "}{[...new Set(hit.provenance.map((p) => p.provider))].join(", ")}
                </p>
              </li>
            ))}
          </ul>
        </details>
      ))}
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
  return (
    <section className={section}>
      <h2 className={heading}>Prior records</h2>
      <p className={note}>
        Catalog coverage · {label(row.prior_evidence.catalog_coverage)}.
        {row.prior_evidence.catalog_coverage !== "COMPLETE" &&
          " Earlier reports may be retained when the current search lacks coverage."}
      </p>
      {groups.every((g) => !g.entries.length) && (
        <p className={note}>No prior records are attached. Work outside the reviewed catalogs may exist.</p>
      )}
      <ul className="divide-y divide-zinc-200 text-sm">
        {groups.flatMap(({ name, entries }) => entries.map((r, i) => {
          const ref = row.citations.find((c) => c.id === r.reference_id);
          return (
            <li key={`${name}-${i}`} className="space-y-1 py-2">
              <p className="font-medium">{[name, r.solution_type, r.quantity, r.identifier, r.epoch].filter(Boolean).join(" · ")}</p>
              {r.table && <p className="text-xs text-zinc-600"><code className="font-code">{r.table}</code> · {r.source_id}</p>}
              {r.reference_id && (ref ? <a className={link} href={ref.url}>{ref.title}</a> : <p>Reference · {r.reference_id}</p>)}
              {r.period_days !== undefined && <p className="tnum">Period {Number(r.period_days.toPrecision(8))}
                {r.period_error_days != null && ` ± ${Number(r.period_error_days.toPrecision(3))}`} days</p>}
              {r.approx_period_days !== undefined && <p>Approximate period {r.approx_period_days} days</p>}
              {r.delta_rv_kms !== undefined && <p>Velocity difference {r.delta_rv_kms} km/s</p>}
              {r.interpretation && <p className={note}>{r.interpretation}</p>}
            </li>
          );
        }))}
      </ul>
    </section>
  );
}

function Detail({ row, scoreScope }: { row: Review; scoreScope: string }) {
  const basis = row.evidence_basis;
  const evidence = row.prior_evidence;
  return (
    <>
      <section className="space-y-2">
        <h2 className={heading}>{claims[row.claim_kind]}</h2>
        <p className={note}>{prior[row.prior_status]} · {row.identity_status === "UNIQUE_PROBABLE" ? "One probable counterpart" : `Identity · ${label(row.identity_status)}`} · Novelty · {novelty[row.novelty_status]}</p>
        <p className={note}>{row.novelty_detail}</p>
        <p className="text-xs text-zinc-600">Orbital solutions · {evidence.orbits.length} / Signals · {evidence.signals.length} / Observations · {evidence.observations.length}</p>
      </section>
      <section className={section}>
        <h2 className={heading}>{row.release.ready_for_author_review ? "Ready for author review" : "Author review blocked"}</h2>
        <p className={note}>Scientific draft qualification · {label(row.scientific_status)}</p>
        {row.scientific_reasons.length > 0 && (
          <p className="text-xs leading-5 text-zinc-600">Scientific blockers · {row.scientific_reasons.join(", ")}</p>
        )}
        <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-800">
          {row.release.blockers.map((blocker, i) => <li key={i}>{blocker}</li>)}
        </ul>
        <Link className={`inline-block text-sm ${link}`} href={`/verification#${row.source_id}`}>View source verification</Link>
      </section>
      <section className={section}>
        <h2 className={heading}>Evidence by dimension</h2>
        <p className={note}>
          Project rubric · {scoreScope} A zero for novelty can indicate a previously reported orbit.
        </p>
        <dl className="divide-y divide-zinc-200">
          {row.dimensions.map((d) => (
            <div key={d.id} className="grid gap-2 py-3 text-sm sm:grid-cols-[1fr_3fr]">
              <dt className="flex justify-between gap-3 font-medium sm:block">
                {d.label}<span className="block text-zinc-600 tnum">{d.score === null ? "Unknown" : `${d.score} / 4`}</span>
              </dt>
              <dd className="space-y-1 text-zinc-700">
                {d.evidence.map((e, i) => e !== row.novelty_detail && <p key={i}>{e}</p>)}
                {d.limitations.map((l, i) => <p className="text-zinc-600" key={i}>Limit · {l}</p>)}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <PriorRecords row={row} />
      <SearchEvidence search={row.search} />
      <section className={section}>
        <h2 className={heading}>RNAAS scope · {label(row.venue.status)}</h2>
        <p className={note}>{row.venue.scope}</p>
        <ul className="space-y-3 text-sm">
          {row.venue.requirements.map((r) => (
            <li key={r.name}><a href={r.source_url} className={link}>{r.name}</a> · {label(r.status)}
              <p className={note}>{r.detail}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className={section}>
        <h2 className={heading}>Sources and evidence</h2>
        <ul className="space-y-2 text-sm">
          {row.citations.map((c) => <li key={c.id}><a href={c.url} className={link}>{c.title}</a></li>)}
        </ul>
        <dl className="space-y-2 text-xs text-zinc-600">
          {Object.entries({ "Fit SHA-256": basis.fit_result_sha256, "Verification evidence": basis.verification_evidence_signature,
            "Dossier SHA-256": basis.dossier_sha256, "Catalog prior SHA-256": basis.catalog_prior_sha256, "Search plan SHA-256": row.search.plan_sha256, "Search receipts SHA-256": row.search_basis_sha256 }).map(([name, value]) => (
            <div key={name}><dt>{name}</dt><dd className="break-all font-code">{value ?? "Unavailable"}</dd></div>
          ))}
        </dl>
      </section>
    </>
  );
}

export default async function ScholarlyPage({
  searchParams,
}: {
  searchParams: Promise<{ source_id?: string | string[] }>;
}) {
  const { source_id: sid } = await searchParams;
  const state = readScholarly();
  if (state.status !== "current") {
    return (
      <div className="space-y-6">
        <SectionHeader as="h1" title="Scholarly review" />
        <EmptyState
          tone={state.status === "invalid" ? "error" : "unavailable"}
          title={`${label(state.status)} review snapshot`}
          description={`${state.reason} Author review readiness is unavailable.`}
          codeDetail="results/scholarly-review.json"
          action={<Link href="/verification" className={`text-sm ${link}`}>View scientific verification</Link>}
        />
      </div>
    );
  }

  const { report } = state;
  const { summary, rows } = report;
  const selected = rows.find((r) => r.source_id === sid);
  return (
    <div className="space-y-6 [overflow-wrap:anywhere]">
      <SectionHeader
        as="h1"
        title={selected ? `Gaia DR4 ${selected.source_id}` : "Scholarly review"}
        description={report.scope}
        meta={
          <>
            {sid !== undefined && <Link className="editorial-link" href="/scholarly">All source reviews</Link>}
            {selected && (
              <Link className="editorial-link" href={`/star/${selected.source_id}`}>
                View {selected.designation ?? "source"} orbit and observations
              </Link>
            )}
            <Link className="editorial-link" href="/verification">Scientific verification</Link>
          </>
        }
      />
      {sid === undefined ? (
        <>
          <p className="max-w-3xl text-sm leading-6 text-zinc-800 tnum">
            Of {summary.screened} screened sources, {summary.candidates} passed primary screening.
            {" "}{summary.known_orbit} have a known orbit. {summary.scientifically_qualified} qualify for a research draft
            and {summary.ready_for_author_review} are ready for author review.
          </p>
          <Sources rows={rows} />
        </>
      ) : selected ? (
        <Detail row={selected} scoreScope={report.policy.score_scope} />
      ) : (
        <p role="alert" className={note}>No candidate review matches this source ID.</p>
      )}
      <footer className="space-y-1 border-t border-zinc-200 pt-4 text-xs leading-5 text-zinc-500">
        <p>{report.author.name} · {report.author.affiliation}</p>
        <p>Reviewed {report.generated_at} · Expires {report.expires_at}</p>
        <p>{report.policy.version} · <code className="font-code">{report.policy.sha256}</code></p>
      </footer>
    </div>
  );
}
