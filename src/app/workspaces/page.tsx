import type { Metadata } from "next";
import { loadWorkspacesPage } from "./workspaces-data";
import { WorkspacesView } from "./workspaces-view";

export const metadata: Metadata = {
  title: "Espacios de trabajo | Content OS",
};

/**
 * Server-rendered entry for the workspace flow. Auth is checked here, next to
 * the data (the proxy is only the first gate). Reads nothing outside the
 * caller's own workspaces.
 *
 * This page is only about managing the workspace (logo, history access, list):
 * credentials are `/workspaces/credentials` and accounts are `/workspaces/settings`,
 * which is where an OAuth return lands. The URL is not read here at all.
 */
export default async function WorkspacesPage() {
  const data = await loadWorkspacesPage();
  return <WorkspacesView data={data} />;
}
