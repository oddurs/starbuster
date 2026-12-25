"use client";

import { CopyButton } from "@/components/ui";

interface StarCitationToolsProps {
  sourceId: string;
  latexRow: string;
  bibtexText?: string;
}

export function StarCitationTools({
  sourceId,
  latexRow,
  bibtexText,
}: StarCitationToolsProps) {
  const resolvedBibtex =
    bibtexText ??
    `@misc{starbuster_${sourceId},\n  title = {Gaia DR4 Orbital Solution for Source ${sourceId}},\n  note = {Starbuster Gaia DR4 Discovery Catalog}\n}\n`;

  return (
    <>
      <CopyButton
        text={latexRow}
        label="Copy LaTeX"
        copiedLabel="Copied LaTeX"
        size="sm"
        variant="secondary"
      />
      <CopyButton
        text={resolvedBibtex}
        label="Copy BibTeX"
        copiedLabel="Copied BibTeX"
        size="sm"
        variant="secondary"
      />
    </>
  );
}
