"use client";

import { Download } from "lucide-react";
import { ButtonLink, CopyButton } from "@/components/ui";

export interface SubmissionActionsProps {
  rnaasText?: string | null;
  bibtexText?: string | null;
}

export function SubmissionActions({
  rnaasText = null,
  bibtexText = null,
}: SubmissionActionsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {rnaasText ? (
        <CopyButton
          text={rnaasText}
          label="Copy draft LaTeX"
          copiedLabel="Copied draft LaTeX"
          variant="primary"
          size="sm"
        />
      ) : null}

      {bibtexText ? (
        <CopyButton
          text={bibtexText}
          label="Copy BibTeX"
          copiedLabel="Copied BibTeX"
          variant="secondary"
          size="sm"
        />
      ) : null}

      <ButtonLink
        href="/api/export/rnaas"
        download="manuscript_rnaas.tex"
        size="sm"
        variant="secondary"
      >
        <Download
          aria-hidden="true"
          className="h-3.5 w-3.5 text-[var(--ink-muted)]"
        />
        <span className="font-code text-[11px]">manuscript_rnaas.tex</span>
      </ButtonLink>

      <ButtonLink
        href="/api/export/publishable-ecsv"
        download="catalog_publishable.ecsv"
        size="sm"
        variant="secondary"
      >
        <Download
          aria-hidden="true"
          className="h-3.5 w-3.5 text-[var(--ink-muted)]"
        />
        <span>Draft ECSV</span>
      </ButtonLink>

      <ButtonLink
        href="/api/export/publishable-votable"
        download="catalog_publishable.vot"
        size="sm"
        variant="secondary"
      >
        <Download
          aria-hidden="true"
          className="h-3.5 w-3.5 text-[var(--ink-muted)]"
        />
        <span>Draft VOTable</span>
      </ButtonLink>

      <ButtonLink
        href="/api/export/zenodo"
        download="stjarna_zenodo.json"
        size="sm"
        variant="secondary"
      >
        <Download
          aria-hidden="true"
          className="h-3.5 w-3.5 text-[var(--ink-muted)]"
        />
        <span className="font-code text-[11px]">.zenodo.json</span>
      </ButtonLink>

      <ButtonLink
        href="/api/export/checksums"
        download="SHA256SUMS.txt"
        size="sm"
        variant="secondary"
      >
        <Download
          aria-hidden="true"
          className="h-3.5 w-3.5 text-[var(--ink-muted)]"
        />
        <span className="font-code text-[11px]">SHA256SUMS.txt</span>
      </ButtonLink>
    </div>
  );
}
