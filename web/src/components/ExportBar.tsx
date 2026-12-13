"use client";

import Link from "next/link";
import { Download } from "lucide-react";
import { ButtonLink, CopyButton } from "@/components/ui";

export interface ExportBarProps {
  bibtexText?: string | null;
  latexText?: string | null;
}

export function ExportBar({
  bibtexText = null,
  latexText = null,
}: ExportBarProps) {
  return (
    <section
      aria-label="Catalog exports and citations"
      className="flex flex-col gap-3 border-y border-[var(--border-default)] py-4 lg:flex-row lg:items-center lg:justify-between"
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
        ) : null}

        {latexText ? (
          <CopyButton
            text={latexText}
            label="Copy AASTeX table"
            copiedLabel="Copied AASTeX"
            size="sm"
            variant="secondary"
          />
        ) : null}

        <ButtonLink
          href="/api/export/ecsv"
          download="starnoodle_discoveries.ecsv"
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
          download="starnoodle_discoveries.vot"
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
          download="starnoodle_provenance.json"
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
