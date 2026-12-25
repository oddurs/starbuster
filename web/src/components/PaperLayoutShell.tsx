"use client";

import { useState } from "react";
import { Download, MoveHorizontal, Printer, WrapText } from "lucide-react";

interface PaperLayoutShellProps {
  children: React.ReactNode;
}

export function PaperLayoutShell({ children }: PaperLayoutShellProps) {
  const [wideCode, setWideCode] = useState(false);

  return (
    <div className="space-y-6">
      {/* Toolbar (hidden in print) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4">
        <div
          role="group"
          aria-label="Source line layout"
          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 p-0.5"
        >
          <button
            type="button"
            aria-pressed={!wideCode}
            onClick={() => setWideCode(false)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              !wideCode
                ? "border border-[var(--border-strong)] bg-white text-zinc-950"
                : "border border-transparent text-zinc-600 hover:text-zinc-950"
            }`}
          >
            <WrapText aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Wrapped lines</span>
          </button>
          <button
            type="button"
            aria-pressed={wideCode}
            onClick={() => setWideCode(true)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              wideCode
                ? "border border-[var(--border-strong)] bg-white text-zinc-950"
                : "border border-transparent text-zinc-600 hover:text-zinc-950"
            }`}
          >
            <MoveHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Wide code</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
          >
            <Printer aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Print or save PDF</span>
          </button>

          <a
            href="/api/export/rnaas"
            download="manuscript_rnaas.tex"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <Download
              aria-hidden="true"
              className="h-3.5 w-3.5 text-[var(--ink-muted)]"
            />
            <span className="font-code text-[11px]">.tex</span>
          </a>

          <a
            href="/api/export/bibtex"
            download="starbuster_references.bib"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <Download
              aria-hidden="true"
              className="h-3.5 w-3.5 text-[var(--ink-muted)]"
            />
            <span className="font-code text-[11px]">.bib</span>
          </a>

          <a
            href="/api/export/publishable-ecsv"
            download="catalog_publishable.ecsv"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <Download
              aria-hidden="true"
              className="h-3.5 w-3.5 text-[var(--ink-muted)]"
            />
            <span>ECSV</span>
          </a>
        </div>
      </div>

      {/* Document Sheet */}
      <article
        data-layout={wideCode ? "wide-code" : "wrapped"}
        className={`paper-sheet mx-auto rounded-md border border-zinc-200 bg-white px-5 py-6 text-zinc-900 sm:px-8 sm:py-8 ${
          wideCode
            ? "max-w-none [&_pre]:overflow-x-auto [&_pre]:whitespace-pre"
            : "max-w-4xl [&_pre]:whitespace-pre-wrap [&_pre]:break-words"
        }`}
      >
        {children}
      </article>
    </div>
  );
}
