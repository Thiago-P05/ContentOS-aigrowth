import type { Metadata } from "next";
import { loadWorkspacesPage } from "../workspaces-data";
import { WorkspacesView } from "../workspaces-view";

export const metadata: Metadata = {
  title: "Credenciales | Content OS",
};

/**
 * Credentials of the active workspace, as a page of its own. Same server-side rule as `/workspaces`:
 * auth and the user's own list are checked here, next to the data, and the URL decides nothing.
 * The form itself reads and writes only through `/api/workspaces/{id}/credentials`.
 */
export default async function WorkspaceCredentialsPage() {
  const data = await loadWorkspacesPage();
  return <WorkspacesView data={data} screen="credentials" />;
}
