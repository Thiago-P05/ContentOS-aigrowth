"use client";

import { useEffect, useRef, useState } from "react";
import type { WorkspaceCredentialValues } from "@/components/workspaces/workspace-credentials-form";
import type { CredentialKey, CredentialStatus } from "@/lib/workspace-credential-types";
import { fetchWorkspaceCredentials, saveWorkspaceCredentialsRequest } from "./credentials-api";
import { markSaved, toCredentialValues } from "./credentials-model";
import { CredentialsView, type CredentialsPhase } from "./credentials-view";

export type WorkspaceCredentialsProps = {
  workspaceId: string;
  workspaceName: string;
  /**
   * The session or the workspace is gone (401/404): let the server-rendered data decide
   * (`router.refresh()`), the way the rest of `/workspaces` does.
   */
  onStale: () => void;
  /**
   * A save was confirmed (204) for THIS workspace, with the keys that were saved (never values).
   * Not called if the user has moved to another workspace meanwhile.
   */
  onSaved: (keys: readonly CredentialKey[]) => void;
};

type Snapshot = { workspaceId: string; phase: CredentialsPhase; status: CredentialStatus | null; error: string | null };

const loadingFor = (workspaceId: string): Snapshot => ({ workspaceId, phase: "loading", status: null, error: null });

/** Reflect a confirmed save: only for the workspace it was made for, and only the saved keys. */
export function applySavedKeys(snapshot: Snapshot, workspaceId: string, keys: readonly CredentialKey[]): Snapshot {
  if (snapshot.workspaceId !== workspaceId || !snapshot.status) return snapshot;
  return { ...snapshot, status: markSaved(snapshot.status, keys) };
}

/**
 * The credentials of ONE workspace. Mount it with `key={workspaceId}`.
 *
 * Why one workspace's state can never show under another:
 *  1. the parent remounts this component per workspace, so no state (typed values included, they
 *     live in the form) is carried over, and no earlier success message survives;
 *  2. the GET is aborted on unmount/change and a late answer is ignored (`signal.aborted`);
 *  3. every snapshot and every save error carries the workspace id it belongs to and is discarded
 *     if it does not match the one being rendered (belt and braces for 1 and 2);
 *  4. a save captures its workspace id when it starts: the PATCH goes to that URL even if the user
 *     switches workspace before it answers, and its outcome is not reflected anywhere else.
 * Nothing is persisted or logged here and the URL is never consulted.
 */
export function WorkspaceCredentials({ workspaceId, workspaceName, onStale, onSaved }: WorkspaceCredentialsProps) {
  const [snapshot, setSnapshot] = useState<Snapshot>(() => loadingFor(workspaceId));
  const [reloadToken, setReloadToken] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<{ workspaceId: string; message: string } | null>(null);

  const onStaleRef = useRef(onStale);
  const onSavedRef = useRef(onSaved);
  const aliveRef = useRef(true);

  useEffect(() => {
    onStaleRef.current = onStale;
    onSavedRef.current = onSaved;
  });
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchWorkspaceCredentials(workspaceId, controller.signal).then((result) => {
      if (controller.signal.aborted) return; // another workspace, a newer request, or unmounted
      if (result.ok) {
        setSnapshot({ workspaceId, phase: "ready", status: result.status, error: null });
        return;
      }
      if (result.aborted) return;
      setSnapshot({ workspaceId, phase: "error", status: null, error: result.message });
      if (result.status === 401 || result.status === 404) onStaleRef.current();
    });
    return () => controller.abort();
  }, [workspaceId, reloadToken]);

  const current = snapshot.workspaceId === workspaceId ? snapshot : loadingFor(workspaceId);
  const visibleSaveError = saveError?.workspaceId === workspaceId ? saveError.message : null;

  function retry() {
    setSnapshot(loadingFor(workspaceId));
    setReloadToken((token) => token + 1);
  }

  /** Resolves `true` only for a confirmed save, `false` for anything else: the form keeps the typed values then. */
  async function save(values: WorkspaceCredentialValues): Promise<boolean> {
    // Captured now: the request is for the workspace these values were typed in.
    const targetId = workspaceId;
    const credentials = toCredentialValues(values);
    const keys = Object.keys(credentials) as CredentialKey[];
    if (keys.length === 0) return false;

    setSaveError(null);
    setSaving(true);
    const result = await saveWorkspaceCredentialsRequest(targetId, credentials);

    // The user moved to another workspace meanwhile: the request completed for the one they asked
    // about, but nothing of it may be shown here. A dead session is still worth reporting.
    if (!aliveRef.current) {
      if (!result.ok && result.status === 401) onStaleRef.current();
      return result.ok;
    }
    setSaving(false);

    if (result.ok) {
      setSnapshot((previous) => applySavedKeys(previous, targetId, keys));
      onSavedRef.current(keys);
      return true;
    }
    setSaveError({ workspaceId: targetId, message: result.message });
    if (result.status === 401 || result.status === 404) onStaleRef.current();
    return false;
  }

  return (
    <CredentialsView
      workspaceName={workspaceName}
      phase={current.phase}
      status={current.status}
      error={current.error}
      saveError={visibleSaveError}
      saving={saving}
      onRetry={retry}
      onSave={save}
    />
  );
}
