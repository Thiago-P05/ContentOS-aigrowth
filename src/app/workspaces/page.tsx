import type { Metadata } from "next";
import { parseOAuthCallback } from "./connections-model";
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
 * The URL only carries what an OAuth return leaves behind. It is parsed
 * strictly and handed down as untrusted: it never selects the active
 * workspace (that is the cookie, checked against the user's own list) and it
 * never says which accounts exist (that is the connections API).
 */
export default async function WorkspacesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [data, params] = await Promise.all([loadWorkspacesPage(), searchParams]);
  return <WorkspacesView data={data} callback={parseOAuthCallback(params)} />;
}
