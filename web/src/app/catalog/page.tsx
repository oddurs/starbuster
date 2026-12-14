import type { Metadata } from "next";
import { loadLiveCatalog, trimCatalogForClient } from "@/lib/results";
import { readPaperArtifact } from "@/lib/paper";
import { WORKBENCH_COPY } from "@/lib/copy";
import { CatalogShell } from "@/components/CatalogShell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: WORKBENCH_COPY.catalog.title,
  description: WORKBENCH_COPY.catalog.lead,
};

export default function CatalogPage() {
  const catalog = trimCatalogForClient(loadLiveCatalog());
  const hasBibtex = readPaperArtifact("bibtex") !== null;
  const hasLatex = readPaperArtifact("latex") !== null;
  return (
    <CatalogShell
      initialCatalog={catalog}
      hasBibtex={hasBibtex}
      hasLatex={hasLatex}
    />
  );
}
