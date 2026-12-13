"use client";

import { useState } from "react";
import { Check, Copy, Download, FileCode2 } from "lucide-react";

type CopyKey = "bibtex" | "latex" | null;

export function ExportBar() {
  const [copied, setCopied] = useState<CopyKey>(null);
  const [busy, setBusy] = useState<CopyKey>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const copyExport = async (format: "bibtex" | "latex") => {
    setBusy(format);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/export/${format}?inline=1`, {
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      setCopied(format);
      window.setTimeout(() => {
        setCopied((prev) => (prev === format ? null : prev));
      }, 2200);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : `Failed to copy ${format}`
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-label="Catalog exports and citations"
      className="flex flex-col gap-3 border-y border-zinc-200 py-4 lg:flex-row lg:items-center lg:justify-between"
    >
      <div>
        <h2 className="text-sm font-semibold text-zinc-950">
          Exports and citations
        </h2>
        <p className="text-xs text-zinc-500">
          Machine-readable tables and BibTeX generated from the current catalog.
          {errorMsg ? (
            <span className="ml-2 text-red-700">Error: {errorMsg}</span>
          ) : null}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => copyExport("bibtex")}
          disabled={busy === "bibtex"}
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-60"
        >
          {copied === "bibtex" ? (
            <Check className="h-3.5 w-3.5 text-emerald-700" />
          ) : (
            <Copy className="h-3.5 w-3.5 text-zinc-400" />
          )}
          <span>{copied === "bibtex" ? "BibTeX copied" : "Copy BibTeX"}</span>
        </button>

        <button
          type="button"
          onClick={() => copyExport("latex")}
          disabled={busy === "latex"}
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-60"
        >
          {copied === "latex" ? (
            <Check className="h-3.5 w-3.5 text-emerald-700" />
          ) : (
            <FileCode2 className="h-3.5 w-3.5 text-zinc-400" />
          )}
          <span>
            {copied === "latex" ? "AASTeX copied" : "Copy AASTeX table"}
          </span>
        </button>

        <a
          href="/api/export/ecsv"
          download="starnoodle_discoveries.ecsv"
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
        >
          <Download className="h-3.5 w-3.5 text-zinc-400" />
          <span>ECSV</span>
        </a>

        <a
          href="/api/export/votable"
          download="starnoodle_discoveries.vot"
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
        >
          <Download className="h-3.5 w-3.5 text-zinc-400" />
          <span>VOTable</span>
        </a>

        <a
          href="/api/export/provenance"
          download="starnoodle_provenance.json"
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
        >
          <Download className="h-3.5 w-3.5 text-zinc-400" />
          <span>Provenance JSON</span>
        </a>
      </div>
    </section>
  );
}
