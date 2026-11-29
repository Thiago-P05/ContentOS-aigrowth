import type { Metadata } from "next";
import { loadWorkspacesPage } from "../workspaces/workspaces-data";
import { WorkspacesView } from "../workspaces/workspaces-view";

export const metadata: Metadata = {
  title: "Credenciales | Content OS",
};

export default async function CredentialsPage() {
  const data = await loadWorkspacesPage();
  return <WorkspacesView data={data} screen="credentials" />;
}
