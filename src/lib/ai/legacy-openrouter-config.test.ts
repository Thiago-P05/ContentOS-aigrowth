import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ from: vi.fn(), decrypt: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ from: mocks.from }) }));
vi.mock("@/lib/secure", () => ({ decryptSecret: mocks.decrypt }));
import { createLegacyOpenRouterConfigResolver, resolveLegacyOpenRouterConfig } from "./legacy-openrouter-config";

const owner = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const workspace = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
function query(result: unknown) {
  const q = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() };
  q.select.mockReturnValue(q); q.eq.mockReturnValue(q); q.maybeSingle.mockResolvedValue(result);
  return q;
}
describe("legacy workspace OpenRouter configuration", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("ALLOWED_USER_ID", owner);
    vi.stubEnv("CONTENTOS_LEGACY_WORKSPACE_ID", workspace);
    vi.stubEnv("SUPABASE_URL", "https://example.test");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
    vi.stubEnv("OPENROUTER_ANALYSIS_MODEL", "legacy/default");
  });
  afterEach(() => vi.unstubAllEnvs());
  it("does not query for noncanonical bindings", async () => {
    vi.stubEnv("ALLOWED_USER_ID", owner.toUpperCase());
    expect(await resolveLegacyOpenRouterConfig("analysis")).toEqual({ model: "legacy/default" });
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("checks owner and workspace before reading configuration or credentials", async () => {
    const binding = query({ data: null, error: null });
    mocks.from.mockReturnValueOnce(binding);
    expect(await resolveLegacyOpenRouterConfig("analysis")).toEqual({ model: "legacy/default" });
    expect(binding.eq).toHaveBeenCalledWith("id", workspace);
    expect(binding.eq).toHaveBeenCalledWith("owner_id", owner);
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });
  it("uses only the requested dedicated key and checks the encrypted envelope", async () => {
    const settings = query({ data: { openrouter_analysis_model: "vendor/model" }, error: null });
    const credential = query({ data: { ciphertext: "encrypted" }, error: null });
    mocks.from.mockReturnValueOnce(settings).mockReturnValueOnce(credential);
    mocks.decrypt.mockReturnValue(JSON.stringify({ version: 1, workspaceId: workspace, key: "OPENROUTER_API_KEY_ANALYSIS", value: "private" }));
    expect(await resolveLegacyOpenRouterConfig("analysis")).toEqual({ model: "vendor/model", apiKey: "private", explicitModel: true });
    expect(credential.eq).toHaveBeenCalledWith("key", "OPENROUTER_API_KEY_ANALYSIS");
    expect(settings.eq).toHaveBeenCalledWith("owner_id", owner);
  });
  it("fails closed on transient errors and decrypt failures", async () => {
    mocks.from.mockReturnValueOnce(query({ data: null, error: { code: "503", message: "service failure" } }));
    await expect(resolveLegacyOpenRouterConfig("analysis")).rejects.toThrow("Workspace configuration unavailable");
    mocks.from.mockReturnValueOnce(query({ data: { openrouter_analysis_model: null }, error: null }))
      .mockReturnValueOnce(query({ data: { ciphertext: "bad" }, error: null }));
    mocks.decrypt.mockImplementation(() => { throw new Error("secret"); });
    await expect(resolveLegacyOpenRouterConfig("analysis")).rejects.toThrow("Workspace configuration unavailable");
  });
  it("preserves legacy before the model migration", async () => {
    mocks.from.mockReturnValueOnce(query({ data: null, error: { code: "42703", message: "column openrouter_analysis_model does not exist" } }));
    expect(await resolveLegacyOpenRouterConfig("analysis")).toEqual({ model: "legacy/default" });
  });
  it("memoizes independently and lazily per run", async () => {
    const resolver = createLegacyOpenRouterConfigResolver();
    expect(mocks.from).not.toHaveBeenCalled();
    mocks.from.mockReturnValueOnce(query({ data: null, error: null }));
    await resolver("analysis");
    await resolver("analysis");
    expect(mocks.from).toHaveBeenCalledTimes(1);
    mocks.from.mockReturnValueOnce(query({ data: null, error: null }));
    await resolver("transcription");
    expect(mocks.from).toHaveBeenCalledTimes(2);
  });
});
