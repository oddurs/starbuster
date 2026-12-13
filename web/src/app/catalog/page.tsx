import type { Metadata } from "next";
import { loadLiveCatalog } from "@/lib/results";
import { readPaperArtifact } from "@/lib/paper";
import { WORKBENCH_COPY } from "@/lib/copy";
import { CatalogShell } from "@/components/CatalogShell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: WORKBENCH_COPY.catalog.title,
  description: WORKBENCH_COPY.catalog.lead,
};

export default function CatalogPage() {
  const catalog = loadLiveCatalog();
  const bibtexText = readPaperArtifact("bibtex")?.content ?? null;
  const latexText = readPaperArtifact("latex")?.content ?? null;
  return (
    <CatalogShell
      initialCatalog={catalog}
      bibtexText={bibtexText}
      latexText={latexText}
    />
  );
}
