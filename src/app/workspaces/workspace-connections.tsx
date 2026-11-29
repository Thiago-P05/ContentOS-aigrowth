"use client";

import { useEffect, useRef, useState } from "react";
import { disconnectWorkspaceConnectionRequest, fetchWorkspaceConnections } from "./connections-api";
import { connectionLabel, type ConnectionsPayload, type WorkspaceConnection } from "./connections-model";
import { ConnectionsView, type ConnectionsPhase } from "./connections-view";
import { DisconnectDialog } from "./disconnect-dialog";

export type WorkspaceConnectionsProps = {
  workspaceId: string;
  workspaceName: string;
  /**
   * The session or the workspace is gone (401/404): let the server-rendered data decide
   * (`router.refresh()`), the way the rest of `/workspaces` does.
   */
  onStale: () => void;
  /**
   * Bump it to re-read the list and which providers are available (e.g. after the workspace's OAuth
   * credentials changed). The list stays on screen, marked as refreshing, until the answer arrives.
   * It only triggers a read: whatever the API answers is what is shown.
   */
  revision?: number;
};

type Snapshot = { workspaceId: string; phase: ConnectionsPhase; payload: ConnectionsPayload | null; error: string | null };
type Confirming = { workspaceId: string; connection: WorkspaceConnection };

const loadingFor = (workspaceId: string): Snapshot => ({ workspaceId, phase: "loading", payload: null, error: null });

/** Reflect only a confirmed disconnect while the authoritative refresh is pending. */
export function applyDisconnectResult(snapshot: Snapshot, workspaceId: string, connectionId: string, confirmed: boolean): Snapshot {
  if (!confirmed || snapshot.workspaceId !== workspaceId || !snapshot.payload) return snapshot;
  return {
    ...snapshot,
    payload: {
      ...snapshot.payload,
      connections: snapshot.payload.connections.map((row) =>
        row.id === connectionId ? { ...row, status: "disconnected" } : row,
      ),
    },
  };
}

/**
 * The social accounts of ONE workspace. Mount it with `key={workspaceId}`.
 *
 * Why one workspace's accounts can never show under another:
 *  1. the parent remounts this component per workspace, so no state is carried over;
 *  2. the request is aborted on unmount/change, and a late answer is ignored (`signal.aborted`);
 *  3. every snapshot carries the workspace id it was loaded for and is discarded if it does not
 *     match the one being rendered (belt and braces for 1 and 2).
 * Everything shown comes from the API for this id. The URL is never consulted here.
 */
export function WorkspaceConnections({ workspaceId, workspaceName, onStale, revision = 0 }: WorkspaceConnectionsProps) {
  const [snapshot, setSnapshot] = useState<Snapshot>(() => loadingFor(workspaceId));
  const [reloadToken, setReloadToken] = useState(0);
  // A new `revision` marks what is on screen as refreshing in the same render (no effect, no flash of stale «ready»).
  const [seenRevision, setSeenRevision] = useState(revision);
  if (seenRevision !== revision) {
    setSeenRevision(revision);
    setSnapshot((previous) =>
      previous.workspaceId === workspaceId && previous.payload ? { ...previous, phase: "refreshing", error: null } : previous,
    );
  }
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectError, setDisconnectError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "info" | "error"; message: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const onStaleRef = useRef(onStale);
  const aliveRef = useRef(true);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    onStaleRef.current = onStale;
  });
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchWorkspaceConnections(workspaceId, controller.signal).then((result) => {
      if (controller.signal.aborted) return; // another workspace, a newer request, or unmounted
      if (result.ok) {
        setSnapshot({ workspaceId, phase: "ready", payload: result.payload, error: null });
        return;
      }
      if (result.aborted) return;
      setSnapshot({ workspaceId, phase: "error", payload: null, error: result.message });
      if (result.status === 401 || result.status === 404) onStaleRef.current();
    });
    return () => controller.abort();
  }, [workspaceId, reloadToken, revision]);

  const current = snapshot.workspaceId === workspaceId ? snapshot : loadingFor(workspaceId);
  const pending = confirming?.workspaceId === workspaceId ? confirming.connection : null;

  function reload(phase: ConnectionsPhase) {
    setSnapshot((previous) => (previous.workspaceId === workspaceId ? { ...previous, phase, error: null } : loadingFor(workspaceId)));
    setReloadToken((token) => token + 1);
  }

  function openDisconnect(connection: WorkspaceConnection, opener: HTMLElement) {
    restoreRef.current = opener;
    setNotice(null);
    setAnnouncement("");
    setDisconnectError(null);
    setConfirming({ workspaceId, connection });
  }

  function cancelDisconnect() {
    if (!disconnecting) setConfirming(null);
  }

  async function confirmDisconnect() {
    if (!confirming || disconnecting) return;
    const { workspaceId: targetId, connection } = confirming;
    setDisconnecting(true);
    setDisconnectError(null);
    const result = await disconnectWorkspaceConnectionRequest(targetId, connection.id);

    // The user moved to another workspace meanwhile: the request completed for the one they asked
    // about, but nothing of it may be shown here. A dead session is still worth reporting.
    if (!aliveRef.current) {
      if (!result.ok && result.status === 401) onStaleRef.current();
      return;
    }
    setDisconnecting(false);
    setSnapshot((previous) => applyDisconnectResult(previous, targetId, connection.id, result.ok));

    if (result.ok) {
      restoreRef.current = null; // the row's button is about to change: focus goes back to the heading
      setConfirming(null);
      setAnnouncement(`Cuenta desconectada: ${connectionLabel(connection)}.`);
      reload("refreshing");
      return;
    }
    if (result.status === 404) {
      restoreRef.current = null;
      setConfirming(null);
      setNotice({ tone: "error", message: result.message });
      reload("refreshing");
      return;
    }
    setDisconnectError(result.message);
    if (result.status === 401) onStaleRef.current();
  }

  function restoreFocus(event: Event) {
    event.preventDefault();
    const target = restoreRef.current;
    restoreRef.current = null;
    if (target?.isConnected) target.focus();
    else headingRef.current?.focus();
  }

  return (
    <>
      <ConnectionsView
        workspaceId={workspaceId}
        phase={current.phase}
        payload={current.payload}
        error={current.error}
        notice={notice}
        announcement={announcement}
        headingRef={headingRef}
        onRetry={() => reload("loading")}
        onDisconnect={openDisconnect}
      />
      <DisconnectDialog
        connection={pending}
        workspaceName={workspaceName}
        isSubmitting={disconnecting}
        errorMessage={disconnectError}
        onConfirm={confirmDisconnect}
        onCancel={cancelDisconnect}
        onCloseAutoFocus={restoreFocus}
      />
    </>
  );
}
