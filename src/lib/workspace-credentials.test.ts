import { beforeEach, describe, expect, it, vi } from "vitest";
import { SecurityError } from "@/lib/security-error";
import { getWorkspaceCredentialStatus, getWorkspaceCredentialValues, saveWorkspaceCredentials } from "./workspace-credentials";

const mocks = vi.hoisted(() => ({ user: "owner", rows: new Map<string, string>(), admin: vi.fn() }));
const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
vi.mock("@/lib/workspace-auth", () => ({
  requireWorkspaceUser: async () => {
    if (!mocks.user) throw new SecurityError(401, "Unauthorized");
    let workspace = "";
    return { id: mocks.user, supabase: { from: () => ({
      select: () => ({ eq: () => ({ eq: (_key: string, id: string) => {
        workspace = id;
        return { maybeSingle: async () => ({ data: mocks.user === "owner" && [a, b].includes(workspace) ? { id: workspace } : null, error: null }) };
      } }) }),
    }) } };
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: () => {
    mocks.admin();
    return { from: () => ({
      upsert: async (rows: { workspace_id: string; key: string; ciphertext: string }[]) => {
        rows.forEach((row) => mocks.rows.set(`${row.workspace_id}:${row.key}`, row.ciphertext));
        return { error: null };
      },
      select: (columns: string) => ({
        eq: (_column: string, id: string) => {
          const records = () => [...mocks.rows.entries()].filter(([key]) => key.startsWith(`${id}:`))
            .map(([key, ciphertext]) => ({ key: key.slice(id.length + 1), ...(columns.includes("ciphertext") ? { ciphertext } : {}) }));
          return {
            then: (resolve: (result: unknown) => void) => resolve({ data: records(), error: null }),
            in: async (_key: string, keys: string[]) => ({ data: records().filter((row) => keys.includes(row.key)), error: null }),
          };
        },
      }),
    }) };
  },
}));

describe("workspace credentials", () => {
  beforeEach(() => {
    mocks.rows.clear(); mocks.user = "owner"; mocks.admin.mockClear();
    process.env.CONNECTION_ENCRYPTION_SECRET = "test-credential-encryption-secret";
  });
  it("isolates workspaces, replaces only supplied keys and returns only status", async () => {
    await saveWorkspaceCredentials(a, { INSTAGRAM_CLIENT_SECRET: "secret-a", OPENROUTER_API_KEY_ANALYSIS: "other" });
    await saveWorkspaceCredentials(b, { INSTAGRAM_CLIENT_SECRET: "secret-b" });
    await saveWorkspaceCredentials(a, { INSTAGRAM_CLIENT_SECRET: "replacement" });
    expect(await getWorkspaceCredentialValues(a, ["INSTAGRAM_CLIENT_SECRET"])).toEqual({ INSTAGRAM_CLIENT_SECRET: "replacement" });
    expect(await getWorkspaceCredentialValues(b, ["INSTAGRAM_CLIENT_SECRET"])).toEqual({ INSTAGRAM_CLIENT_SECRET: "secret-b" });
    expect(await getWorkspaceCredentialValues(a, ["OPENROUTER_API_KEY_ANALYSIS"])).toEqual({ OPENROUTER_API_KEY_ANALYSIS: "other" });
    const status = await getWorkspaceCredentialStatus(a);
    expect(status.INSTAGRAM_CLIENT_SECRET).toEqual({ configured: true });
    expect(status.YOUTUBE_CLIENT_ID).toEqual({ configured: false });
    expect(JSON.stringify(status)).not.toMatch(/secret-a|secret-b|replacement|other/i);
    expect([...mocks.rows.values()].join()).not.toContain("replacement");
  });
  it("checks identity and ownership before admin, including getter", async () => {
    mocks.user = "intruder";
    await expect(getWorkspaceCredentialValues(a, ["OPENROUTER_API_KEY_ANALYSIS"])).rejects.toMatchObject({ status: 404 });
    await expect(saveWorkspaceCredentials(a, {})).rejects.toMatchObject({ status: 404 });
    mocks.user = "";
    await expect(getWorkspaceCredentialStatus(a)).rejects.toMatchObject({ status: 401 });
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("preserves independent concurrent writes", async () => {
    await Promise.all([
      saveWorkspaceCredentials(a, { INSTAGRAM_CLIENT_ID: "first" }),
      saveWorkspaceCredentials(a, { YOUTUBE_CLIENT_ID: "second" }),
    ]);
    expect(await getWorkspaceCredentialValues(a, ["INSTAGRAM_CLIENT_ID", "YOUTUBE_CLIENT_ID"])).toEqual({
      INSTAGRAM_CLIENT_ID: "first", YOUTUBE_CLIENT_ID: "second",
    });
  });
  it("omits blank inputs, rejects controls and fits maximally escaped valid values", async () => {
    await saveWorkspaceCredentials(a, { INSTAGRAM_CLIENT_ID: " \n\t" });
    expect(mocks.admin).not.toHaveBeenCalled();
    for (const value of ["abc\u0000def", "abc\ndef", "abc\u007fdef", "abc\u009fdef"]) {
      await expect(saveWorkspaceCredentials(a, { INSTAGRAM_CLIENT_ID: value })).rejects.toThrow("Invalid credentials");
    }
    expect(mocks.admin).not.toHaveBeenCalled();
    const value = "\\".repeat(4096);
    await saveWorkspaceCredentials(a, { INSTAGRAM_CLIENT_ID: value });
    expect(mocks.rows.get(`${a}:INSTAGRAM_CLIENT_ID`)!.length).toBeLessThanOrEqual(16384);
    expect(await getWorkspaceCredentialValues(a, ["INSTAGRAM_CLIENT_ID"])).toEqual({ INSTAGRAM_CLIENT_ID: value });
  });
  it("fails closed on corruption and ciphertext copied to another workspace or key", async () => {
    await saveWorkspaceCredentials(a, { INSTAGRAM_CLIENT_SECRET: "secret" });
    const ciphertext = mocks.rows.get(`${a}:INSTAGRAM_CLIENT_SECRET`)!;
    mocks.rows.set(`${b}:INSTAGRAM_CLIENT_SECRET`, ciphertext);
    mocks.rows.set(`${a}:YOUTUBE_CLIENT_SECRET`, ciphertext);
    await expect(getWorkspaceCredentialValues(b, ["INSTAGRAM_CLIENT_SECRET"])).rejects.toThrow("Unable to decrypt credentials");
    await expect(getWorkspaceCredentialValues(a, ["YOUTUBE_CLIENT_SECRET"])).rejects.toThrow("Unable to decrypt credentials");
    mocks.rows.set(`${a}:INSTAGRAM_CLIENT_SECRET`, "invalid");
    await expect(getWorkspaceCredentialValues(a, ["INSTAGRAM_CLIENT_SECRET"])).rejects.toThrow("Unable to decrypt credentials");
  });
});
