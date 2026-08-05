import { ScriptsWorkspace } from "@/components/scripts/scripts-workspace";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getActivePlatformConnections, listContentScripts } from "@/lib/supabase/repository";

export const dynamic = "force-dynamic";

export default async function ScriptsPage() {
  await requireAllowedPageUser();
  const [scripts, connections] = await Promise.all([
    listContentScripts(),
    getActivePlatformConnections(),
  ]);

  return <ScriptsWorkspace initialScripts={scripts} connections={connections} />;
}
