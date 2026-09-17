import { ScriptsLinearPreview } from "@/components/scripts/scripts-linear-preview";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getActivePlatformConnections, listContentLibrary, listContentScriptSummaries, listScriptWorkflowColumns } from "@/lib/supabase/repository";

export const dynamic = "force-dynamic";

export default async function ScriptsPage() {
  await requireAllowedPageUser();
  const [scripts, connections, contentItems, workflowColumns] = await Promise.all([
    listContentScriptSummaries(),
    getActivePlatformConnections(),
    listContentLibrary({ platform: "all", limit: 120 }),
    listScriptWorkflowColumns(),
  ]);

  return <ScriptsLinearPreview initialScripts={scripts} connections={connections} contentItems={contentItems} workflowColumns={workflowColumns} />;
}
