import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), rate: vi.fn(), listScripts: vi.fn(), createScript: vi.fn(), audit: vi.fn(),
}));
vi.mock("@/lib/mcp/auth", async (original) => {
  const actual = await original<typeof import("@/lib/mcp/auth")>();
  return { ...actual, authenticateMcpRequest: mocks.auth, enforceMcpRateLimit: mocks.rate };
});
vi.mock("@/lib/mcp/config", () => ({
  getMcpConfig: () => ({
    serverUrl: "https://contentos.example.com/mcp",
    scopes: ["openid"], resourceMetadataUrl: "https://contentos.example.com/.well-known/oauth-protected-resource/mcp",
  }),
}));
vi.mock("@/lib/mcp/audit", () => ({ writeMcpAuditEvent: mocks.audit }));
vi.mock("@/lib/mcp/scripts", () => ({
  listMcpScripts: mocks.listScripts, createMcpScript: mocks.createScript,
  updateMcpScript: vi.fn(), getMcpScript: vi.fn(), listMcpScriptWorkflowColumns: vi.fn(),
}));

import { McpAuthError } from "@/lib/mcp/auth";
import { POST } from "./route";

const host = "contentos.example.com";
function request(method: string, params: Record<string, unknown>, options: { modern?: boolean; code?: boolean; headers?: Record<string, string> } = {}) {
  const meta = options.modern ? {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {},
    "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
  } : undefined;
  const headers: Record<string, string> = {
    host, accept: "application/json, text/event-stream", "content-type": "application/json",
    authorization: "Bearer token", ...options.headers,
  };
  if (options.modern) {
    headers["mcp-protocol-version"] = "2026-07-28";
    headers["mcp-method"] = method;
    if (typeof params.name === "string") headers["mcp-name"] = params.name;
  }
  return new Request(`https://${host}/mcp${options.code ? "?codemode=true" : ""}`, {
    method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, ...(meta ? { _meta: meta } : {}) } }),
  });
}
async function payload(response: Response) {
  const body = await response.text();
  return JSON.parse(response.headers.get("content-type")?.includes("text/event-stream")
    ? body.split("\n").find((line) => line.startsWith("data: "))!.slice(6) : body);
}

describe("MCP endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ userId: "u", clientId: "c", token: "token" });
    mocks.listScripts.mockResolvedValue([{ id: "script" }]);
    mocks.createScript.mockResolvedValue({ id: "new" });
  });

  it.each([false, true])("serves both modes over real %s-era RPC", async (modern) => {
    if (!modern) {
      const init = await POST(request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } }));
      expect((await payload(init)).result.protocolVersion).toBe("2025-11-25");
    } else {
      const discover = await POST(request("server/discover", {}, { modern }));
      expect((await payload(discover)).result.resultType).toBe("complete");
    }
    for (const code of [false, true]) {
      const listed = await POST(request("tools/list", {}, { modern, code }));
      expect(listed.headers.get("cache-control")).toBe("private, no-store");
      const names = (await payload(listed)).result.tools.map((item: { name: string }) => item.name);
      expect(code ? names : names.includes("list_scripts")).toEqual(code ? ["search", "execute"] : true);
      const called = await POST(request("tools/call", {
        name: code ? "execute" : "list_scripts",
        arguments: code ? { steps: [{ operation: "list_scripts", input: {} }] } : {},
      }, { modern, code }));
      expect((await payload(called)).result.isError).not.toBe(true);
    }
    expect(mocks.listScripts).toHaveBeenCalledTimes(2);
    expect(mocks.audit).toHaveBeenCalledTimes(2);
  });

  it("validates all steps before dispatch, refuses writes in a batch and never dispatches recursive operations", async () => {
    for (const steps of [
      [{ operation: "list_scripts", input: {} }, { operation: "list_scripts", input: { limit: 500 } }],
      [{ operation: "list_scripts", input: {} }, { operation: "create_script", input: { agentName: "agent" } }],
      [{ operation: "execute", input: {} }],
      [{ operation: "decide_transcript_link", input: { approve: true } }],
      [{ operation: "list_scripts", input: {} }, { operation: "unlink_transcript", input: {
        sourceId: "11111111-1111-4111-8111-111111111111", targetId: "22222222-2222-4222-8222-222222222222", reason: "Otra versión",
      } }],
      [{ operation: "list_scripts", input: { unwanted: true } }],
      Array.from({ length: 7 }, () => ({ operation: "list_scripts", input: {} })),
    ]) {
      const result = await payload(await POST(request("tools/call", { name: "execute", arguments: { steps } }, { code: true })));
      expect(result.result?.isError || result.error).toBeTruthy();
    }
    expect(mocks.listScripts).not.toHaveBeenCalled();
    expect(mocks.createScript).not.toHaveBeenCalled();
  });

  it("permits exactly one explicit write and caps composed input and output", async () => {
    const call = (steps: unknown[]) => POST(request("tools/call", {
      name: "execute", arguments: { steps },
    }, { code: true }));
    const written = await payload(await call([{ operation: "create_script", input: { agentName: "agent" } }]));
    expect(written.result.isError).not.toBe(true);
    expect(mocks.createScript).toHaveBeenCalledTimes(1);
    const tooLarge = await payload(await call([{ operation: "create_script", input: { agentName: "agent", content: "x".repeat(50000) } }]));
    expect(tooLarge.result.isError).toBe(true);
    expect(mocks.createScript).toHaveBeenCalledTimes(1);
    mocks.listScripts.mockResolvedValue([{ text: "x".repeat(300000) }]);
    const output = await payload(await call([{ operation: "list_scripts", input: {} }]));
    expect(output.result.isError).toBe(true);
    expect(JSON.stringify(output).length).toBeLessThan(1000);
  });

  it.each([false, true])("propagates step failures and write uncertainty in %s-era RPC", async (modern) => {
    const call = async (steps: unknown[]) => payload(await POST(request("tools/call", {
      name: "execute", arguments: { steps },
    }, { modern, code: true })));
    mocks.listScripts.mockResolvedValueOnce([{ id: "first" }]).mockRejectedValueOnce(new Error("secret detail"));
    const readFailure = await call([
      { operation: "list_scripts", input: {} }, { operation: "list_scripts", input: {} },
      { operation: "list_scripts", input: {} },
    ]);
    const partial = JSON.parse(readFailure.result.content[0].text);
    expect(readFailure.result.isError).toBe(true);
    expect(partial).toMatchObject({ reason: "step_failed", failedStep: 1, sideEffects: "none" });
    expect(partial.results).toHaveLength(2);
    expect(mocks.listScripts).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(readFailure)).not.toContain("secret detail");

    mocks.createScript.mockRejectedValueOnce(new Error("private backend data"));
    const failedWrite = await call([{ operation: "create_script", input: { agentName: "agent" } }]);
    expect(failedWrite.result.isError).toBe(true);
    expect(JSON.parse(failedWrite.result.content[0].text)).toMatchObject({ reason: "step_failed", sideEffects: "possible", failedStep: 0 });
    expect(JSON.stringify(failedWrite)).not.toContain("private backend data");

    mocks.createScript.mockResolvedValueOnce({ content: "x".repeat(300000) });
    const largeWrite = await call([{ operation: "create_script", input: { agentName: "agent" } }]);
    expect(largeWrite.result.isError).toBe(true);
    expect(JSON.parse(largeWrite.result.content[0].text)).toMatchObject({
      reason: "output_limit", sideEffects: "confirmed", omittedResults: 1, results: [],
    });
    expect(JSON.stringify(largeWrite).length).toBeLessThan(1000);
  });

  it("preserves earlier results when a later read exceeds the output budget", async () => {
    mocks.listScripts.mockResolvedValueOnce([{ id: "first" }]).mockResolvedValueOnce([{ text: "x".repeat(300000) }]);
    const result = await payload(await POST(request("tools/call", { name: "execute", arguments: { steps: [
      { operation: "list_scripts", input: {} }, { operation: "list_scripts", input: {} },
    ] } }, { code: true })));
    expect(result.result.isError).toBe(true);
    const details = JSON.parse(result.result.content[0].text);
    expect(details).toMatchObject({ reason: "output_limit", failedStep: 1, sideEffects: "none", omittedResults: 1 });
    expect(details.results).toHaveLength(1);
  });

  it.each([false, true])("publishes strict input schemas and sanitized errors in %s-era RPC", async (modern) => {
    const search = await payload(await POST(request("tools/call", { name: "search", arguments: { query: "script" } }, { code: true, modern })));
    const catalog = JSON.parse(search.result.content[0].text);
    expect(catalog.some((op: { name: string }) => op.name === "get_script")).toBe(true);
    expect(catalog.some((op: { name: string }) => op.name === "list_script_workflow_columns")).toBe(true);
    expect(catalog.every((op: { name: string }) => !op.name.startsWith("prospectsos_"))).toBe(true);
    const list = catalog.find((op: { name: string }) => op.name === "list_scripts").inputSchema;
    expect(list.required ?? []).not.toContain("limit");
    expect(list.properties.limit.default).toBe(20);
    expect(list.additionalProperties).toBe(false);
    const ordinary = await payload(await POST(request("tools/list", {}, { modern })));
    const update = ordinary.result.tools.find((op: { name: string }) => op.name === "update_script");
    expect(update.annotations.destructiveHint).toBe(true);
    expect(update.description).toContain("reemplaza el documento completo");
    const composed = await payload(await POST(request("tools/list", {}, { modern, code: true })));
    expect(composed.result.tools.find((op: { name: string }) => op.name === "execute").annotations.destructiveHint).toBe(true);
    mocks.listScripts.mockRejectedValue(new Error("secret backend detail"));
    const failed = await payload(await POST(request("tools/call", { name: "list_scripts", arguments: {} })));
    expect(JSON.stringify(failed)).not.toContain("secret backend detail");
    expect(failed.result.isError).toBe(true);
  });

  it.each([false, true])("rejects JSON-RPC batches without dispatch in %s composition mode", async (code) => {
    const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: {
      name: code ? "execute" : "create_script",
      arguments: code ? { steps: [{ operation: "create_script", input: { agentName: "agent" } }] } : { agentName: "agent" },
    } };
    for (const batch of [[], [call], [call, { ...call, id: 2 }]]) {
      const response = await POST(new Request(`https://${host}/mcp${code ? "?codemode=true" : ""}`, {
        method: "POST", headers: { host, accept: "application/json, text/event-stream", "content-type": "application/json" },
        body: JSON.stringify(batch),
      }));
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe(-32600);
    }
    expect(mocks.createScript).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.rate).toHaveBeenCalledTimes(3);
  });

  it.each([false, true])("accepts a single UTF-8 BOM RPC in %s-era", async (modern) => {
    const original = request("tools/call", { name: "list_scripts", arguments: {} }, { modern });
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(await original.text())]);
    const response = await POST(new Request(original.url, { method: "POST", headers: original.headers, body: bytes }));
    expect(response.status).toBe(200);
    expect((await payload(response)).result.isError).not.toBe(true);
    expect(mocks.listScripts).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("rejects BOM-prefixed batches before dispatch in %s composition mode", async (code) => {
    const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: {
      name: code ? "execute" : "create_script",
      arguments: code ? { steps: [{ operation: "create_script", input: { agentName: "agent" } }] } : { agentName: "agent" },
    } };
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(JSON.stringify([call, call]))]);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, 1));
        controller.enqueue(bytes.subarray(1, 2));
        controller.enqueue(bytes.subarray(2));
        controller.close();
      },
    });
    const response = await POST(new Request(`https://${host}/mcp${code ? "?codemode=true" : ""}`, {
      method: "POST", headers: { host, accept: "application/json, text/event-stream", "content-type": "application/json" },
      body, duplex: "half",
    } as RequestInit));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe(-32600);
    expect(mocks.createScript).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("rejects malformed UTF-8 instead of accepting replacement characters in valid JSON", async () => {
    const bytes = Buffer.concat([
      Buffer.from('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"create_script","arguments":{"agentName":"'),
      Buffer.from([0xc3, 0x28]), Buffer.from('"}}}'),
    ]);
    const response = await POST(new Request(`https://${host}/mcp`, {
      method: "POST", headers: { host, accept: "application/json, text/event-stream", "content-type": "application/json" },
      body: bytes,
    }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe(-32700);
    expect(mocks.createScript).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("limits streaming bodies without Content-Length and rejects streamed batches", async () => {
    const stream = (chunks: string[]) => new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    });
    const streamed = (chunks: string[]) => new Request(`https://${host}/mcp`, {
      method: "POST", headers: { host, accept: "application/json, text/event-stream", "content-type": "application/json" },
      body: stream(chunks), duplex: "half",
    } as RequestInit);
    expect((await POST(streamed([" ".repeat(40000), " ".repeat(25537)]))).status).toBe(413);
    expect((await POST(streamed([" ", "[", '{"jsonrpc":"2.0","id":1,"method":"tools/list"}', "]"]))).status).toBe(400);
    const call = '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}';
    const atLimit = await POST(streamed([call, " ".repeat(65536 - call.length)]));
    expect(atLimit.status).toBe(200);
    expect((await payload(atLimit)).result.tools.length).toBeGreaterThan(0);
    expect(mocks.listScripts).not.toHaveBeenCalled();
    expect(mocks.createScript).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([
    { host: "evil.example" }, { origin: "https://evil.example" },
    { origin: "null" }, { host: "evil.example", "x-forwarded-host": host },
  ])("rejects bad authority or origin without trusting forwarding headers: %o", async (headers) => {
    const response = await POST(request("tools/list", {}, { headers }));
    expect(response.status).toBe(403);
    expect(mocks.auth).not.toHaveBeenCalled();
  });

  it("preserves auth errors and rate limiting in front of the handler", async () => {
    mocks.auth.mockRejectedValueOnce(new McpAuthError(401, "Invalid bearer token."));
    const response = await POST(request("tools/list", {}));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toMatch(/^Bearer resource_metadata="[^"]+", scope="openid"$/);
    expect(mocks.rate).not.toHaveBeenCalled();
    mocks.auth.mockRejectedValueOnce(new McpAuthError(403, "Forbidden."));
    const forbidden = await POST(request("tools/list", {}));
    expect(forbidden.headers.get("www-authenticate")).toMatch(/^Bearer error="insufficient_scope", resource_metadata=/);
    mocks.rate.mockRejectedValueOnce(new McpAuthError(429, "Too many MCP requests."));
    expect((await POST(request("tools/list", {}))).status).toBe(429);
  });

  it("rejects oversized and malformed bodies before any tool invocation", async () => {
    const oversized = new Request(`https://${host}/mcp`, {
      method: "POST", headers: { host, accept: "application/json, text/event-stream", "content-type": "application/json" },
      body: "x".repeat(65537),
    });
    expect((await POST(oversized)).status).toBe(413);
    const malformed = new Request(`https://${host}/mcp`, {
      method: "POST", headers: { host, accept: "application/json, text/event-stream", "content-type": "application/json" },
      body: "{",
    });
    const response = await POST(malformed);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe(-32700);
    expect(mocks.listScripts).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
