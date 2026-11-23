/**
 * Browser-side calls for a workspace's OpenRouter models. Pure (no React, no `server-only`), takes
 * `fetch` as an argument. Failures are values. `aborted` marks a request cancelled on purpose (the
 * workspace changed or the view unmounted) and must be ignored, never shown.
 *
 * Hard rules:
 *  - No key, secret or credential is read or sent here: the body is only model ids (or `null`).
 *  - No server text is shown: error bodies are drained and replaced by fixed messages.
 *  - A save is exactly a 204. Anything else (a 200, a redirect, a cached answer) is «not saved».
 */

import { FORBIDDEN_MESSAGE, NETWORK_MESSAGE, SESSION_MESSAGE, THROTTLED_MESSAGE, drain } from "./workspaces-api";
import { isUuid } from "./connections-model";
import { MODEL_TASKS, isModelId, parseModelsPayload, type ModelPatch, type ModelsPayload } from "./workspace-openrouter-models-model";

export type ModelsFailure = { ok: false; aborted?: false; status: number; message: string };
export type ModelsLoad = { ok: true; data: ModelsPayload } | { ok: false; aborted: true } | ModelsFailure;

export const MODELS_LOAD_MESSAGE = "No pudimos cargar los modelos de OpenRouter. Probá de nuevo.";
export const MODELS_UNREADABLE_MESSAGE = "No pudimos interpretar la respuesta del servidor. Probá de nuevo.";
export const MODELS_SAVE_MESSAGE = "No pudimos guardar los modelos. Probá de nuevo.";
export const MODELS_GONE_MESSAGE = "Este espacio de trabajo ya no está disponible.";
export const MODELS_INVALID_MESSAGE = "Alguno de los modelos ya no está disponible. Elegí otro e intentá de nuevo.";
export const MODELS_CATALOG_DOWN_MESSAGE = "La lista de modelos no está disponible ahora y no pudimos validar tu elección. Probá de nuevo en un rato.";

function failure(status: number, message: string): ModelsFailure {
  return { ok: false, status, message };
}

function commonMessage(status: number): string | null {
  if (status === 401) return SESSION_MESSAGE;
  if (status === 403) return FORBIDDEN_MESSAGE;
  if (status === 404) return MODELS_GONE_MESSAGE;
  if (status === 429) return THROTTLED_MESSAGE;
  return null;
}

function isAbort(error: unknown, signal?: AbortSignal) {
  return Boolean(signal?.aborted) || (error instanceof DOMException && error.name === "AbortError");
}

function modelsUrl(workspaceId: string) {
  return `/api/workspaces/${encodeURIComponent(workspaceId)}/openrouter-models`;
}

/**
 * GET /api/workspaces/{id}/openrouter-models. The answer is validated before it reaches the UI: a
 * body that is not exactly the documented one is a failure, never a state.
 */
export async function fetchWorkspaceOpenRouterModels(
  workspaceId: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<ModelsLoad> {
  if (!isUuid(workspaceId)) return failure(404, MODELS_GONE_MESSAGE);

  let response: Response;
  try {
    response = await fetchImpl(modelsUrl(workspaceId), {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
  } catch (error) {
    return isAbort(error, signal) ? { ok: false, aborted: true } : failure(0, NETWORK_MESSAGE);
  }

  if (!response.ok) {
    await drain(response);
    return failure(response.status, commonMessage(response.status) ?? MODELS_LOAD_MESSAGE);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (isAbort(error, signal)) return { ok: false, aborted: true };
    return failure(response.status, MODELS_UNREADABLE_MESSAGE);
  }
  // The caller may have moved on while the body was downloading.
  if (signal.aborted) return { ok: false, aborted: true };
  const data = parseModelsPayload(body);
  return data ? { ok: true, data } : failure(response.status, MODELS_UNREADABLE_MESSAGE);
}

/** The body for these operations, or `null` if it is empty or carries anything that is not an id / `null`. */
function patchBody(patch: ModelPatch): ModelPatch | null {
  const body: ModelPatch = {};
  for (const task of MODEL_TASKS) {
    if (!(task in patch)) continue;
    const value = patch[task];
    if (value !== null && !isModelId(value)) return null;
    body[task] = value ?? null;
  }
  return Object.keys(body).length > 0 ? body : null;
}

/**
 * PATCH /api/workspaces/{id}/openrouter-models with only the operations that changed
 * (`{ analysis?, transcription? }`, `null` = back to the default).
 *
 * - The URL is built from the `workspaceId` argument at call time, so a save always goes to the
 *   workspace it was chosen for, whatever the UI does afterwards. Not abortable on purpose:
 *   cancelling a write in flight would leave its outcome unknown.
 * - Success is exactly a 204. It never follows a redirect (`redirect: "error"`).
 */
export async function saveWorkspaceOpenRouterModelsRequest(
  workspaceId: string,
  patch: ModelPatch,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | ModelsFailure> {
  if (!isUuid(workspaceId)) return failure(404, MODELS_GONE_MESSAGE);
  const body = patchBody(patch);
  if (!body) return failure(400, MODELS_INVALID_MESSAGE);

  let response: Response;
  try {
    response = await fetchImpl(modelsUrl(workspaceId), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      body: JSON.stringify(body),
    });
  } catch {
    return failure(0, NETWORK_MESSAGE);
  }

  await drain(response);
  if (response.status === 204) return { ok: true };
  if (response.status === 400 || response.status === 413 || response.status === 415) return failure(response.status, MODELS_INVALID_MESSAGE);
  if (response.status === 503) return failure(503, MODELS_CATALOG_DOWN_MESSAGE);
  return failure(response.status, commonMessage(response.status) ?? MODELS_SAVE_MESSAGE);
}
