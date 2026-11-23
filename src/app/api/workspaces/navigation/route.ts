import { loadWorkspacesPage } from "@/app/workspaces/workspaces-data";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  const data = await loadWorkspacesPage();
  if (data.status === "unauthenticated") {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  }
  if (data.status !== "ready") {
    return Response.json({ error: "Unavailable" }, { status: 503, headers });
  }
  return Response.json({
    workspaces: data.workspaces.map(({ id, name, logoUrl }) => ({ id, name, logoUrl })),
    activeWorkspaceId: data.activeWorkspaceId,
    ...(data.legacyWorkspaceId ? { legacyWorkspaceId: data.legacyWorkspaceId } : {}),
  }, { headers });
}
