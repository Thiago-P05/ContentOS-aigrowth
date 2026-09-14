import "server-only";

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { McpAuthContext } from "@/lib/mcp/auth";
import { prospectsTools, type ProspectsAction } from "@/lib/mcp/prospects-contract";

const configSchema = z.object({
  url: z.url(), key: z.string().regex(/^[a-f0-9]{64}$/), sourceUserId: z.uuid(),
});
const responseSchema = z.object({
  isError: z.literal(false),
  content: z.array(z.object({ type: z.literal("text"), text: z.string() }).strict()).min(1),
}).strict();

function getConfig(auth: McpAuthContext) {
  const parsed = configSchema.safeParse({
    url: process.env.PROSPECTSOS_BRIDGE_URL,
    key: process.env.PROSPECTSOS_BRIDGE_KEY,
    sourceUserId: process.env.PROSPECTSOS_BRIDGE_SOURCE_USER_ID,
  });
  if (!parsed.success || parsed.data.sourceUserId !== auth.userId ||
      !/^[A-Za-z0-9._:-]{1,200}$/.test(auth.clientId)) return null;
  const url = new URL(parsed.data.url);
  const localDevelopment = process.env.NODE_ENV === "development" &&
    process.env.PROSPECTSOS_BRIDGE_ALLOW_LOCAL_HTTP === "true" &&
    url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((!localDevelopment && (url.protocol !== "https:" || url.port)) || url.username || url.password || url.search || url.hash ||
      url.pathname !== "/api/integrations/contentos/tools") return null;
  return { ...parsed.data, url: url.href };
}

function failure() {
  return {
    isError: true,
    content: [{ type: "text" as const, text: "No se pudo confirmar el resultado de prospectsOS. Si era una escritura, conserva el mismo operationId y los mismos datos; verifica el estado antes de intentar otra operacion." }],
  };
}

async function readResponse(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("body");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) throw new Error("size");
      chunks.push(value);
    }
    return responseSchema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

export async function callProspectsTool(auth: McpAuthContext, action: ProspectsAction, input: unknown) {
  try {
    const config = getConfig(auth);
    if (!config || !Object.hasOwn(prospectsTools, action)) return failure();
    const parsed = prospectsTools[action].schema.parse(input);
    const body = JSON.stringify({ action, input: parsed });
    if (Buffer.byteLength(body) > 32768) return failure();
    // Exactly one attempt; never forward the incoming OAuth token or follow redirects.
    const response = await fetch(config.url, {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(30000),
      headers: {
        "Content-Type": "application/json",
        "x-contentos-service-key": config.key,
        "x-contentos-user-id": auth.userId,
        "x-contentos-client-id": auth.clientId,
      },
      body,
    });
    if (response.status !== 200 || response.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      void response.body?.cancel().catch(() => undefined);
      return failure();
    }
    return await readResponse(response);
  } catch {
    // Exceptions may contain URLs, credentials, response bodies, or database details.
    return failure();
  }
}

export function registerProspectsTools(server: McpServer, auth: McpAuthContext) {
  if (!getConfig(auth)) return;
  for (const action of Object.keys(prospectsTools) as ProspectsAction[]) {
    const tool = prospectsTools[action];
    server.registerTool(`prospectsos_${action}`, {
      description: tool.description,
      inputSchema: tool.schema,
      annotations: { readOnlyHint: tool.readOnly, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, (input: unknown) => callProspectsTool(auth, action, input));
  }
}
