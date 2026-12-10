import { ScriptsLinearPreview } from "@/components/scripts/scripts-linear-preview";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getActivePlatformConnections, listContentItemOptions, listContentScripts, listScriptWorkflowColumns } from "@/lib/supabase/repository";

export const dynamic = "force-dynamic";

export default async function ScriptsPage() {
  await requireAllowedPageUser();
  const [scripts, connections, contentItems, workflowColumns] = await Promise.all([
    listContentScripts(),
    getActivePlatformConnections(),
    listContentItemOptions(),
    listScriptWorkflowColumns(),
  ]);

  return <ScriptsLinearPreview initialScripts={scripts} connections={connections} contentItems={contentItems} workflowColumns={workflowColumns} />;
}
