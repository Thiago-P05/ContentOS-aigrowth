import { ScriptsWorkspace } from "@/components/scripts/scripts-workspace";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getActivePlatformConnections, listContentLibrary, listContentScripts, listScriptWorkflowColumns } from "@/lib/supabase/repository";

export const dynamic = "force-dynamic";

export default async function ScriptsPage() {
  await requireAllowedPageUser();
  const [scripts, connections, contentItems, workflowColumns] = await Promise.all([
    listContentScripts(),
    getActivePlatformConnections(),
    listContentLibrary({ platform: "all", limit: 120 }),
    listScriptWorkflowColumns(),
  ]);

  const scriptContentItems = contentItems.map((item) => ({
    id: item.id,
    title: item.title,
    caption: item.caption,
    platform: item.platform,
    publishedAt: item.publishedAt,
  }));

  return <ScriptsWorkspace initialScripts={scripts} connections={connections} contentItems={scriptContentItems} workflowColumns={workflowColumns} />;
}
