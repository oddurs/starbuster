import type { Metadata } from "next";
import { loadLiveCatalog, trimCatalogForClient } from "@/lib/results";
import { readPaperArtifact } from "@/lib/paper";
import { WORKBENCH_COPY } from "@/lib/copy";
import {
  parseCatalogFigureParam,
  parseDiscoveryFilters,
  searchParamsRecordToUrlParams,
  type SearchParamsRecord,
} from "@/lib/url-state";
import { CatalogShell } from "@/components/CatalogShell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: WORKBENCH_COPY.catalog.title,
  description: WORKBENCH_COPY.catalog.lead,
};

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsRecord>;
}) {
  const urlParams = searchParamsRecordToUrlParams(await searchParams);
  const catalog = trimCatalogForClient(loadLiveCatalog());
  const hasBibtex = readPaperArtifact("bibtex") !== null;
  const hasLatex = readPaperArtifact("latex") !== null;

  const validModes = [
    "ALL",
    ...Array.from(new Set(catalog.discoveries.map((d) => d.mode))),
  ];
  const validNiches = [
    "ALL",
    ...Array.from(new Set(catalog.discoveries.map((d) => d.niche))),
  ];
  const validClasses = [
    "ALL",
    ...Array.from(new Set(catalog.discoveries.map((d) => d.classification))),
  ];

  const initialFigure = parseCatalogFigureParam(urlParams);
  const initialFilters = parseDiscoveryFilters(urlParams, {
    validModes,
    validNiches,
    validClasses,
  });

  return (
    <CatalogShell
      initialCatalog={catalog}
      initialFigure={initialFigure}
      initialFilters={initialFilters}
      hasBibtex={hasBibtex}
      hasLatex={hasLatex}
    />
  );
}
