/**
 * Browser-side calls for a workspace's social accounts. Pure (no React), takes
 * `fetch` as an argument. Failures are values; `aborted` marks a request that
 * was cancelled on purpose (the workspace changed or the view unmounted) and
 * must be ignored, never shown.
 *
 * Starting OAuth is NOT here: it is a plain navigation (`buildOAuthStartHref`).
 */

import { FORBIDDEN_MESSAGE, NETWORK_MESSAGE, SESSION_MESSAGE, THROTTLED_MESSAGE, drain } from "./workspaces-api";
import { isUuid, parseConnectionsPayload, type ConnectionsPayload } from "./connections-model";

export type ConnectionsFailure = { ok: false; aborted?: false; status: number; message: string };
export type ConnectionsLoad = { ok: true; payload: ConnectionsPayload } | { ok: false; aborted: true } | ConnectionsFailure;

const LOAD_FALLBACK = "No pudimos cargar las cuentas conectadas. Probá de nuevo.";
const UNREADABLE_MESSAGE = "No pudimos interpretar la respuesta del servidor. Probá de nuevo.";

function failure(status: number, message: string): ConnectionsFailure {
  return { ok: false, status, message };
}

function commonMessage(status: number): string | null {
  if (status === 401) return SESSION_MESSAGE;
  if (status === 403) return FORBIDDEN_MESSAGE;
  if (status === 429) return THROTTLED_MESSAGE;
  return null;
}

function isAbort(error: unknown, signal?: AbortSignal) {
  return Boolean(signal?.aborted) || (error instanceof DOMException && error.name === "AbortError");
}

/** GET /api/workspaces/{id}/connections. The response is strictly validated before it reaches the UI. */
export async function fetchWorkspaceConnections(
  workspaceId: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<ConnectionsLoad> {
  if (!isUuid(workspaceId)) return failure(404, "Este espacio de trabajo ya no está disponible.");

  let response: Response;
  try {
    response = await fetchImpl(`/api/workspaces/${encodeURIComponent(workspaceId)}/connections`, {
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
    const message = response.status === 404 ? "Este espacio de trabajo ya no está disponible." : commonMessage(response.status);
    return failure(response.status, message ?? LOAD_FALLBACK);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (isAbort(error, signal)) return { ok: false, aborted: true };
    return failure(response.status, UNREADABLE_MESSAGE);
  }
  // The caller may have moved on while the body was downloading.
  if (signal.aborted) return { ok: false, aborted: true };
  const payload = parseConnectionsPayload(body);
  return payload ? { ok: true, payload } : failure(response.status, UNREADABLE_MESSAGE);
}

/**
 * POST /api/workspaces/{id}/connections/{connectionId}/disconnect. Success is
 * only `{ status: "disconnected" }`; anything else is not reported as done.
 */
export async function disconnectWorkspaceConnectionRequest(
  workspaceId: string,
  connectionId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | ConnectionsFailure> {
  const fallback = "No pudimos desconectar la cuenta. Probá de nuevo.";
  if (!isUuid(workspaceId) || !isUuid(connectionId)) return failure(404, "Esa cuenta ya no está en este espacio de trabajo.");

  let response: Response;
  try {
    response = await fetchImpl(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/connections/${encodeURIComponent(connectionId)}/disconnect`,
      { method: "POST", credentials: "same-origin" },
    );
  } catch {
    return failure(0, NETWORK_MESSAGE);
  }

  if (!response.ok) {
    await drain(response);
    const message = response.status === 404 ? "Esa cuenta ya no está en este espacio de trabajo." : commonMessage(response.status);
    return failure(response.status, message ?? fallback);
  }
  const body: unknown = await response.json().catch(() => null);
  const status = typeof body === "object" && body !== null ? (body as { status?: unknown }).status : undefined;
  return status === "disconnected" ? { ok: true } : failure(response.status, fallback);
}
