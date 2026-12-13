import { ScriptsLinearPreview } from "@/components/scripts/scripts-linear-preview";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getActivePlatformConnections, listContentScripts, listScriptWorkflowColumns } from "@/lib/supabase/repository";

export const dynamic = "force-dynamic";

export default async function ScriptsPage() {
  await requireAllowedPageUser();
  const [scripts, connections, workflowColumns] = await Promise.all([
    listContentScripts(),
    getActivePlatformConnections(),
    listScriptWorkflowColumns(),
  ]);

  return <ScriptsLinearPreview initialScripts={scripts} connections={connections} workflowColumns={workflowColumns} />;
}
