"use client";

import { Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { WorkspaceSummary } from "@/components/workspaces/workspace-model";
import { LEGACY_SETTINGS_HREF, NATIVE_SETTINGS_HREF } from "@/components/workspaces/workspace-navigation";
import { CallbackNotice } from "./callback-notice";
import { OAUTH_CALLBACK_PARAMS, describeCallback, type OAuthCallback } from "./connections-model";
import { isLegacyWorkspaceActive } from "./legacy-history-model";
import { WorkspaceConnections } from "./workspace-connections";
import { WorkspaceFrame, useWorkspaceFrame } from "./workspace-frame";
import { WorkspaceList } from "./workspace-list";

export type SettingsAppProps = {
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  /** The workspace the server linked to the existing history. Compared with the active one, nothing else. */
  legacyWorkspaceId?: string | null;
  /** What the OAuth return left in the URL, already parsed on the server. Untrusted: see `describeCallback`. */
  callback?: OAuthCallback | null;
};

/**
 * Client half of `/workspaces/settings`: the social accounts of the ACTIVE workspace (the only place of
 * the workspace flow where accounts are connected), plus the OAuth return notice.
 *
 *  - The notice never activates anything: when the return names another of the user's workspaces it
 *    offers an explicit button, and the URL never selects the active workspace.
 *  - The workspace that owns the existing history is managed in `/account` (its real connections): its
 *    accounts are neither read nor listed here, so no empty native list is shown for it.
 */
export function SettingsApp({ workspaces, activeWorkspaceId, legacyWorkspaceId = null, callback: initialCallback = null }: SettingsAppProps) {
  // Captured once: the URL is cleaned right after mount, and a later refresh must not bring it back or drop it.
  const [callback, setCallback] = useState<OAuthCallback | null>(initialCallback);

  // The OAuth return parameters are consumed once: strip them so a reload, a refresh or the back
  // button can never replay the notice. The native History API is integrated with the Next router.
  useEffect(() => {
    const url = new URL(window.location.href);
    let changed = false;
    for (const name of OAUTH_CALLBACK_PARAMS) {
      if (url.searchParams.has(name)) {
        url.searchParams.delete(name);
        changed = true;
      }
    }
    if (changed) window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  return (
    <WorkspaceFrame
      workspaces={workspaces}
      activeWorkspaceId={activeWorkspaceId}
      legacyWorkspaceId={legacyWorkspaceId}
      pathname={NATIVE_SETTINGS_HREF}
      // The notice described the workspace that was active (or named) back then.
      onWorkspaceChanged={() => setCallback(null)}
    >
      <SettingsBody
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
        legacyWorkspaceId={legacyWorkspaceId}
        callback={callback}
        onDismissCallback={() => setCallback(null)}
      />
    </WorkspaceFrame>
  );
}

function SettingsBody({
  workspaces,
  activeWorkspaceId,
  legacyWorkspaceId,
  callback,
  onDismissCallback,
}: {
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  legacyWorkspaceId: string | null;
  callback: OAuthCallback | null;
  onDismissCallback: () => void;
}) {
  const { busy, pendingId, select, openDialog, refresh, headingRef } = useWorkspaceFrame();
  const active = workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;
  const legacy = active !== null && isLegacyWorkspaceActive(active.id, legacyWorkspaceId);
  const callbackNotice = describeCallback(callback, workspaces, activeWorkspaceId);

  return (
    <>
      {callbackNotice ? <CallbackNotice notice={callbackNotice} busy={busy} onDismiss={onDismissCallback} onActivate={select} /> : null}
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-8">
        <header className="flex flex-col gap-1.5">
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold break-words outline-none">
            {active ? active.name : "Elegí un espacio de trabajo"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {active
              ? "Settings: conectá y administrá las cuentas de este espacio de trabajo."
              : "Las cuentas se conectan dentro de cada espacio de trabajo. Elegí uno para ver las suyas."}
          </p>
        </header>

        {active && legacy ? (
          <section aria-labelledby="workspace-legacy-settings-heading" data-slot="legacy-settings" className="flex flex-col gap-3 rounded-lg border border-border p-4">
            <h2 id="workspace-legacy-settings-heading" className="text-base font-semibold">Settings de este espacio de trabajo</h2>
            <p className="text-sm text-muted-foreground">
              Las cuentas de este espacio de trabajo se administran en el Settings de siempre. No se copian ni se repiten acá.
            </p>
            <div>
              <Button asChild variant="outline" size="lg" className="h-11 sm:h-9">
                <a href={LEGACY_SETTINGS_HREF} data-slot="legacy-settings-link">
                  <Settings data-icon="inline-start" aria-hidden="true" />
                  Abrir Settings
                </a>
              </Button>
            </div>
          </section>
        ) : active ? (
          // key: the accounts belong to the active workspace; switching must remount, never reuse, this state.
          <WorkspaceConnections key={active.id} workspaceId={active.id} workspaceName={active.name} onStale={refresh} />
        ) : (
          <WorkspaceList
            workspaces={workspaces}
            activeWorkspaceId={activeWorkspaceId}
            busy={busy}
            pendingId={pendingId}
            onSelect={select}
            onCreate={openDialog}
          />
        )}
      </div>
    </>
  );
}
