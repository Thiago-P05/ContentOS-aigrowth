"use client";

import { useEffect, useRef, useState } from "react";
import { fetchWorkspaceOpenRouterModels, saveWorkspaceOpenRouterModelsRequest } from "./workspace-openrouter-models-api";
import {
  applyConfirmedSave,
  applyLoadFailed,
  applyLoaded,
  isConsistent,
  loadingSnapshot,
  MODEL_TASKS,
  type ModelPatch,
  type ModelTask,
  type ModelsPayload,
  type ModelsSnapshot,
} from "./workspace-openrouter-models-model";
import { WorkspaceOpenRouterModelsView, type ModelsFeedback } from "./workspace-openrouter-models-view";

export type WorkspaceOpenRouterModelsProps = {
  workspaceId: string;
  /** Whether this workspace is the one that actually runs analysis and transcription (decided by the server data). */
  executesHere: boolean;
  /** The session or the workspace is gone (401/404): let the server-rendered data decide (`router.refresh()`). */
  onStale: () => void;
};

/** How long a save waits for the confirming re-read before settling for what the 204 already said. */
const VERIFY_TIMEOUT_MS = 8000;

type Feedback = ModelsFeedback & { workspaceId: string };

const TASK_NAME: Record<ModelTask, string> = { analysis: "de análisis", transcription: "de transcripción" };

function successMessage(patch: ModelPatch) {
  const tasks = MODEL_TASKS.filter((task) => task in patch);
  if (tasks.length === 1) return `Guardamos el modelo ${TASK_NAME[tasks[0]]}.`;
  return "Guardamos los modelos de análisis y transcripción.";
}

const MISMATCH_MESSAGE = "El servidor tiene guardados otros modelos que los que elegiste. Mostramos los que tiene guardados ahora.";

/**
 * The models of ONE workspace. Mount it with `key={workspaceId}`.
 *
 * Why one workspace's state can never show under another (same rules as the credentials):
 *  1. the parent remounts this component per workspace, so no state is carried over: not the
 *     picked models, not the search text, not an earlier success or error;
 *  2. the GET is aborted on unmount/change and a late answer is ignored (`signal.aborted`);
 *  3. every snapshot and every feedback carries the workspace id it belongs to and is discarded if
 *     it does not match the one being rendered;
 *  4. a save captures its workspace id when it starts: the PATCH goes to that URL even if the user
 *     switches workspace before it answers, and its outcome is not reflected anywhere else.
 * Nothing is persisted or logged here, the URL is never consulted and no key is read or sent.
 *
 * It owns its own state: if it fails (e.g. the settings cannot be read) only this section says so,
 * the credentials above keep working.
 */
export function WorkspaceOpenRouterModels({ workspaceId, executesHere, onStale }: WorkspaceOpenRouterModelsProps) {
  const [snapshot, setSnapshot] = useState<ModelsSnapshot>(() => loadingSnapshot(workspaceId));
  const [reloadToken, setReloadToken] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const onStaleRef = useRef(onStale);
  const aliveRef = useRef(true);
  const savingRef = useRef(false);
  const verifyRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onStaleRef.current = onStale;
  });
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      verifyRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchWorkspaceOpenRouterModels(workspaceId, controller.signal).then((result) => {
      if (controller.signal.aborted) return; // another workspace, a newer request, or unmounted
      if (result.ok) {
        setRefreshing(false);
        setSnapshot((previous) => applyLoaded(previous, workspaceId, result.data));
        return;
      }
      if (result.aborted) return;
      setRefreshing(false);
      // A failed refresh keeps what is already on screen; only a first read turns into an error.
      setSnapshot((previous) => applyLoadFailed(previous, workspaceId, result.message));
      if (result.status === 401 || result.status === 404) onStaleRef.current();
    });
    return () => controller.abort();
  }, [workspaceId, reloadToken]);

  const current = snapshot.workspaceId === workspaceId ? snapshot : loadingSnapshot(workspaceId);
  const visibleFeedback = feedback?.workspaceId === workspaceId ? { kind: feedback.kind, message: feedback.message } : null;

  function retry() {
    if (current.data) setRefreshing(true);
    else setSnapshot(loadingSnapshot(workspaceId));
    setReloadToken((token) => token + 1);
  }

  function change(task: ModelTask, value: string | null) {
    setFeedback(null);
    setSnapshot((previous) => (previous.workspaceId !== workspaceId || !previous.draft ? previous : { ...previous, draft: { ...previous.draft, [task]: value } }));
  }

  /** Re-read right after a confirmed write. `null` if it cannot be read in time: then only the 204 speaks. */
  async function readBack(targetId: string): Promise<ModelsPayload | null> {
    const controller = new AbortController();
    verifyRef.current = controller;
    const timer = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);
    try {
      const result = await fetchWorkspaceOpenRouterModels(targetId, controller.signal);
      if (result.ok) return result.data;
      if (!result.aborted && (result.status === 401 || result.status === 404)) onStaleRef.current();
      return null;
    } finally {
      clearTimeout(timer);
      if (verifyRef.current === controller) verifyRef.current = null;
    }
  }

  async function save(patch: ModelPatch) {
    if (savingRef.current || Object.keys(patch).length === 0) return;
    // Captured now: the request is for the workspace these choices were made in.
    const targetId = workspaceId;
    savingRef.current = true;
    setFeedback(null);
    setSaving(true);
    const result = await saveWorkspaceOpenRouterModelsRequest(targetId, patch);

    // The user moved to another workspace meanwhile: nothing of this may be shown here.
    if (!aliveRef.current) {
      if (!result.ok && result.status === 401) onStaleRef.current();
      return;
    }

    if (!result.ok) {
      savingRef.current = false;
      setSaving(false);
      setFeedback({ workspaceId: targetId, kind: "error", message: result.message });
      if (result.status === 401 || result.status === 404) onStaleRef.current();
      // A model that is no longer valid, or a catalog that was down: read the lists again, keeping the picks.
      if (result.status === 400 || result.status === 503) {
        setRefreshing(true);
        setReloadToken((token) => token + 1);
      }
      return;
    }

    // Exact 204: the server confirmed these operations. Read back to check; success is only claimed for what holds.
    const fresh = await readBack(targetId);
    if (!aliveRef.current) return;
    savingRef.current = false;
    setSaving(false);
    setSnapshot((previous) => applyConfirmedSave(previous, targetId, patch, fresh));
    const consistent = !fresh || isConsistent(fresh.settings, patch);
    setFeedback({
      workspaceId: targetId,
      kind: consistent ? "success" : "mismatch",
      message: consistent ? successMessage(patch) : MISMATCH_MESSAGE,
    });
  }

  return (
    <WorkspaceOpenRouterModelsView
      phase={current.phase}
      data={current.data}
      draft={current.draft}
      error={current.error}
      feedback={visibleFeedback}
      saving={saving}
      refreshing={refreshing}
      executesHere={executesHere}
      onChange={change}
      onSave={(patch) => void save(patch)}
      onRetry={retry}
    />
  );
}
