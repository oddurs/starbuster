"use client";

import { useState } from "react";
import { Columns2, Download, Printer, Rows2 } from "lucide-react";

interface PaperLayoutShellProps {
  children: React.ReactNode;
}

export function PaperLayoutShell({ children }: PaperLayoutShellProps) {
  const [twoColumn, setTwoColumn] = useState(false);

  return (
    <div className="space-y-6">
      {/* Toolbar (hidden in print) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4">
        <div
          role="group"
          aria-label="Column layout"
          className="hidden items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 p-0.5 lg:inline-flex"
        >
          <button
            type="button"
            onClick={() => setTwoColumn(false)}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              !twoColumn
                ? "bg-white text-zinc-950 shadow-2xs"
                : "text-zinc-600 hover:text-zinc-950"
            }`}
          >
            <Rows2 className="h-3.5 w-3.5" />
            <span>Single column</span>
          </button>
          <button
            type="button"
            onClick={() => setTwoColumn(true)}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              twoColumn
                ? "bg-white text-zinc-950 shadow-2xs"
                : "text-zinc-600 hover:text-zinc-950"
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
            <span>Two column</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print or save PDF</span>
          </button>

          <a
            href="/api/export/rnaas"
            download="manuscript_rnaas.tex"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <Download className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            <span className="font-code text-[11px]">.tex</span>
          </a>

          <a
            href="/api/export/bibtex"
            download="stjarna_references.bib"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <Download className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            <span className="font-code text-[11px]">.bib</span>
          </a>

          <a
            href="/api/export/publishable-ecsv"
            download="catalog_publishable.ecsv"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <Download className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            <span>ECSV</span>
          </a>
        </div>
      </div>

      {/* Document Sheet */}
      <article
        className={`paper-sheet mx-auto max-w-4xl rounded-md border border-zinc-200 bg-white px-6 py-8 text-zinc-900 sm:px-10 sm:py-10 ${
          twoColumn ? "lg:[&_.paper-prose-columns]:columns-2 lg:[&_.paper-prose-columns]:gap-8" : ""
        }`}
      >
        {children}
      </article>
    </div>
  );
}
