import Link from "next/link";
import { listResearchDocuments } from "@/lib/documents";
import { PapersBrowser } from "@/components/PapersBrowser";

export const dynamic = "force-dynamic";

export default function PapersIndexPage() {
  const documents = listResearchDocuments();
  const draftCount = documents.filter((d) => d.category === "draft").length;
  const runCount = documents.filter((d) => d.category === "run").length;
  const strategyCount = documents.filter(
    (d) => d.category === "strategy"
  ).length;

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-3 border-b border-zinc-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
            Papers and reports
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-zinc-600">
            Read generated research drafts, dated discovery run dossiers,
            calibration reports, and engineering standards directly from the
            repository.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-500 tnum">
          <span>
            <strong className="font-semibold text-zinc-900">{draftCount}</strong>{" "}
            drafts
          </span>
          <span>
            <strong className="font-semibold text-zinc-900">{runCount}</strong>{" "}
            reports
          </span>
          <span>
            <strong className="font-semibold text-zinc-900">
              {strategyCount}
            </strong>{" "}
            strategy notes
          </span>
          <Link
            href="/paper"
            className="font-medium text-blue-700 hover:underline"
          >
            Manuscript view
          </Link>
        </div>
      </header>

      <PapersBrowser documents={documents} />
    </div>
  );
}
