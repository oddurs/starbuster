import type { Metadata } from "next";
import { buildVelocityExplorerData, loadLiveCatalog } from "@/lib/results";
import { WORKBENCH_COPY } from "@/lib/copy";
import { SectionHeader } from "@/components/ui";
import { VelocityExplorer } from "@/components/VelocityExplorer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: WORKBENCH_COPY.velocities.title,
  description: WORKBENCH_COPY.velocities.lead,
};

export default function VelocityPage() {
  const explorerData = buildVelocityExplorerData(loadLiveCatalog());

  return (
    <div className="space-y-8">
      <SectionHeader
        as="h1"
        title={WORKBENCH_COPY.velocities.title}
        description={WORKBENCH_COPY.velocities.lead}
      />

      <VelocityExplorer data={explorerData} />
    </div>
  );
}
