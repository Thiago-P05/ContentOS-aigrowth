import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { SecurityError } from "@/lib/security-error";

const mocks = vi.hoisted(() => ({
  user: vi.fn(), resolve: vi.fn(), admin: vi.fn(), upload: vi.fn(), download: vi.fn(),
  table: vi.fn(), update: vi.fn(), eqId: vi.fn(), eqOwner: vi.fn(), select: vi.fn(), maybeSingle: vi.fn(),
}));
vi.mock("@/lib/workspace-auth", () => ({ requireWorkspaceUser: mocks.user }));
vi.mock("@/lib/workspaces", () => ({
  resolveWorkspace: mocks.resolve,
  workspaceIdPattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: mocks.admin }));

const first = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0]);
const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const context = (id = first) => ({ params: Promise.resolve({ id }) });
function uploadRequest(bytes: Uint8Array, mime: string, origin = "https://app.test") {
  const form = new FormData();
  form.set("logo", new File([new Uint8Array(bytes)], "../../untrusted.svg", { type: mime }));
  return new Request("https://app.test/api/workspaces/logo", { method: "POST", headers: { origin }, body: form });
}
const readRequest = () => new Request("https://app.test/api/workspaces/logo");

describe("private workspace logo route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.user.mockResolvedValue({ id: "owner-a" });
    mocks.resolve.mockImplementation(async (id: string) => id === first ? { id, logo_path: `${id}/logo` } : null);
    mocks.upload.mockResolvedValue({ error: null });
    mocks.download.mockResolvedValue({ data: new Blob([png], { type: "image/png" }), error: null });
    mocks.maybeSingle.mockResolvedValue({ data: { id: first }, error: null });
    mocks.select.mockReturnValue({ maybeSingle: mocks.maybeSingle });
    mocks.eqOwner.mockReturnValue({ select: mocks.select });
    mocks.eqId.mockReturnValue({ eq: mocks.eqOwner });
    mocks.update.mockReturnValue({ eq: mocks.eqId });
    mocks.table.mockReturnValue({ update: mocks.update });
    mocks.admin.mockReturnValue({ storage: { from: vi.fn().mockReturnValue({ upload: mocks.upload, download: mocks.download }) }, from: mocks.table });
  });
  it("rejects an unauthenticated user before any admin access", async () => {
    mocks.user.mockRejectedValue(new SecurityError(401, "Unauthorized"));
    expect((await GET(readRequest(), context())).status).toBe(401);
    expect((await POST(uploadRequest(png, "image/png"), context())).status).toBe(401);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("rejects another workspace's GET and POST before admin access", async () => {
    expect((await GET(readRequest(), context(second))).status).toBe(404);
    expect((await POST(uploadRequest(png, "image/png"), context(second))).status).toBe(404);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("rejects cross-origin uploads before session or admin", async () => {
    expect((await POST(uploadRequest(png, "image/png", "https://evil.test"), context())).status).toBe(403);
    expect(mocks.user).not.toHaveBeenCalled();
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it.each([
    ["SVG", new Uint8Array([60, 115, 118, 103, 62]), "image/svg+xml"],
    ["forged PNG", new Uint8Array([0, 1, 2, 3]), "image/png"],
    ["mismatched MIME", png, "image/jpeg"],
  ])("rejects %s", async (_label, bytes, mime) => {
    expect((await POST(uploadRequest(bytes, mime), context())).status).toBe(400);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("rejects an oversized file", async () => {
    expect((await POST(uploadRequest(new Uint8Array(2 * 1024 * 1024 + 1), "image/png"), context())).status).toBe(413);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it.each([["image/png", png], ["image/jpeg", jpeg], ["image/webp", webp]])(
    "stores %s with a canonical path and owner-scoped update", async (mime, bytes) => {
      const response = await POST(uploadRequest(bytes, mime), context());
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ logoUrl: `/api/workspaces/${first}/logo` });
      expect(mocks.upload).toHaveBeenCalledWith(`${first}/logo`, bytes, { contentType: mime, upsert: true });
      expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ logo_path: `${first}/logo` }));
      expect(mocks.eqId).toHaveBeenCalledWith("id", first);
      expect(mocks.eqOwner).toHaveBeenCalledWith("owner_id", "owner-a");
    },
  );
  it("serves validated bytes with private no-store and nosniff", async () => {
    const response = await GET(readRequest(), context());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png);
    expect(mocks.download).toHaveBeenCalledWith(`${first}/logo`, {}, { cache: "no-store" });
  });
  it("rejects tampered paths before admin and malformed stored data", async () => {
    mocks.resolve.mockResolvedValue({ id: first, logo_path: `${second}/logo` });
    expect((await GET(readRequest(), context())).status).toBe(404);
    expect(mocks.admin).not.toHaveBeenCalled();
    mocks.resolve.mockResolvedValue({ id: first, logo_path: `${first}/logo` });
    mocks.download.mockResolvedValue({ data: new Blob([jpeg], { type: "image/png" }), error: null });
    expect((await GET(readRequest(), context())).status).toBe(503);
  });
  it("does not report success when the owner-scoped update affects no row", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    expect((await POST(uploadRequest(png, "image/png"), context())).status).toBe(503);
  });
});
