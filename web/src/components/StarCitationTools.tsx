"use client";

import { useState } from "react";
import { Check, Copy, FileCode2 } from "lucide-react";

interface StarCitationToolsProps {
  sourceId: string;
  latexRow: string;
}

export function StarCitationTools({
  sourceId,
  latexRow,
}: StarCitationToolsProps) {
  const [copied, setCopied] = useState<"latex" | "bibtex" | null>(null);

  const copyLatex = async () => {
    try {
      await navigator.clipboard.writeText(latexRow);
      setCopied("latex");
      window.setTimeout(() => {
        setCopied((prev) => (prev === "latex" ? null : prev));
      }, 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const copyBibtex = async () => {
    try {
      const res = await fetch("/api/export/bibtex?inline=1", {
        cache: "no-store",
      });
      const text = res.ok
        ? await res.text()
        : `@misc{starnoodle_${sourceId},\n  title = {Gaia DR4 Orbital Solution for Source ${sourceId}},\n  note = {starnoodle Gaia DR4 Discovery Catalog}\n}\n`;
      await navigator.clipboard.writeText(text);
      setCopied("bibtex");
      window.setTimeout(() => {
        setCopied((prev) => (prev === "bibtex" ? null : prev));
      }, 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={copyLatex}
        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
      >
        {copied === "latex" ? (
          <Check className="h-3.5 w-3.5 text-emerald-700" />
        ) : (
          <FileCode2 className="h-3.5 w-3.5 text-zinc-400" />
        )}
        <span>{copied === "latex" ? "LaTeX copied" : "Copy LaTeX"}</span>
      </button>

      <button
        type="button"
        onClick={copyBibtex}
        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
      >
        {copied === "bibtex" ? (
          <Check className="h-3.5 w-3.5 text-emerald-700" />
        ) : (
          <Copy className="h-3.5 w-3.5 text-zinc-400" />
        )}
        <span>{copied === "bibtex" ? "BibTeX copied" : "Copy BibTeX"}</span>
      </button>
    </>
  );
}
