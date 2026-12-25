"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Download } from "lucide-react";
import { Button, ButtonLink, CopyButton } from "@/components/ui";

export interface SubmissionActionsProps {
  rnaasText?: string | null;
  bibtexText?: string | null;
}

export function SubmissionActions({
  rnaasText = null,
  bibtexText = null,
}: SubmissionActionsProps) {
  return (
    <div className="no-print flex flex-wrap items-center gap-2">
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
        download="starbuster_zenodo.json"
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

export function ExpandableManuscriptSource({
  content,
  excerptChars = 3500,
}: {
  content: string;
  excerptChars?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const isTruncatable = content.length > excerptChars;
  const lineCount = content.split(/\r?\n/).length;
  const shown =
    expanded || !isTruncatable
      ? content
      : `${content.slice(0, excerptChars)}\n…`;

  return (
    <div className="space-y-2">
      <pre
        className={`font-code overflow-auto rounded-md border border-zinc-200 bg-zinc-50 p-3.5 text-[11px] leading-5 text-zinc-700 ${
          expanded ? "max-h-[70vh]" : "max-h-64"
        }`}
      >
        {shown}
      </pre>
      {isTruncatable ? (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)] tnum">
          <span>
            {expanded
              ? `Showing full manuscript (${lineCount.toLocaleString()} lines · ${content.length.toLocaleString()} chars)`
              : `Showing first ${excerptChars.toLocaleString()} of ${content.length.toLocaleString()} characters (${lineCount.toLocaleString()} lines)`}
          </span>
          <Button
            size="sm"
            variant="secondary"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? (
              <>
                <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Show excerpt</span>
              </>
            ) : (
              <>
                <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Show full manuscript</span>
              </>
            )}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
