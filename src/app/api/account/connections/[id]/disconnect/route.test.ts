import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  secure: vi.fn(),
  log: vi.fn(),
  listConnections: vi.fn(),
  credentials: vi.fn(),
  disconnect: vi.fn(),
  deleteConnection: vi.fn(),
  revokeTikTok: vi.fn(),
  revokeYouTube: vi.fn(),
}));

vi.mock("@/lib/request-security", () => ({
  enforceApiRouteSecurity: mocks.secure,
  logRouteError: mocks.log,
}));
vi.mock("@/lib/supabase/repository", () => ({
  listPlatformConnections: mocks.listConnections,
  getPlatformConnectionCredentials: mocks.credentials,
  disconnectPlatformConnection: mocks.disconnect,
  deletePlatformConnectionAndData: mocks.deleteConnection,
}));
vi.mock("@/lib/oauth", () => ({
  revokeTikTokToken: mocks.revokeTikTok,
  revokeYouTubeToken: mocks.revokeYouTube,
}));

const ID = "conn-1";
const row = (platform: "instagram" | "tiktok" | "youtube", status: "active" | "disconnected" = "active") => ({
  id: ID,
  platform,
  status,
  accountExternalId: platform + "-external",
  accountUsername: platform + "_user",
  displayName: "Cuenta " + platform,
  tokenExpiresAt: null,
  refreshTokenExpiresAt: null,
  scopes: [],
  disconnectedAt: null,
  autoAnalysisEnabled: true,
  autoTranscriptionEnabled: true,
  rawProfile: {},
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
});
const request = () => new Request(`https://app.example.com/api/account/connections/${ID}/disconnect`, {
  method: "POST",
  headers: { origin: "https://app.example.com" },
});
const params = () => ({ params: Promise.resolve({ id: ID }) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_URL", "https://app.example.com");
  mocks.secure.mockResolvedValue({ id: "admin-1" });
  mocks.listConnections.mockResolvedValue([]);
  mocks.credentials.mockResolvedValue(null);
  mocks.disconnect.mockResolvedValue(undefined);
  mocks.deleteConnection.mockResolvedValue(undefined);
  mocks.revokeTikTok.mockResolvedValue(undefined);
  mocks.revokeYouTube.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("account connection disconnect", () => {
  it("soft-disconnects YouTube preserving the historical row and never deletes its data", async () => {
    mocks.listConnections.mockResolvedValue([row("youtube")]);
    mocks.credentials.mockResolvedValue({ platform: "youtube", accessToken: "yt-access", refreshToken: "yt-refresh" });

    const response = await POST(request(), params());

    expect(mocks.secure).toHaveBeenCalledWith(expect.any(Request), {
      bucket: "connection-disconnect",
      rateLimit: { limit: 10, windowSeconds: 300 },
    });
    expect(mocks.listConnections).toHaveBeenCalledWith({ includeDisconnected: true, includeBriefs: false });
    expect(mocks.revokeYouTube).toHaveBeenCalledWith("yt-refresh");
    expect(mocks.disconnect).toHaveBeenCalledWith(ID);
    expect(mocks.deleteConnection).not.toHaveBeenCalled();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://app.example.com/account?disconnected=1");
  });

  it("uses the YouTube access token for revocation when no refresh token exists and still preserves data", async () => {
    mocks.listConnections.mockResolvedValue([row("youtube")]);
    mocks.credentials.mockResolvedValue({ platform: "youtube", accessToken: "yt-access", refreshToken: null });

    const response = await POST(request(), params());

    expect(mocks.revokeYouTube).toHaveBeenCalledWith("yt-access");
    expect(mocks.disconnect).toHaveBeenCalledWith(ID);
    expect(mocks.deleteConnection).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://app.example.com/account?disconnected=1");
  });

  it("soft-disconnects YouTube even when token revocation fails, without deleting data", async () => {
    mocks.listConnections.mockResolvedValue([row("youtube")]);
    mocks.credentials.mockResolvedValue({ platform: "youtube", accessToken: "yt-access", refreshToken: "yt-refresh" });
    const revokeError = new Error("revoke failed");
    mocks.revokeYouTube.mockRejectedValue(revokeError);

    const response = await POST(request(), params());

    expect(mocks.log).toHaveBeenCalledWith("api-youtube-token-revoke", revokeError);
    expect(mocks.disconnect).toHaveBeenCalledWith(ID);
    expect(mocks.deleteConnection).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://app.example.com/account?disconnected=1");
  });

  it("is idempotent for an already disconnected YouTube row without invoking the credentials mapper or deleting", async () => {
    mocks.listConnections.mockResolvedValue([row("youtube", "disconnected")]);
    // Simulates the real mapper behavior for empty tokens if it were called.
    mocks.credentials.mockRejectedValue(new Error("La conexion no tiene credenciales activas."));

    const response = await POST(request(), params());

    expect(mocks.credentials).not.toHaveBeenCalled();
    expect(mocks.revokeYouTube).not.toHaveBeenCalled();
    expect(mocks.revokeTikTok).not.toHaveBeenCalled();
    expect(mocks.disconnect).toHaveBeenCalledWith(ID);
    expect(mocks.deleteConnection).not.toHaveBeenCalled();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://app.example.com/account?disconnected=1");
  });

  it("keeps Instagram on soft disconnect without provider revocation or deletion", async () => {
    mocks.listConnections.mockResolvedValue([row("instagram")]);
    mocks.credentials.mockResolvedValue({ platform: "instagram", accessToken: "ig-access", refreshToken: null });

    const response = await POST(request(), params());

    expect(mocks.revokeYouTube).not.toHaveBeenCalled();
    expect(mocks.revokeTikTok).not.toHaveBeenCalled();
    expect(mocks.disconnect).toHaveBeenCalledWith(ID);
    expect(mocks.deleteConnection).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://app.example.com/account?disconnected=1");
  });

  it("keeps TikTok revoking its token and then soft-disconnecting without deletion", async () => {
    mocks.listConnections.mockResolvedValue([row("tiktok")]);
    mocks.credentials.mockResolvedValue({ platform: "tiktok", accessToken: "tt-access", refreshToken: "tt-refresh" });

    const response = await POST(request(), params());

    expect(mocks.revokeTikTok).toHaveBeenCalledWith("tt-access");
    expect(mocks.revokeYouTube).not.toHaveBeenCalled();
    expect(mocks.disconnect).toHaveBeenCalledWith(ID);
    expect(mocks.deleteConnection).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://app.example.com/account?disconnected=1");
  });

  it("soft-disconnects an unknown or vanished row idempotently without reading credentials", async () => {
    mocks.credentials.mockRejectedValue(new Error("La conexion no tiene credenciales activas."));

    const response = await POST(request(), params());

    expect(mocks.credentials).not.toHaveBeenCalled();
    expect(mocks.revokeYouTube).not.toHaveBeenCalled();
    expect(mocks.revokeTikTok).not.toHaveBeenCalled();
    expect(mocks.disconnect).toHaveBeenCalledWith(ID);
    expect(mocks.deleteConnection).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://app.example.com/account?disconnected=1");
  });

  it("enforces route security before touching connections or credentials", async () => {
    const denied = new Error("Forbidden");
    mocks.secure.mockRejectedValue(denied);

    const response = await POST(request(), params());

    expect(mocks.log).toHaveBeenCalledWith("api-connection-disconnect", denied);
    expect(mocks.listConnections).not.toHaveBeenCalled();
    expect(mocks.credentials).not.toHaveBeenCalled();
    expect(mocks.revokeYouTube).not.toHaveBeenCalled();
    expect(mocks.revokeTikTok).not.toHaveBeenCalled();
    expect(mocks.disconnect).not.toHaveBeenCalled();
    expect(mocks.deleteConnection).not.toHaveBeenCalled();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://app.example.com/account?error=disconnect");
  });

  it("redirects to error without deleting if the soft disconnect fails", async () => {
    mocks.listConnections.mockResolvedValue([row("youtube")]);
    mocks.credentials.mockResolvedValue({ platform: "youtube", accessToken: "yt-access", refreshToken: "yt-refresh" });
    const failure = new Error("db unavailable");
    mocks.disconnect.mockRejectedValue(failure);

    const response = await POST(request(), params());

    expect(mocks.log).toHaveBeenCalledWith("api-connection-disconnect", failure);
    expect(mocks.deleteConnection).not.toHaveBeenCalled();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://app.example.com/account?error=disconnect");
  });
});
