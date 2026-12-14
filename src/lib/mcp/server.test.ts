import { createMcpHandler } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { createContentMcpServer } from "@/lib/mcp/server";

const requestHeaders = {
  Accept: "application/json, text/event-stream",
  "Content-Type": "application/json",
};

function rpcRequest(id: number, method: string, params: Record<string, unknown>) {
  return new Request("https://contentos.example.com/mcp", {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
}

describe("ContentOS MCP server", () => {
  it("anuncia los tools de consulta y escritura de guiones", async () => {
    const auth = {
      userId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      clientId: "test-client",
      token: "test-token",
      expiresAt: undefined,
    };
    async function dispatch(request: Request) {
      const handler = createMcpHandler(() => createContentMcpServer(auth));

      try {
        const response = await handler.fetch(request);
        const text = await response.text();
        return new Response(response.headers.get("content-type")?.includes("text/event-stream")
          ? text.split("\n").find((line) => line.startsWith("data: "))!.slice(6) : text,
        { status: response.status });
      } finally {
        await handler.close();
      }
    }

    const initialized = await dispatch(
        rpcRequest(1, "initialize", {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        }),
      );
    expect(initialized.status).toBe(200);

    const toolsResponse = await dispatch(rpcRequest(2, "tools/list", {}));
    const payload = await toolsResponse.json() as { result: { tools: Array<{ name: string; annotations?: { readOnlyHint?: boolean } }> } };

    expect(payload.result.tools.map((tool) => tool.name)).toEqual([
      "list_connections",
      "list_scripts",
      "create_script",
      "update_script",
      "get_business_brief",
      "search_content",
      "get_content_detail",
      "get_content_transcript",
      "get_content_thumbnail",
      "get_performance_overview",
      "get_script_context",
      "get_script",
      "list_script_workflow_columns",
      "find_related_content",
      "get_content_comparison",
      "get_video_frames",
      "link_transcript",
      "unlink_transcript",
      "list_transcript_links",
    ]);
    expect(payload.result.tools.find((tool) => tool.name === "list_scripts")?.annotations?.readOnlyHint).toBe(true);
    expect(payload.result.tools.find((tool) => tool.name === "create_script")?.annotations?.readOnlyHint).toBe(false);
    expect(payload.result.tools.find((tool) => tool.name === "update_script")?.annotations?.readOnlyHint).toBe(false);
  });
});
