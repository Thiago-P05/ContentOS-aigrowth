import { expect, it, vi } from "vitest";
import { GET } from "./route";
import { SecurityError } from "@/lib/security-error";

const { authorize, versions, list } = vi.hoisted(() => ({
  authorize: vi.fn(), versions: vi.fn(), list: vi.fn(),
}));
vi.mock("@/lib/request-security", async () => ({
  ...await vi.importActual<typeof import("@/lib/request-security")>("@/lib/request-security"),
  enforceApiRouteSecurity: authorize,
  logRouteError: vi.fn(),
}));
vi.mock("@/lib/supabase/queries", () => ({ fetchScriptVersions: versions }));
vi.mock("@/lib/supabase/repository", () => ({ listContentScripts: list }));

it("authorizes version checks before reading and keeps the normal list contract", async () => {
  const url = "https://content.test/api/scripts";
  const check = () => GET(new Request(url + "?versions=1"));
  authorize.mockRejectedValueOnce(new SecurityError(401, "Unauthorized"));
  const denied = await check();
  expect(denied.status).toBe(401);
  expect(versions).not.toHaveBeenCalled();
  const version = { id: "a", updatedAt: "1" };
  versions.mockResolvedValueOnce([version]);
  const allowed = await check();
  expect(await allowed.json()).toEqual([version]);
  expect(list).not.toHaveBeenCalled();
  const full = { ...version, title: "Guion" };
  list.mockResolvedValueOnce([full]);
  const normal = await GET(new Request(url));
  expect(await normal.json()).toEqual([full]);
  for (const response of [denied, allowed, normal]) {
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  }
});
