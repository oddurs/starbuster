import type { Metadata } from "next";
import { buildVelocityExplorerData, loadLiveCatalog } from "@/lib/results";
import { WORKBENCH_COPY } from "@/lib/copy";
import {
  parseVelocityFilters,
  searchParamsRecordToUrlParams,
  type SearchParamsRecord,
} from "@/lib/url-state";
import { SectionHeader } from "@/components/ui";
import { VelocityExplorer } from "@/components/VelocityExplorer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: WORKBENCH_COPY.velocities.title,
  description: WORKBENCH_COPY.velocities.lead,
};

export default async function VelocityPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsRecord>;
}) {
  const urlParams = searchParamsRecordToUrlParams(await searchParams);
  const explorerData = buildVelocityExplorerData(loadLiveCatalog());
  const initialFilters = parseVelocityFilters(urlParams);

  return (
    <div className="space-y-8">
      <SectionHeader
        as="h1"
        title={WORKBENCH_COPY.velocities.title}
        description={WORKBENCH_COPY.velocities.lead}
      />

      <VelocityExplorer data={explorerData} initialFilters={initialFilters} />
    </div>
  );
}
