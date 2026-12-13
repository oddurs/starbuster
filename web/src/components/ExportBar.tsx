"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy, Download, FileCode2 } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui";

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
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-zinc-950">
          Catalog exports and citations
        </h2>
        <p className="mt-0.5 text-xs leading-5 text-zinc-600">
          Download full vetted catalog tables (ECSV, IVOA VOTable, provenance
          JSON) or copy AASTeX and BibTeX. For the strict complete-coverage
          publication subset, open the{" "}
          <Link href="/submission" className="editorial-link">
            submission bundle
          </Link>
          .
          {errorMsg ? (
            <span role="alert" className="ml-2 font-medium text-red-800">
              Export failed: {errorMsg}
            </span>
          ) : null}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => copyExport("bibtex")}
          disabled={busy === "bibtex"}
        >
          {copied === "bibtex" ? (
            <Check aria-hidden="true" className="h-3.5 w-3.5 text-emerald-700" />
          ) : (
            <Copy aria-hidden="true" className="h-3.5 w-3.5 text-zinc-500" />
          )}
          <span>{copied === "bibtex" ? "BibTeX copied" : "Copy BibTeX"}</span>
        </Button>

        <Button
          size="sm"
          variant="secondary"
          onClick={() => copyExport("latex")}
          disabled={busy === "latex"}
        >
          {copied === "latex" ? (
            <Check aria-hidden="true" className="h-3.5 w-3.5 text-emerald-700" />
          ) : (
            <FileCode2
              aria-hidden="true"
              className="h-3.5 w-3.5 text-zinc-500"
            />
          )}
          <span>
            {copied === "latex" ? "AASTeX copied" : "Copy AASTeX table"}
          </span>
        </Button>

        <ButtonLink
          href="/api/export/ecsv"
          download="starnoodle_discoveries.ecsv"
          size="sm"
          variant="secondary"
        >
          <Download aria-hidden="true" className="h-3.5 w-3.5 text-zinc-500" />
          <span>ECSV</span>
        </ButtonLink>

        <ButtonLink
          href="/api/export/votable"
          download="starnoodle_discoveries.vot"
          size="sm"
          variant="secondary"
        >
          <Download aria-hidden="true" className="h-3.5 w-3.5 text-zinc-500" />
          <span>VOTable</span>
        </ButtonLink>

        <ButtonLink
          href="/api/export/provenance"
          download="starnoodle_provenance.json"
          size="sm"
          variant="secondary"
        >
          <Download aria-hidden="true" className="h-3.5 w-3.5 text-zinc-500" />
          <span>Provenance JSON</span>
        </ButtonLink>
      </div>
    </section>
  );
}
