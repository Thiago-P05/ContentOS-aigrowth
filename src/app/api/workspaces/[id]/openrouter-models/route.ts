import { env } from "@/lib/env";
import { getOpenRouterCatalog, MAX_OPENROUTER_MODEL_ID_LENGTH } from "@/lib/ai/openrouter-catalog";
import { enforceWorkspaceRouteSecurity } from "@/lib/request-security";
import { workspaceError } from "@/lib/workspace-http";
import {
  getWorkspaceOpenRouterModels,
  updateWorkspaceOpenRouterModels,
  type WorkspaceOpenRouterModelsPatch,
} from "@/lib/workspace-openrouter-models";

const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ id: string }> };

function errorResponse(error: unknown) {
  const result = workspaceError(error);
  result.headers.set("Cache-Control", headers["Cache-Control"]);
  return result;
}

function response(status: number, error: string) {
  return Response.json({ error }, { status, headers });
}

async function readBody(request: Request): Promise<unknown> {
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > 8192)) throw new RangeError();
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError();
  let body = "";
  let size = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) { void reader.cancel().catch(() => {}); throw new RangeError(); }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

export async function GET(request: Request, { params }: Context) {
  try {
    await enforceWorkspaceRouteSecurity(request, { bucket: "workspace-openrouter-models" });
    const settings = await getWorkspaceOpenRouterModels((await params).id);
    const catalog = await getOpenRouterCatalog().catch(() => null);
    return Response.json({
      settings,
      defaults: { analysis: env.OPENROUTER_ANALYSIS_MODEL, transcription: env.OPENROUTER_TRANSCRIPTION_MODEL },
      catalog,
    }, { headers });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    await enforceWorkspaceRouteSecurity(request, { bucket: "workspace-openrouter-models" });
    const id = (await params).id;
    await getWorkspaceOpenRouterModels(id);
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
      return response(415, "Unsupported media type");
    }
    let body: unknown;
    try { body = await readBody(request); }
    catch (error) { return response(error instanceof RangeError ? 413 : 400, "Invalid request"); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return response(400, "Invalid request");
    const entries = Object.entries(body);
    if (!entries.length || entries.some(([key, value]) =>
      !["analysis", "transcription"].includes(key) ||
      (value !== null && (typeof value !== "string" || !value || value.length > MAX_OPENROUTER_MODEL_ID_LENGTH || value !== value.trim())))) {
      return response(400, "Invalid request");
    }
    const patch = body as WorkspaceOpenRouterModelsPatch;
    if (entries.some(([, value]) => value !== null)) {
      const catalog = await getOpenRouterCatalog().catch(() => null);
      if (!catalog) return response(503, "Model catalog unavailable");
      if (entries.some(([key, value]) => value !== null &&
          !catalog[key as keyof typeof catalog].some((option) => option.id === value))) {
        return response(400, "Invalid model");
      }
    }
    await updateWorkspaceOpenRouterModels(id, patch);
    return new Response(null, { status: 204, headers });
  } catch (error) {
    return errorResponse(error);
  }
}
