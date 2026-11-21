import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONTENT_ANALYSIS_PROMPT } from "@/lib/ai/prompts/base";
import { GET, PATCH } from "./route";

const { getClaims, getAdmin } = vi.hoisted(() => ({
  getClaims: vi.fn(),
  getAdmin: vi.fn(),
}));

vi.mock("@/lib/env", () => ({
  env: { APP_URL: "https://app.example", ALLOWED_USER_ID: "owner-id" },
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ auth: { getClaims } }),
}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: getAdmin }));

const url = "https://app.example/api/agents/content-analysis/prompt";
const defaultConfig = { prompt: DEFAULT_CONTENT_ANALYSIS_PROMPT, isCustomized: false };
const dataFetch = vi.fn<typeof fetch>();

function patchRequest(body: string, origin = "https://app.example") {
  return new Request(url, {
    method: "PATCH", headers: { Origin: origin, "Content-Type": "application/json" }, body,
  });
}

describe("GET/PATCH del prompt de análisis", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    getClaims.mockReset().mockResolvedValue({ data: { claims: { sub: "owner-id" } }, error: null });
    dataFetch.mockReset();
    getAdmin.mockReset().mockReturnValue(createClient("https://db.example", "test-service-key", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: dataFetch },
    }));
  });

  afterEach(() => vi.restoreAllMocks());

  it.each([null, { sub: "not-owner" }])("rechaza sesiones no permitidas (%j) antes de acceder a datos", async (claims) => {
    getClaims.mockResolvedValue({ data: { claims }, error: null });
    expect((await GET(new Request(url))).status).toBe(401);
    expect((await PATCH(patchRequest('{"prompt":null}'))).status).toBe(401);
    expect(getAdmin).not.toHaveBeenCalled();
  });

  it.each(["", "https://other.example"])("requiere Origin propio para PATCH (%s)", async (origin) => {
    expect((await PATCH(patchRequest('{"prompt":null}', origin))).status).toBe(403);
    expect(getAdmin).not.toHaveBeenCalled();
  });

  it.each([
    "{", "null", "{}", "[]", '{"prompt":20}', '{"prompt":""}', '{"prompt":" \\n "}',
    '{"prompt":"x\\u0000"}', '{"prompt":"x\\ud800"}', '{"prompt":null,"id":2}',
    JSON.stringify({ prompt: "x".repeat(4001) }),
  ])("valida el body antes de escribir (caso %#)", async (body) => {
    const response = await PATCH(patchRequest(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: expect.any(String) });
    expect(getAdmin).not.toHaveBeenCalled();
  });

  it("lee el default sin fila, confirma el override y restaura el default con null", async () => {
    let row: { prompt: string | null } | undefined;
    dataFetch.mockImplementation(async (input, init) => {
      const endpoint = new URL(String(input));
      expect(endpoint.pathname).toBe("/rest/v1/content_analysis_prompt");
      expect(endpoint.searchParams.get("select")).toBe("prompt");
      if (init?.method === "POST") {
        const payload = JSON.parse(String(init.body));
        expect(payload.id).toBe(1);
        expect(endpoint.searchParams.get("on_conflict")).toBe("id");
        row = { prompt: payload.prompt };
        return Response.json(row);
      }
      expect(endpoint.searchParams.get("id")).toBe("eq.1");
      return Response.json(row ? [row] : []);
    });

    const initial = await GET(new Request(url));
    expect(initial.status).toBe(200);
    expect(initial.headers.get("cache-control")).toBe("private, no-store");
    expect(await initial.json()).toEqual(defaultConfig);

    const prompt = "Prioriza claridad.\nSé concreto.";
    const custom = { prompt, isCustomized: true };
    const saved = await PATCH(patchRequest(JSON.stringify({ prompt: `  ${prompt}  ` })));
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual(custom);
    expect(await (await GET(new Request(url))).json()).toEqual(custom);

    const reset = await PATCH(patchRequest('{"prompt":null}'));
    expect(reset.status).toBe(200);
    expect(row).toEqual({ prompt: null });
    expect(await reset.json()).toEqual(defaultConfig);
    expect(await (await GET(new Request(url))).json()).toEqual(defaultConfig);
  });

  it.each([
    { code: "PGRST205", message: "Could not find the table in the schema cache" },
    { code: "42P01", message: 'relation "public.content_analysis_prompt" does not exist' },
  ])("degrada sólo la lectura cuando falta la tabla ($code)", async (error) => {
    dataFetch.mockImplementation(async () => Response.json(error, { status: 404 }));
    const read = await GET(new Request(url));
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(defaultConfig);
    for (const body of ['{"prompt":null}', '{"prompt":"Nuevo"}']) {
      const write = await PATCH(patchRequest(body));
      expect(write.status).toBe(503);
      expect(await write.json()).toEqual({ error: expect.any(String) });
    }
  });

  it.each([
    { code: "42501", message: "permission denied for relation content_analysis_prompt" },
    { code: "42P01", message: 'relation "public.unrelated" does not exist' },
    { code: "PGRST204", message: "column not in schema cache" },
    { code: "", message: "Network failure" },
  ])("no oculta otros errores ni devuelve detalles internos ($code)", async (error) => {
    dataFetch.mockImplementation(async () => Response.json(error, { status: 400 }));
    const read = await GET(new Request(url));
    expect(read.status).toBe(500);
    expect(await read.json()).toEqual({ error: "No se pudo leer el prompt de analisis." });
    const write = await PATCH(patchRequest('{"prompt":"Nuevo"}'));
    expect(write.status).toBe(500);
    expect(await write.json()).toEqual({ error: "No se pudo guardar el prompt de analisis." });
  });

  it("no confirma la escritura si Supabase no devuelve la fila solicitada", async () => {
    dataFetch.mockImplementation(async () => Response.json({ prompt: "Anterior" }));
    expect((await PATCH(patchRequest('{"prompt":"Nuevo"}'))).status).toBe(500);
  });
});
