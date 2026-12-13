import type { Metadata } from "next";
import { loadLiveCatalog } from "@/lib/results";
import { WORKBENCH_COPY } from "@/lib/copy";
import { CatalogShell } from "@/components/CatalogShell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: WORKBENCH_COPY.catalog.title,
  description: WORKBENCH_COPY.catalog.lead,
};

export default function CatalogPage() {
  const catalog = loadLiveCatalog();
  return <CatalogShell initialCatalog={catalog} />;
}
