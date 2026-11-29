/**
 * Browser-side calls for a workspace's credentials. Pure (no React, no `server-only`; the shared
 * key types come from `@/lib/workspace-credential-types`), takes `fetch` as an argument.
 * Failures are values. `aborted` marks a request cancelled on purpose (the workspace changed or
 * the view unmounted) and must be ignored, never shown.
 *
 * Two hard rules:
 *  - No credential value ever goes in a URL or in a GET. Values only travel in the PATCH body.
 *  - No server text is shown: error bodies are drained and replaced by fixed messages.
 */

import { FORBIDDEN_MESSAGE, NETWORK_MESSAGE, SESSION_MESSAGE, THROTTLED_MESSAGE, drain } from "./workspaces-api";
import { isUuid } from "./connections-model";
import { parseCredentialStatus } from "./credentials-model";
import type { CredentialStatus, CredentialValues } from "@/lib/workspace-credential-types";

export type CredentialsFailure = { ok: false; aborted?: false; status: number; message: string };
export type CredentialsLoad = { ok: true; status: CredentialStatus } | { ok: false; aborted: true } | CredentialsFailure;

export const CREDENTIALS_LOAD_MESSAGE = "No pudimos cargar las credenciales. Probá de nuevo.";
export const CREDENTIALS_UNREADABLE_MESSAGE = "No pudimos interpretar la respuesta del servidor. Probá de nuevo.";
export const CREDENTIALS_SAVE_MESSAGE = "No pudimos guardar las credenciales. Probá de nuevo.";
export const CREDENTIALS_GONE_MESSAGE = "Este espacio de trabajo ya no está disponible.";
const INVALID_MESSAGE = "Algún valor no es válido o es demasiado largo. Revisalo e intentá de nuevo.";

function failure(status: number, message: string): CredentialsFailure {
  return { ok: false, status, message };
}

function commonMessage(status: number): string | null {
  if (status === 401) return SESSION_MESSAGE;
  if (status === 403) return FORBIDDEN_MESSAGE;
  if (status === 404) return CREDENTIALS_GONE_MESSAGE;
  if (status === 429) return THROTTLED_MESSAGE;
  return null;
}

function isAbort(error: unknown, signal?: AbortSignal) {
  return Boolean(signal?.aborted) || (error instanceof DOMException && error.name === "AbortError");
}

function credentialsUrl(workspaceId: string) {
  return `/api/workspaces/${encodeURIComponent(workspaceId)}/credentials`;
}

/**
 * GET /api/workspaces/{id}/credentials. The answer is validated before it reaches the UI: a body
 * that is not exactly the documented `{ credentials: { KEY: { configured } } }` is a failure,
 * never a status.
 */
export async function fetchWorkspaceCredentials(
  workspaceId: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<CredentialsLoad> {
  if (!isUuid(workspaceId)) return failure(404, CREDENTIALS_GONE_MESSAGE);

  let response: Response;
  try {
    response = await fetchImpl(credentialsUrl(workspaceId), {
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
    return failure(response.status, commonMessage(response.status) ?? CREDENTIALS_LOAD_MESSAGE);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (isAbort(error, signal)) return { ok: false, aborted: true };
    return failure(response.status, CREDENTIALS_UNREADABLE_MESSAGE);
  }
  // The caller may have moved on while the body was downloading.
  if (signal.aborted) return { ok: false, aborted: true };
  const status = parseCredentialStatus(body);
  return status ? { ok: true, status } : failure(response.status, CREDENTIALS_UNREADABLE_MESSAGE);
}

/**
 * PATCH /api/workspaces/{id}/credentials with `{ credentials: values }`.
 *
 * - The URL is built from the `workspaceId` argument at call time, so a save always goes to the
 *   workspace it was typed for, whatever the UI does afterwards. It is deliberately not abortable:
 *   cancelling a write in flight would leave its outcome unknown.
 * - Success is exactly a 204. Any other answer is reported as not saved.
 * - It never follows a redirect (`redirect: "error"`): a 307/308 would make the browser re-send the
 *   secrets to another URL, so it fails like a network error instead.
 */
export async function saveWorkspaceCredentialsRequest(
  workspaceId: string,
  values: CredentialValues,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | CredentialsFailure> {
  if (!isUuid(workspaceId)) return failure(404, CREDENTIALS_GONE_MESSAGE);

  let response: Response;
  try {
    response = await fetchImpl(credentialsUrl(workspaceId), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      // The body carries secrets: if the endpoint ever answers 307/308, the browser would re-send it to the
      // redirect target. `error` makes that request fail instead (reported as not saved), never follow.
      redirect: "error",
      body: JSON.stringify({ credentials: values }),
    });
  } catch {
    return failure(0, NETWORK_MESSAGE);
  }

  await drain(response);
  if (response.status === 204) return { ok: true };
  if (response.status === 400 || response.status === 413) return failure(response.status, INVALID_MESSAGE);
  return failure(response.status, commonMessage(response.status) ?? CREDENTIALS_SAVE_MESSAGE);
}
