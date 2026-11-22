import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enforceVerifiedAvatarUploadLimit } from "./request-security";

const state = vi.hoisted(() => ({ env: { UPSTASH_REDIS_REST_URL: "https://redis.test", UPSTASH_REDIS_REST_TOKEN: "test" } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env: state.env }));
vi.mock("@/lib/server-auth", () => ({ requireAllowedUser: vi.fn() }));
vi.mock("@/lib/workspace-auth", () => ({ requireWorkspaceUser: vi.fn() }));

const id = "11111111-1111-4111-8111-111111111111";
describe("verified avatar rate limit", () => {
  beforeEach(() => {
    state.env.UPSTASH_REDIS_REST_URL = "https://redis.test";
    state.env.UPSTASH_REDIS_REST_TOKEN = "test";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:05:00Z"));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  it("allows six per fixed ten-minute window and keys by verified UUID only", async () => {
    const counts = new Map<string, number>();
    const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
      const commands = JSON.parse(options.body as string);
      const key = commands[0][1] as string;
      expect(commands[1]).toEqual(["EXPIRE", key, 600]);
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return Response.json([{ result: count }, { result: 1 }]);
    });
    vi.stubGlobal("fetch", fetchMock);
    for (let i = 0; i < 6; i++) await expect(enforceVerifiedAvatarUploadLimit({ id })).resolves.toBeUndefined();
    await expect(enforceVerifiedAvatarUploadLimit({ id })).rejects.toMatchObject({ status: 429 });
    await expect(enforceVerifiedAvatarUploadLimit({ id: "22222222-2222-4222-8222-222222222222" })).resolves.toBeUndefined();
    const key = JSON.parse(fetchMock.mock.calls[0][1].body as string)[0][1] as string;
    expect(key).toContain(`user-id:${id}`);
    vi.advanceTimersByTime(5 * 60 * 1000);
    await expect(enforceVerifiedAvatarUploadLimit({ id })).resolves.toBeUndefined();
  });
  it("fails closed on missing configuration, bad identity or malformed/upstream error", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    state.env.UPSTASH_REDIS_REST_TOKEN = "";
    await expect(enforceVerifiedAvatarUploadLimit({ id })).rejects.toMatchObject({ status: 503 });
    state.env.UPSTASH_REDIS_REST_TOKEN = "test";
    await expect(enforceVerifiedAvatarUploadLimit({ id: "../bad" })).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(Response.json([{ result: "wrong" }]));
    await expect(enforceVerifiedAvatarUploadLimit({ id })).rejects.toMatchObject({ status: 503 });
    fetchMock.mockResolvedValueOnce(new Response("", { status: 500 }));
    await expect(enforceVerifiedAvatarUploadLimit({ id })).rejects.toMatchObject({ status: 503 });
  });
});
