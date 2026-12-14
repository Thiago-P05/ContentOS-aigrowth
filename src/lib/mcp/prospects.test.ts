import { createMcpHandler } from "@modelcontextprotocol/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { McpAuthContext } from "@/lib/mcp/auth";
import { prospectsTools, type ProspectsAction } from "@/lib/mcp/prospects-contract";

const proposalRpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ rpc: proposalRpc }) }));

const mocks = vi.hoisted(() => ({
  writeMcpAuditEvent: vi.fn(), getMcpScript: vi.fn(), listMcpScriptWorkflowColumns: vi.fn(),
  listMcpConnections: vi.fn(), listMcpScripts: vi.fn(), createMcpScript: vi.fn(), updateMcpScript: vi.fn(),
  getMcpBusinessBrief: vi.fn(), searchMcpContent: vi.fn(), getMcpContentDetail: vi.fn(),
  getMcpTranscript: vi.fn(), getMcpThumbnail: vi.fn(), getMcpPerformanceOverview: vi.fn(), getMcpScriptContext: vi.fn(),
}));
vi.mock("@/lib/mcp/content", () => mocks);
vi.mock("@/lib/mcp/scripts", () => mocks);
vi.mock("@/lib/mcp/audit", () => mocks);

import { callProspectsTool } from "@/lib/mcp/prospects";
import { createContentMcpServer } from "@/lib/mcp/server";

const source = "11111111-1111-4111-8111-111111111111";
const lead = "33333333-3333-4333-8333-333333333333";
const operationId = "44444444-4444-4444-8444-444444444444";
const url = "https://prospects.example.com/api/integrations/contentos/tools";
const key = "a".repeat(64);
const auth: McpAuthContext = { userId: source, clientId: "origin-client", token: "must-never-leave-contentos", expiresAt: undefined };
const success = { isError: false, content: [{ type: "text", text: JSON.stringify({ result: { id: lead }, replayed: false }) }] };
const originalNames = ["list_connections", "list_scripts", "create_script", "update_script", "get_business_brief", "search_content", "get_content_detail", "get_content_transcript", "get_content_thumbnail", "get_performance_overview", "get_script_context", "get_script", "list_script_workflow_columns", "find_related_content", "get_content_comparison", "get_video_frames", "link_transcript", "unlink_transcript", "list_transcript_links"];
const fetchMock = vi.fn<typeof fetch>();

async function rpc(method: string, params: Record<string, unknown>, actor = auth) {
  const handler = createMcpHandler(() => createContentMcpServer(actor));
  try {
    const response = await handler.fetch(new Request("https://contentos.example.com/mcp", {
      method: "POST", headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }));
    expect(response.status).toBe(200);
    const text = await response.text();
    return JSON.parse(response.headers.get("content-type")?.includes("text/event-stream")
      ? text.split("\n").find((line) => line.startsWith("data: "))!.slice(6) : text);
  } finally {
    await handler.close();
  }
}

describe("composed ContentOS MCP", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("CONTENTOS_BRIDGE_URL", url);
    vi.stubEnv("CONTENTOS_BRIDGE_KEY", key);
    vi.stubEnv("CONTENTOS_BRIDGE_SOURCE_USER_ID", source);
    vi.stubEnv("CONTENTOS_BRIDGE_ALLOW_LOCAL_HTTP", "false");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementation(async () => Response.json(success));
    mocks.listMcpConnections.mockResolvedValue([]);
    mocks.listMcpScripts.mockResolvedValue([]);
    mocks.searchMcpContent.mockResolvedValue([]);
    mocks.getMcpScriptContext.mockResolvedValue({ references: [] });
    mocks.getMcpThumbnail.mockResolvedValue({ data: "aGVsbG8=", mimeType: "image/png", contentId: lead, sourceUrl: "https://example.com/test.png" });
    for (const name of ["createMcpScript", "updateMcpScript", "getMcpBusinessBrief", "getMcpContentDetail", "getMcpTranscript", "getMcpPerformanceOverview"] as const) {
      mocks[name].mockResolvedValue({ id: lead });
    }
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("only proposes links with four observations; the MCP cannot decide or spoof attribution", async () => {
    proposalRpc.mockResolvedValue({ data: operationId, error: null });
    const input = { sourceId: source, targetId: lead, duration: "84 y 85 s", publicationDate: "mismo día",
      text: "OPENCODE", visual: "miniaturas similares", approve: true, clientId: "forged", userId: lead };
    const response = await rpc("tools/call", { name: "link_transcript", arguments: input });
    expect(response.result.isError).not.toBe(true);
    expect(response.result.content[0].text).toContain("pending");
    expect(proposalRpc).toHaveBeenCalledWith("propose_transcript_link", {
      p_owner_id: source, p_client_id: auth.clientId, p_source_id: source, p_target_id: lead,
      p_action: "link", p_reason: expect.stringContaining("Visual: miniaturas similares"),
    });
    await rpc("tools/call", { name: "decide_transcript_link", arguments: { requestId: operationId, approve: true } });
    await rpc("tools/call", { name: "link_transcript", arguments: { ...input, visual: "" } });
    await rpc("tools/call", { name: "link_transcript", arguments: { ...input, targetId: source } });
    expect(proposalRpc).toHaveBeenCalledTimes(1);
    expect(mocks.writeMcpAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ toolName: "link_transcript", status: "success" }));
  });

  it("never unlinks directly over MCP", async () => {
    proposalRpc.mockResolvedValue({ data: operationId, error: null });
    const response = await rpc("tools/call", { name: "unlink_transcript",
      arguments: { sourceId: source, targetId: lead, reason: "audio editado" } });
    expect(response.result.content[0].text).toContain("pending");
    expect(proposalRpc).toHaveBeenCalledWith("propose_transcript_link", expect.objectContaining({ p_action: "unlink" }));
    expect(proposalRpc).toHaveBeenCalledTimes(1);
  });

  it("registers ContentOS plus namespaced tools over the real SDK transport", async () => {
    const payload = await rpc("tools/list", {});
    expect(payload.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
      ...originalNames, ...Object.keys(prospectsTools).map((name) => `prospectsos_${name}`),
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("publishes account as editable but not sortable over tools/list", async () => {
    const payload = await rpc("tools/list", {});
    const update = payload.result.tools.find((tool: { name: string }) => tool.name === "prospectsos_update_lead");
    const list = payload.result.tools.find((tool: { name: string }) => tool.name === "prospectsos_list_leads");
    expect(update.inputSchema.properties.field.enum).toEqual([...prospectsTools.list_leads.schema.shape.sortBy.unwrap().options, "account"]);
    expect(list.inputSchema.properties.sortBy.enum).not.toContain("account");
    expect(update.description).toContain("cuenta-1 o cuenta-2");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts account updates without transforming the account slug or operationId", () => {
    const input = { operationId, channel: "whatsapp", leadId: lead, field: "account", value: "cuenta-2" };
    expect(prospectsTools.update_lead.schema.parse(input)).toEqual(input);
  });

  it.each([
    "lodging", "contact", "destination", "noContact", "codeError", "openedAt", "seenAt", "vslAt",
    "agendaAt", "meetingAt", "fup1OpenedAt", "fup1VslAt", "fup1AgendaAt", "fup2OpenedAt",
    "fup2VslAt", "fup2AgendaAt", "invalid", "country", "province", "city", "state",
  ])("preserves the previous editable and sortable field %s", (field) => {
    expect(prospectsTools.update_lead.schema.safeParse({ operationId, channel: "gmail", leadId: lead, field, value: "test" }).success).toBe(true);
    expect(prospectsTools.list_leads.schema.safeParse({ channel: "gmail", account: "cuenta-1", sortBy: field }).success).toBe(true);
  });

  it.each(["URL", "KEY", "SOURCE_USER_ID"])("keeps the original eleven available and disables delegation without %s", async (name) => {
    vi.stubEnv(`CONTENTOS_BRIDGE_${name}`, "");
    const payload = await rpc("tools/list", {});
    expect(payload.result.tools.map((tool: { name: string }) => tool.name)).toEqual(originalNames);
    expect((await callProspectsTool(auth, "get_dashboard_overview", {})).isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not expose delegated tools to an unmapped authenticated ContentOS user", async () => {
    const actor = { ...auth, userId: lead };
    expect((await rpc("tools/list", {}, actor)).result.tools).toHaveLength(originalNames.length);
    expect((await callProspectsTool(actor, "get_dashboard_overview", {})).isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    "http://prospects.example.com/api/integrations/contentos/tools",
    "https://user:password@prospects.example.com/api/integrations/contentos/tools",
    `${url}?action=delete`, `${url}#fragment`, `${url}/other`,
    "https://prospects.example.com:8443/api/integrations/contentos/tools",
  ])("fails closed on unsafe backend configuration %s", async (backend) => {
    vi.stubEnv("CONTENTOS_BRIDGE_URL", backend);
    expect((await callProspectsTool(auth, "get_dashboard_overview", {})).isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows HTTP only for explicitly configured loopback development", async () => {
    vi.stubEnv("CONTENTOS_BRIDGE_URL", "http://localhost:3100/api/integrations/contentos/tools");
    expect((await callProspectsTool(auth, "get_dashboard_overview", {})).isError).toBe(true);
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("CONTENTOS_BRIDGE_ALLOW_LOCAL_HTTP", "true");
    expect((await callProspectsTool(auth, "get_dashboard_overview", {})).isError).toBe(false);
    vi.stubEnv("NODE_ENV", "production");
    expect((await callProspectsTool(auth, "get_dashboard_overview", {})).isError).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["get_dashboard_overview", { month: "2026-09" }],
    ["get_geography_overview", {}],
    ["list_leads", { channel: "gmail", account: "cuenta-1", pageSize: 10 }],
    ["get_lead", { channel: "gmail", leadId: lead }],
    ["create_lead", { operationId, channel: "gmail", account: "cuenta-1", lodgingName: "Test hotel" }],
    ["update_lead", { operationId, channel: "gmail", leadId: lead, field: "country", value: "Argentina" }],
    ["update_lead", { operationId, channel: "whatsapp", leadId: lead, field: "account", value: "cuenta-2" }],
    ["add_lead_note", { operationId, channel: "gmail", leadId: lead, note: "Test note" }],
  ])("forwards %s once with service auth, immutable attribution, and unchanged operationId", async (action, input) => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const payload = await rpc("tools/call", { name: `prospectsos_${action}`, arguments: input });
    expect(payload.result).toEqual(success);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [target, options] = fetchMock.mock.calls[0];
    expect(target).toBe(url);
    expect(options).toMatchObject({ method: "POST", redirect: "error", cache: "no-store" });
    expect(timeout).toHaveBeenCalledWith(30000);
    expect(JSON.parse(options!.body as string)).toEqual({ action, input });
    expect(new Headers(options!.headers).get("x-contentos-service-key")).toBe(key);
    expect(new Headers(options!.headers).get("x-contentos-user-id")).toBe(source);
    expect(new Headers(options!.headers).get("x-contentos-client-id")).toBe(auth.clientId);
    expect(new Headers(options!.headers).has("authorization")).toBe(false);
    expect(JSON.stringify(options)).not.toContain(auth.token);
  });

  it.each([
    ["get_dashboard_overview", { actor: source }],
    ["get_geography_overview", { backendUrl: "https://other.example.com" }],
    ["list_leads", { channel: "gmail", account: "cuenta-1", pageSize: 51 }],
    ["list_leads", { channel: "gmail", account: "cuenta-1", sortBy: "account" }],
    ["get_lead", { channel: "gmail", leadId: "invalid" }],
    ["create_lead", { channel: "gmail", account: "cuenta-1", lodgingName: "Missing operation ID" }],
    ["update_lead", { operationId, channel: "gmail", leadId: lead, field: "sql", value: "select 1" }],
    ["add_lead_note", { operationId, channel: "gmail", leadId: lead, note: " " }],
    ["__proto__", {}], ["delete_lead", {}],
  ])("rejects invalid action/input for %s before forwarding", async (action, input) => {
    expect((await callProspectsTool(auth, action as ProspectsAction, input)).isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps escaped valid input within the encoded request byte budget", async () => {
    const payload = {
      operationId, channel: "gmail", account: "cuenta-1",
      lodgingName: "\u0001".repeat(300), lodgingType: "\u0001".repeat(300), contactName: "\u0001".repeat(300), destination: "\u0001".repeat(300),
    };
    // The schema caps and encoded-byte budget apply independently.
    expect((await callProspectsTool(auth, "create_lead", payload)).isError).toBe(false);
    expect(Buffer.byteLength(fetchMock.mock.calls[0][1]!.body as string)).toBeLessThan(32768);
  });

  it.each([401, 403, 400, 500, 502, 503, 302])("turns HTTP %s into a safe MCP failure without retrying", async (status) => {
    fetchMock.mockResolvedValue(new Response("private backend error", { status }));
    const result = await callProspectsTool(auth, "create_lead", { operationId, channel: "gmail", account: "cuenta-1", lodgingName: "Test" });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("private backend error");
    expect(JSON.stringify(result)).toContain("operationId");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    { isError: true, content: [{ type: "text", text: "private error" }] },
    { success: true }, { ...success, unexpected: "metadata" }, { isError: false, content: [] },
  ])("rejects malformed or failed backend tool results", async (body) => {
    fetchMock.mockResolvedValue(Response.json(body));
    expect((await callProspectsTool(auth, "get_dashboard_overview", {})).isError).toBe(true);
  });

  it("rejects invalid JSON, non-JSON, and oversized response streams", async () => {
    for (const response of [new Response("{", { headers: { "Content-Type": "application/json" } }), new Response("html"), new Response("x".repeat(2 * 1024 * 1024 + 1), { headers: { "Content-Type": "application/json" } })]) {
      fetchMock.mockResolvedValueOnce(response);
      expect((await callProspectsTool(auth, "get_dashboard_overview", {})).isError).toBe(true);
    }
  });

  it("sanitizes timeouts and network exceptions without logging secrets or retrying", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnLog = vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockRejectedValue(new Error(`timeout ${key} ${auth.token}`));
    const result = await callProspectsTool(auth, "get_dashboard_overview", {});
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain(key);
    expect(JSON.stringify(result)).not.toContain(auth.token);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(errorLog).not.toHaveBeenCalled();
    expect(warnLog).not.toHaveBeenCalled();
  });

  it("returns an MCP tool error over the real transport when a backend write fails", async () => {
    fetchMock.mockResolvedValue(new Response("private database failure", { status: 502 }));
    const response = await rpc("tools/call", { name: "prospectsos_create_lead", arguments: { operationId, channel: "gmail", account: "cuenta-1", lodgingName: "Test" } });
    expect(response.result.isError).toBe(true);
    expect(JSON.stringify(response)).not.toContain("private database failure");
    expect(JSON.stringify(response)).toContain("operationId");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["list_connections", {}, "listMcpConnections"],
    ["list_scripts", {}, "listMcpScripts"],
    ["create_script", { agentName: "Test agent" }, "createMcpScript"],
    ["update_script", { scriptId: lead, title: "Updated" }, "updateMcpScript"],
    ["get_business_brief", { connectionId: lead }, "getMcpBusinessBrief"],
    ["search_content", {}, "searchMcpContent"],
    ["get_content_detail", { contentId: lead }, "getMcpContentDetail"],
    ["get_content_transcript", { contentId: lead }, "getMcpTranscript"],
    ["get_content_thumbnail", { contentId: lead }, "getMcpThumbnail"],
    ["get_performance_overview", {}, "getMcpPerformanceOverview"],
    ["get_script_context", { topic: "Topic", platform: "instagram", connectionId: lead }, "getMcpScriptContext"],
  ])("keeps original tool %s and its existing audit path intact", async (name, input, handler) => {
    const response = await rpc("tools/call", { name, arguments: input });
    expect(response.result.isError).not.toBe(true);
    expect(mocks[handler as keyof typeof mocks]).toHaveBeenCalledTimes(1);
    expect(mocks.writeMcpAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ userId: source, clientId: auth.clientId, toolName: name, status: "success" }));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
