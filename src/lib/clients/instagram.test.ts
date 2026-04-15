import { describe, expect, it, vi } from "vitest";
import { fetchInstagramContent } from "@/lib/clients/instagram";

describe("instagram client", () => {
  it("filtra contenido que no sea reels o carruseles y mapea caption", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            {
              id: "reel-1",
              media_product_type: "REELS",
              caption: "Hola",
              timestamp: "2025-12-05T12:00:00+0000",
            },
            {
              id: "post-1",
              media_product_type: "FEED",
              caption: "No deberia entrar",
              timestamp: "2025-12-05T12:00:00+0000",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [],
        }),
      });

    vi.stubGlobal("fetch", fetchMock);
    process.env.INSTAGRAM_API_BASE_URL = "https://graph.facebook.com";
    process.env.INSTAGRAM_GRAPH_API_VERSION = "v25.0";

    const result = await fetchInstagramContent({
      id: "connection-1",
      platform: "instagram",
      accountExternalId: "user",
      accountUsername: "test",
      displayName: "Test",
      accessToken: "token",
      refreshToken: null,
      tokenExpiresAt: null,
      refreshTokenExpiresAt: null,
      scopes: [],
      status: "active",
      rawProfile: {},
      createdAt: "",
      updatedAt: "",
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.externalId).toBe("reel-1");
    expect(result[0]?.connectionId).toBe("connection-1");
    expect(result[0]?.textAssets[0]?.content).toBe("Hola");
  });
});
