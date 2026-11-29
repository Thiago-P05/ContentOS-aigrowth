import { getWorkspaceCredentialStatus, saveWorkspaceCredentials } from "@/lib/workspace-credentials";
import { isCredentialKey, isValidCredentialValue, type CredentialValues } from "@/lib/workspace-credential-types";
import { isSameOrigin, workspaceError } from "@/lib/workspace-http";

const headers = { "Cache-Control": "private, no-store" };
const maxBodyBytes = 64 * 1024;
type Context = { params: Promise<{ id: string }> };

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...headers, Allow: "GET, HEAD, PATCH, OPTIONS" } });
}

function methodNotAllowed() {
  return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD, PATCH, OPTIONS" } });
}
export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const DELETE = methodNotAllowed;

function response(status: number, error: string) {
  return Response.json({ error }, { status, headers });
}

async function readBody(request: Request): Promise<unknown> {
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBodyBytes)) throw new RangeError();
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) {
        void reader.cancel().catch(() => {});
        throw new RangeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export async function GET(_request: Request, { params }: Context) {
  try {
    return Response.json({ credentials: await getWorkspaceCredentialStatus((await params).id) }, { headers });
  } catch (error) {
    const result = workspaceError(error);
    result.headers.set("Cache-Control", headers["Cache-Control"]);
    return result;
  }
}

export async function PATCH(request: Request, { params }: Context) {
  if (!isSameOrigin(request)) return response(403, "Forbidden");
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return response(415, "Unsupported media type");
  let body: unknown;
  try {
    body = await readBody(request);
  } catch (error) {
    return error instanceof RangeError ? response(413, "Payload too large") : response(400, "Invalid request");
  }
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== 1 || !Object.hasOwn(body, "credentials")) return response(400, "Invalid request");
  const credentials = (body as { credentials: unknown }).credentials;
  if (!credentials || typeof credentials !== "object" || Array.isArray(credentials)) return response(400, "Invalid request");
  const values: CredentialValues = {};
  for (const [key, value] of Object.entries(credentials)) {
    if (!isCredentialKey(key) || typeof value !== "string") return response(400, "Invalid request");
    if (!value.trim()) continue;
    if (!isValidCredentialValue(value)) return response(400, "Invalid request");
    values[key] = value;
  }
  try {
    await saveWorkspaceCredentials((await params).id, values);
    return new Response(null, { status: 204, headers });
  } catch (error) {
    const result = workspaceError(error);
    result.headers.set("Cache-Control", headers["Cache-Control"]);
    return result;
  }
}
