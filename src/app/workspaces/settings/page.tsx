import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { parseOAuthCallback } from "../connections-model";
import { settingsRedirect } from "../settings-model";
import { loadWorkspacesPage } from "../workspaces-data";
import { WorkspacesView } from "../workspaces-view";

export const metadata: Metadata = {
  title: "Settings | Content OS",
};

/**
 * Settings of the active workspace, and where an OAuth return lands. Auth and the user's own list are
 * checked here, next to the data.
 *
 * The workspace that owns the existing history is managed in `/account`: when it is the active one this
 * route sends the user there on the server (see `settingsRedirect`), unless an OAuth return names
 * another of the user's workspaces, in which case the notice with its explicit «Activar» is kept.
 *
 * The URL only carries what an OAuth return leaves behind. It is parsed strictly and handed down as
 * untrusted: it never selects the active workspace (that is the cookie, checked against the user's own
 * list) and it never says which accounts exist (that is the connections API).
 */
export default async function WorkspaceSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [data, params] = await Promise.all([loadWorkspacesPage(), searchParams]);
  const callback = parseOAuthCallback(params);
  const destination = settingsRedirect(data, callback);
  if (destination) redirect(destination);
  return <WorkspacesView data={data} callback={callback} screen="settings" />;
}
