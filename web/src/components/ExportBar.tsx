"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Check, Copy, Download } from "lucide-react";
import { Button, ButtonLink, CopyButton } from "@/components/ui";

export interface ExportBarProps {
  bibtexText?: string | null;
  latexText?: string | null;
  hasBibtex?: boolean;
  hasLatex?: boolean;
}

function LazyCopyExportButton({
  href,
  label,
  copiedLabel,
}: {
  href: string;
  label: string;
  copiedLabel: string;
}) {
  const [state, setState] = useState<"idle" | "loading" | "copied" | "error">(
    "idle"
  );
  const cacheRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = async () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    try {
      let text = cacheRef.current;
      if (text === null) {
        setState("loading");
        const res = await fetch(href, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        text = await res.text();
        cacheRef.current = text;
      }
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setState("copied");
    } catch {
      setState("error");
    }
    timerRef.current = setTimeout(() => setState("idle"), 1800);
  };

  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={state === "loading"}
      onClick={handleClick}
    >
      {state === "copied" ? (
        <Check
          strokeWidth={1.85}
          aria-hidden="true"
          className="h-3.5 w-3.5 text-[var(--tone-pass-ink)]"
        />
      ) : state === "error" ? (
        <AlertCircle
          strokeWidth={1.85}
          aria-hidden="true"
          className="h-3.5 w-3.5 text-[var(--tone-fail-ink)]"
        />
      ) : (
        <Copy
          strokeWidth={1.65}
          aria-hidden="true"
          className="h-3.5 w-3.5 text-[var(--ink-muted)]"
        />
      )}
      <span>
        {state === "loading"
          ? "Loading..."
          : state === "copied"
            ? copiedLabel
            : state === "error"
              ? "Copy failed"
              : label}
      </span>
    </Button>
  );
}

export function ExportBar({
  bibtexText = null,
  latexText = null,
  hasBibtex = false,
  hasLatex = false,
}: ExportBarProps) {
  return (
    <section
      aria-label="Catalog exports and citations"
      className="no-print flex flex-col gap-3 border-y border-[var(--border-default)] py-4 lg:flex-row lg:items-center lg:justify-between"
    >
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
          Catalog exports and citations
        </h2>
        <p className="mt-0.5 text-xs leading-5 text-[var(--ink-secondary)]">
          Download full vetted catalog tables (ECSV, IVOA VOTable, provenance
          JSON) or copy AASTeX and BibTeX. For the strict complete-coverage
          publication subset, open the{" "}
          <Link href="/submission" className="editorial-link">
            submission bundle
          </Link>
          .
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {bibtexText ? (
          <CopyButton
            text={bibtexText}
            label="Copy BibTeX"
            copiedLabel="Copied BibTeX"
            size="sm"
            variant="secondary"
          />
        ) : hasBibtex ? (
          <LazyCopyExportButton
            href="/api/export/bibtex?inline=1"
            label="Copy BibTeX"
            copiedLabel="Copied BibTeX"
          />
        ) : null}

        {latexText ? (
          <CopyButton
            text={latexText}
            label="Copy AASTeX table"
            copiedLabel="Copied AASTeX"
            size="sm"
            variant="secondary"
          />
        ) : hasLatex ? (
          <LazyCopyExportButton
            href="/api/export/latex?inline=1"
            label="Copy AASTeX table"
            copiedLabel="Copied AASTeX"
          />
        ) : null}

        <ButtonLink
          href="/api/export/ecsv"
          download="starbuster_discoveries.ecsv"
          size="sm"
          variant="secondary"
        >
          <Download
            aria-hidden="true"
            className="h-3.5 w-3.5 text-[var(--ink-muted)]"
          />
          <span>ECSV</span>
        </ButtonLink>

        <ButtonLink
          href="/api/export/votable"
          download="starbuster_discoveries.vot"
          size="sm"
          variant="secondary"
        >
          <Download
            aria-hidden="true"
            className="h-3.5 w-3.5 text-[var(--ink-muted)]"
          />
          <span>VOTable</span>
        </ButtonLink>

        <ButtonLink
          href="/api/export/provenance"
          download="starbuster_provenance.json"
          size="sm"
          variant="secondary"
        >
          <Download
            aria-hidden="true"
            className="h-3.5 w-3.5 text-[var(--ink-muted)]"
          />
          <span>Provenance JSON</span>
        </ButtonLink>
      </div>
    </section>
  );
}
