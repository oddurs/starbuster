import Link from "next/link";
import { buildArchitectureSnapshot } from "@/lib/architecture";
import { ArchitectureObserver } from "@/components/ArchitectureObserver";

export const dynamic = "force-dynamic";

export default function ArchitecturePage() {
  const snapshot = buildArchitectureSnapshot();

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-3 border-b border-zinc-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
            Architecture and engines
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-zinc-600">
            Live inspection of Stjarna&apos;s discovery pipeline, solver models,
            ten-pillar verification distributions, qualification gate, and
            Python module inventory.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-500 tnum">
          <span>
            <strong className="font-semibold text-zinc-900">
              {snapshot.totalModules}
            </strong>{" "}
            modules
          </span>
          <span>
            <strong className="font-semibold text-zinc-900">
              {snapshot.totalLines.toLocaleString()}
            </strong>{" "}
            lines
          </span>
          <Link
            href="/methods"
            className="font-medium text-blue-700 hover:underline"
          >
            Calibration benchmarks
          </Link>
        </div>
      </header>

      <ArchitectureObserver snapshot={snapshot} />
    </div>
  );
}
