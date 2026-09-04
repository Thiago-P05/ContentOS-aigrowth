import { ScriptsWorkspace } from "@/components/scripts/scripts-workspace";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getActivePlatformConnections, listContentLibrary, listContentScripts } from "@/lib/supabase/repository";

export const dynamic = "force-dynamic";

export default async function ScriptsPage() {
  await requireAllowedPageUser();
  const [scripts, connections, contentItems] = await Promise.all([
    listContentScripts(),
    getActivePlatformConnections(),
    listContentLibrary({ platform: "all", limit: 120 }),
  ]);

  return <ScriptsWorkspace initialScripts={scripts} connections={connections} contentItems={contentItems} />;
}
