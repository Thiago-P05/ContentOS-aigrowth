/**
 * Browser-side calls to the workspace endpoints. Pure (no React, no
 * `server-only`), takes `fetch` as an argument so it is easy to test.
 * Failures are values: `{ ok: false, status, message }`, `status` 0 meaning
 * the request never got an answer.
 */

export type ApiFailure = { ok: false; status: number; message: string };
export type CreatedWorkspace = { id: string; name: string };

export const NETWORK_MESSAGE = "No pudimos conectar con el servidor. Revisá tu conexión e intentá de nuevo.";
export const SESSION_MESSAGE = "No pudimos verificar tu sesión. Si el problema sigue, cerrá sesión y volvé a entrar.";
export const FORBIDDEN_MESSAGE = "No pudimos validar la solicitud. Recargá la página e intentá de nuevo.";
export const THROTTLED_MESSAGE = "Hiciste demasiados intentos. Esperá un momento y probá de nuevo.";

function failure(status: number, message: string): ApiFailure {
  return { ok: false, status, message };
}

function commonMessage(status: number): string | null {
  if (status === 401) return SESSION_MESSAGE;
  if (status === 403) return FORBIDDEN_MESSAGE;
  if (status === 429) return THROTTLED_MESSAGE;
  return null;
}

/** Read and discard the body of a response whose content is not needed, so the connection is released cleanly. */
export async function drain(response: Response) {
  await response.arrayBuffer().catch(() => undefined);
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  const body: unknown = await response.json().catch(() => null);
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : null;
}

export async function createWorkspaceRequest(
  name: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; workspace: CreatedWorkspace } | ApiFailure> {
  const fallback = "No pudimos crear el espacio de trabajo. Probá de nuevo.";
  let response: Response;
  try {
    response = await fetchImpl("/api/workspaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ name }),
    });
  } catch {
    return failure(0, NETWORK_MESSAGE);
  }
  if (!response.ok) {
    await drain(response);
    const message = response.status === 400 ? "El nombre no es válido. Usá entre 1 y 80 caracteres." : commonMessage(response.status);
    return failure(response.status, message ?? fallback);
  }
  const workspace = (await readJson(response))?.workspace as { id?: unknown; name?: unknown } | undefined;
  if (!workspace || typeof workspace.id !== "string" || typeof workspace.name !== "string") {
    return failure(response.status, fallback);
  }
  return { ok: true, workspace: { id: workspace.id, name: workspace.name } };
}

export async function activateWorkspaceRequest(
  workspaceId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | ApiFailure> {
  const fallback = "No pudimos cambiar de espacio de trabajo. Probá de nuevo.";
  let response: Response;
  try {
    response = await fetchImpl("/api/workspaces/active", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ workspaceId }),
    });
  } catch {
    return failure(0, NETWORK_MESSAGE);
  }
  await drain(response);
  if (!response.ok) {
    const message = response.status === 404 ? "Ese espacio de trabajo ya no está disponible." : commonMessage(response.status);
    return failure(response.status, message ?? fallback);
  }
  return { ok: true };
}

/** Uploads the logo as multipart with the single field `logo`. Success means the server answered `{ logoUrl }`. */
export async function uploadWorkspaceLogoRequest(
  workspaceId: string,
  file: File,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | ApiFailure> {
  const fallback = "No pudimos subir el logo. Probá de nuevo.";
  const form = new FormData();
  form.append("logo", file);
  let response: Response;
  try {
    // No Content-Type header: the browser adds the multipart boundary.
    response = await fetchImpl(`/api/workspaces/${encodeURIComponent(workspaceId)}/logo`, {
      method: "POST",
      credentials: "same-origin",
      body: form,
    });
  } catch {
    return failure(0, NETWORK_MESSAGE);
  }
  if (!response.ok) {
    await drain(response);
    return failure(response.status, commonMessage(response.status) ?? fallback);
  }
  const body = await readJson(response);
  if (typeof body?.logoUrl !== "string") return failure(response.status, fallback);
  return { ok: true };
}
