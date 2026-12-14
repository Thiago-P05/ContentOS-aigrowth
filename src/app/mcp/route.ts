import { createMcpHandler } from "@modelcontextprotocol/server";
import { McpAuthError, authenticateMcpRequest, enforceMcpRateLimit, getMcpAuthHeaders } from "@/lib/mcp/auth";
import { getMcpConfig } from "@/lib/mcp/config";
import { createContentMcpServer } from "@/lib/mcp/server";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 64 * 1024;

function jsonError(status: number, error: string, headers?: HeadersInit) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
}

// Read the actual stream, not just Content-Length, before allowing the SDK's
// legacy transport to dispatch: it accepts JSON-RPC arrays as batches.
async function singleRpcBody(request: Request): Promise<{ parsedBody?: unknown } | Response> {
  if (request.method !== "POST") return {};
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BODY_BYTES) return jsonError(413, "MCP request body is too large.");
        chunks.push(value);
      }
    } finally {
      void reader.cancel().catch(() => undefined);
    }
  }
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: Invalid JSON" } },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (Array.isArray(parsedBody)) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "JSON-RPC batches are not supported." } },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return { parsedBody };
}

async function handleMcpRequest(request: Request) {
  try {
    const config = getMcpConfig();

    if (!config) {
      return jsonError(503, "MCP configuration is incomplete.");
    }

    const expected = new URL(config.serverUrl);
    const host = request.headers.get("host");
    const origin = request.headers.get("origin");
    if (!host || host.toLowerCase() !== expected.host.toLowerCase() ||
        (origin !== null && origin !== expected.origin)) {
      return jsonError(403, "Invalid host or origin.");
    }
    const auth = await authenticateMcpRequest(request);
    await enforceMcpRateLimit(auth);
    const body = await singleRpcBody(request);
    if (body instanceof Response) return body;
    const handler = createMcpHandler(
      () => createContentMcpServer(auth, new URL(request.url).searchParams.get("codemode") === "true"),
      { legacy: "stateless", responseMode: "json", maxRequestBodySize: 64 * 1024 },
    );

    try {
      const response = await handler.fetch(request, {
        ...body,
        authInfo: {
          token: auth.token,
          clientId: auth.clientId,
          scopes: config.scopes,
          expiresAt: auth.expiresAt,
          resource: new URL(config.serverUrl),
          extra: { userId: auth.userId },
        },
      });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    } finally {
      await handler.close();
    }
  } catch (error) {
    if (error instanceof McpAuthError) {
      return jsonError(
        error.status,
        error.message,
        error.status === 401 || error.status === 403 ? getMcpAuthHeaders(error.status) : undefined,
      );
    }

    return jsonError(500, "Unable to process MCP request.");
  }
}

export const GET = handleMcpRequest;
export const POST = handleMcpRequest;
export const DELETE = handleMcpRequest;
