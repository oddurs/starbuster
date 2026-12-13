"use client";

import { useState } from "react";
import { Check, Copy, Download, FileCode2 } from "lucide-react";

type CopyKey = "rnaas" | "bibtex" | "zenodo" | null;

export function SubmissionActions() {
  const [copied, setCopied] = useState<CopyKey>(null);
  const [busy, setBusy] = useState<CopyKey>(null);

  const copyArtifact = async (format: "rnaas" | "bibtex" | "zenodo") => {
    setBusy(format);
    try {
      const res = await fetch(`/api/export/${format}?inline=1`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      setCopied(format);
      window.setTimeout(() => {
        setCopied((prev) => (prev === format ? null : prev));
      }, 2200);
    } catch {
      // Clipboard unavailable in restricted context
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => copyArtifact("rnaas")}
        disabled={busy === "rnaas"}
        className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
      >
        {copied === "rnaas" ? (
          <Check className="h-3.5 w-3.5" />
        ) : (
          <FileCode2 className="h-3.5 w-3.5" />
        )}
        <span>
          {copied === "rnaas" ? "RNAAS LaTeX copied" : "Copy RNAAS LaTeX"}
        </span>
      </button>

      <button
        type="button"
        onClick={() => copyArtifact("bibtex")}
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

      <a
        href="/api/export/rnaas"
        download="manuscript_rnaas.tex"
        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
      >
        <Download className="h-3.5 w-3.5 text-zinc-400" />
        <span className="font-code text-[11px]">manuscript_rnaas.tex</span>
      </a>

      <a
        href="/api/export/publishable-ecsv"
        download="catalog_publishable.ecsv"
        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
      >
        <Download className="h-3.5 w-3.5 text-zinc-400" />
        <span>Publishable ECSV</span>
      </a>

      <a
        href="/api/export/publishable-votable"
        download="catalog_publishable.vot"
        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
      >
        <Download className="h-3.5 w-3.5 text-zinc-400" />
        <span>Publishable VOTable</span>
      </a>

      <a
        href="/api/export/zenodo"
        download="stjarna_zenodo.json"
        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
      >
        <Download className="h-3.5 w-3.5 text-zinc-400" />
        <span className="font-code text-[11px]">.zenodo.json</span>
      </a>

      <a
        href="/api/export/checksums"
        download="SHA256SUMS.txt"
        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
      >
        <Download className="h-3.5 w-3.5 text-zinc-400" />
        <span className="font-code text-[11px]">SHA256SUMS.txt</span>
      </a>
    </div>
  );
}
