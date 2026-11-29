import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishingConnection } from "./authorization";
import { getInstagramStatus, getTikTokInboxStatus, publishInstagram, startInstagram, startTikTokInbox } from "./providers";

const fetchMock = vi.fn<typeof fetch>();
const ig: PublishingConnection = { id: "connection", platform: "instagram", accountExternalId: "123", accessToken: "mock-token" };
const tt: PublishingConnection = { ...ig, platform: "tiktok" };
const publishId = "v_inbox_url~v2.123";

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("publishing provider wire protocol", () => {
  it("uses fixed Instagram v27 endpoints, no redirects and no tokens in the URL", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ id: "444" })).mockResolvedValueOnce(Response.json({ status_code: "FINISHED" }))
      .mockResolvedValueOnce(Response.json({ id: "555" }));
    expect(await startInstagram(ig, "https://media.example.com/x?token=storage-secret", "Hola")).toBe("444");
    expect(await getInstagramStatus(ig, "444")).toBe("FINISHED");
    expect(await publishInstagram(ig, "444")).toBe("555");
    expect(fetchMock.mock.calls.map(([url, options]) => [url, options?.method])).toEqual([
      ["https://graph.instagram.com/v27.0/123/media", "POST"],
      ["https://graph.instagram.com/v27.0/444?fields=status_code", "GET"],
      ["https://graph.instagram.com/v27.0/123/media_publish", "POST"],
    ]);
    for (const [, options] of fetchMock.mock.calls) {
      expect(options).toMatchObject({ redirect: "error", cache: "no-store", signal: expect.any(AbortSignal),
        headers: { Authorization: "Bearer mock-token" } });
    }
    expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({
      media_type: "REELS", video_url: "https://media.example.com/x?token=storage-secret", caption: "Hola",
    });
    expect(JSON.parse(fetchMock.mock.calls[2][1]?.body as string)).toEqual({ creation_id: "444" });
  });

  it("rejects path-shaped and oversized ids without reusing them", async () => {
    await expect(getInstagramStatus(ig, "../bad?access_token=x")).rejects.toMatchObject({ ambiguous: true });
    await expect(startInstagram({ ...ig, accountExternalId: "1/anything" }, "url", "cap"))
      .rejects.toMatchObject({ code: "connection_unavailable", ambiguous: false });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(Response.json({ id: "9".repeat(256) }));
    await expect(startInstagram(ig, "url", "cap")).rejects.toMatchObject({ code: "provider_result_unknown" });
  });

  it("uses TikTok Inbox and status only, preserving large numeric post ids as strings", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: { publish_id: publishId }, error: { code: "ok" } }));
    fetchMock.mockResolvedValueOnce(Response.json({ data: { status: "SEND_TO_USER_INBOX" }, error: { code: "ok" } }));
    fetchMock.mockResolvedValueOnce(new Response(`{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7399223372036854775]},"error":{"code":"ok"}}`));
    fetchMock.mockResolvedValueOnce(Response.json({ data: { status: "PUBLISH_COMPLETE" }, error: { code: "ok" } }));
    expect(await startTikTokInbox(tt, "https://pub.example.com/api/publish-media/test")).toBe(publishId);
    expect(await getTikTokInboxStatus(tt, publishId)).toEqual({ status: "sent_to_tiktok" });
    expect(await getTikTokInboxStatus(tt, publishId)).toEqual({ status: "published", remotePostId: "7399223372036854775" });
    expect(await getTikTokInboxStatus(tt, publishId)).toEqual({ status: "published", remotePostId: null });
    expect(fetchMock.mock.calls[0][0]).toBe("https://open.tiktokapis.com/v2/post/publish/inbox/video/init/");
    expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({
      source_info: { source: "PULL_FROM_URL", video_url: "https://pub.example.com/api/publish-media/test" },
    });
    expect(fetchMock.mock.calls[1][0]).toBe("https://open.tiktokapis.com/v2/post/publish/status/fetch/");
    expect(JSON.parse(fetchMock.mock.calls[1][1]?.body as string)).toEqual({ publish_id: publishId });
  });

  it.each([
    [400, "invalid_param", "provider_rejected", false],
    [403, "scope_not_authorized", "connection_unavailable", false],
    [429, "rate_limit_exceeded", "provider_rate_limited", false],
    [500, "internal_error", "provider_unavailable", true],
    [504, "internal_error", "provider_timeout", true],
  ])("maps TikTok HTTP %s to a sanitized error", async (status, code, expected, ambiguous) => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: { code, message: "private token vendor text" } }, { status }));
    await expect(startTikTokInbox(tt, "url")).rejects.toMatchObject({ code: expected, message: expected, ambiguous });
  });

  it("maps timeout, broken receipts and publish refusals with no certainty to ambiguous", async () => {
    fetchMock.mockRejectedValueOnce(new DOMException("sensitive details", "TimeoutError"))
      .mockResolvedValueOnce(new Response("not-JSON"))
      .mockResolvedValueOnce(Response.json({ error: { code: 9007, message: "private" } }, { status: 400 }));
    await expect(startInstagram(ig, "url", "cap")).rejects.toMatchObject({ code: "provider_timeout", ambiguous: true });
    await expect(startInstagram(ig, "url", "cap")).rejects.toMatchObject({ code: "provider_result_unknown", ambiguous: true });
    await expect(publishInstagram(ig, "444")).rejects.toMatchObject({ code: "provider_result_unknown", ambiguous: true });
  });
});
