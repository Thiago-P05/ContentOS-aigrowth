import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YOUTUBE_CAPTIONS_SCOPE } from "@/lib/oauth";
import type { PlatformConnectionCredentials } from "@/lib/types";
import {
  cleanSrt,
  getYouTubeCaptions,
  selectYouTubeCaptionTrack,
  YOUTUBE_CAPTION_TRACK_MAX_BYTES,
  YOUTUBE_CAPTIONS_MAX_BYTES,
} from "./youtube-captions";

const m = vi.hoisted(() => ({
  lookup: vi.fn(),
  write: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("@/lib/supabase/repository", () => ({
  getPlatformConnectionCredentials: m.lookup,
  updatePlatformConnectionTokens: m.write,
}));
vi.mock("@/lib/oauth", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/oauth")>(),
  refreshPlatformConnectionTokens: m.refresh,
}));

const readScopes = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
];
const videoId = "M7lc1UVf-VE";
const connection: PlatformConnectionCredentials = {
  id: "youtube-connection",
  platform: "youtube",
  accountExternalId: "UC123",
  accountUsername: "@creator",
  displayName: "Creator",
  accessToken: "access-token",
  refreshToken: "refresh-token",
  tokenExpiresAt: null,
  refreshTokenExpiresAt: null,
  scopes: [...readScopes, YOUTUBE_CAPTIONS_SCOPE],
  status: "active",
  rawProfile: {},
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000001+00:00",
};
const rotated = {
  accessToken: "rotated-access-token",
  refreshToken: "rotated-refresh-token",
  tokenExpiresAt: "2026-12-13T01:00:00.000Z",
  refreshTokenExpiresAt: null,
};
const request = vi.fn<typeof fetch>();

function listResponse(items: unknown[]) {
  request.mockResolvedValueOnce(Response.json({ items }));
}

function srtResponse(srt: string) {
  request.mockResolvedValueOnce(new Response(srt));
}

function caption(id: string, snippet: Record<string, unknown> = {}) {
  return { id, snippet: { videoId, language: "es", trackKind: "standard", ...snippet } };
}

describe("YouTube captions", () => {
  beforeEach(() => {
    m.lookup.mockReset();
    m.write.mockReset();
    m.refresh.mockReset();
    request.mockReset();
    vi.stubGlobal("fetch", request);
    m.lookup.mockResolvedValue(connection);
    m.refresh.mockResolvedValue(null);
    m.write.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("distinguishes failed listing, denied download and empty text without exposing bodies", async () => {
    const item = { connectionId: connection.id, externalId: videoId };
    for (const stage of ["list", "download", "empty"]) {
      const diagnostic = { stage: "connection" as const };
      if (stage !== "list") listResponse([caption("track")]);
      request.mockResolvedValueOnce(new Response("private", { status: stage === "empty" ? 200 : 403 }));
      expect(await getYouTubeCaptions(item, diagnostic)).toBeNull();
      expect(diagnostic).toEqual(stage === "empty" ? { stage } : { stage, status: 403 });
    }
  });

  it("downloads the best original track and cleans its SRT", async () => {
    listResponse([
      caption("draft-es", { isDraft: true }),
      caption("forced-es", { trackKind: "forced" }),
      caption("asr-en", { language: "en", trackKind: "ASR", isAutoSynced: true }),
      caption("manual-es"),
    ]);
    srtResponse([
      "1",
      "00:00:00,000 --> 00:00:02,000",
      "<i>Hola</i> &amp; bienvenidos",
      "",
      "2",
      "00:00:02,000 --> 00:00:04,000",
      "Hola &amp; bienvenidos",
      "",
      "3",
      "00:00:04,000 --> 00:00:06,000",
      "<font color=\"#fff\">mundo</font>",
    ].join("\r\n"));

    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toEqual({ text: "Hola & bienvenidos mundo", language: "es" });

    expect(request).toHaveBeenCalledTimes(2);
    const [listUrl, listInit] = request.mock.calls[0]!;
    expect(listUrl).toBeInstanceOf(URL);
    expect((listUrl as URL).origin).toBe("https://www.googleapis.com");
    expect((listUrl as URL).pathname).toBe("/youtube/v3/captions");
    expect((listUrl as URL).searchParams.get("part")).toBe("id,snippet");
    expect((listUrl as URL).searchParams.get("videoId")).toBe(videoId);
    expect((listUrl as URL).toString()).not.toContain(connection.accessToken);
    expect(listInit).toMatchObject({
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    expect(listInit?.headers).toMatchObject({
      Authorization: `Bearer ${connection.accessToken}`,
    });
    expect(listInit?.signal).toBeInstanceOf(AbortSignal);

    const [downloadUrl, downloadInit] = request.mock.calls[1]!;
    expect((downloadUrl as URL).pathname).toBe("/youtube/v3/captions/manual-es");
    expect((downloadUrl as URL).searchParams.get("alt")).toBe("media");
    expect((downloadUrl as URL).searchParams.get("tfmt")).toBe("srt");
    expect((downloadUrl as URL).searchParams.has("tlang")).toBe(false);
    expect((downloadUrl as URL).toString()).not.toContain(connection.accessToken);
    expect(downloadInit?.headers).toMatchObject({
      Authorization: `Bearer ${connection.accessToken}`,
    });
  });

  it("persists a refreshed token through a CAS snapshot before using it", async () => {
    m.refresh.mockResolvedValue(rotated);
    listResponse([caption("track")]);
    srtResponse("1\n00:00:00,000 --> 00:00:01,000\nTexto\n");

    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toEqual({ text: "Texto", language: "es" });

    expect(m.write).toHaveBeenCalledExactlyOnceWith(
      { id: connection.id, updatedAt: connection.updatedAt },
      rotated,
    );
    expect(request.mock.calls[0]![1]?.headers).toMatchObject({
      Authorization: `Bearer ${rotated.accessToken}`,
    });
  });

  it("does not use refreshed tokens when the CAS write lost the connection", async () => {
    m.refresh.mockResolvedValue(rotated);
    m.write.mockResolvedValue(false);

    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  const unauthorized: Array<[string, PlatformConnectionCredentials | null]> = [
    ["a missing connection", null],
    ["a non-YouTube connection", { ...connection, platform: "tiktok" }],
    ["an inactive connection", { ...connection, status: "disconnected" }],
    ["a different connection id", { ...connection, id: "another-connection" }],
    ["a connection without force-ssl", { ...connection, scopes: readScopes }],
  ];

  it.each(unauthorized)("returns null for %s without calling the API", async (_label, current) => {
    m.lookup.mockResolvedValueOnce(current);

    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toBeNull();
    expect(m.refresh).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects missing ids and malformed video ids before loading credentials", async () => {
    await expect(getYouTubeCaptions({ connectionId: null, externalId: videoId })).resolves.toBeNull();
    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: "not-an-id" }))
      .resolves.toBeNull();
    expect(m.lookup).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("returns null for permission errors, unusable tracks, failed downloads and empty text", async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toBeNull();

    listResponse([]);
    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toBeNull();

    listResponse([
      caption("draft", { isDraft: true }),
      caption("forced", { trackKind: "forced" }),
      caption("other-video", { videoId: "dQw4w9WgXcQ" }),
      caption("failed", { status: "failed" }),
      { id: "missing-snippet" },
    ]);
    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toBeNull();

    listResponse([caption("track")]);
    request.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toBeNull();

    listResponse([caption("track")]);
    srtResponse("1\n00:00:00,000 --> 00:00:01,000\n<i></i>\n");
    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toBeNull();

    listResponse([caption("track")]);
    request.mockResolvedValueOnce(new Response("<html>sign in</html>"));
    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toBeNull();
  });

  it("caps the list and track sizes and never follows redirects", async () => {
    request.mockResolvedValueOnce(new Response("x".repeat(YOUTUBE_CAPTIONS_MAX_BYTES + 1)));
    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toBeNull();
    expect(request.mock.calls[0]![1]).toMatchObject({ redirect: "error" });

    listResponse([caption("track")]);
    request.mockResolvedValueOnce(new Response("x".repeat(YOUTUBE_CAPTION_TRACK_MAX_BYTES + 1)));
    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toBeNull();
  });

  it("keeps provider errors and tokens out of logs and URLs", async () => {
    const logs = [
      vi.spyOn(console, "log").mockImplementation(() => undefined),
      vi.spyOn(console, "warn").mockImplementation(() => undefined),
      vi.spyOn(console, "error").mockImplementation(() => undefined),
    ];
    request.mockRejectedValueOnce(new Error(`provider failed: ${connection.accessToken}`));

    await expect(getYouTubeCaptions({ connectionId: connection.id, externalId: videoId }))
      .resolves.toBeNull();

    for (const log of logs) expect(log).not.toHaveBeenCalled();
    expect((request.mock.calls[0]![0] as URL).toString()).not.toContain(connection.accessToken);
  });
});

describe("caption track selection", () => {
  it("prefers Spanish when equivalent automatic tracks start with another language", () => {
    expect(selectYouTubeCaptionTrack([
      caption("arabic", { language: "ar", trackKind: "ASR" }),
      caption("spanish", { language: "es-419", trackKind: "ASR" }),
    ], videoId)?.id).toBe("spanish");
  });
  it("prefers a human original over ASR and ignores drafts, forced and mismatched tracks", () => {
    expect(selectYouTubeCaptionTrack([
      caption("asr", { trackKind: "ASR", isAutoSynced: true }),
      caption("forced", { trackKind: "forced" }),
      caption("draft", { isDraft: true }),
      caption("wrong-video", { videoId: "dQw4w9WgXcQ" }),
      caption("manual"),
    ], videoId)).toMatchObject({ id: "manual", kind: "standard" });

    expect(selectYouTubeCaptionTrack([], videoId)).toBeNull();
    expect(selectYouTubeCaptionTrack(null, videoId)).toBeNull();
    expect(selectYouTubeCaptionTrack([
      caption("draft", { isDraft: true }),
      caption("forced", { trackKind: "forced" }),
    ], videoId)).toBeNull();
  });
});

describe("SRT cleaning", () => {
  it("drops timings, cue numbers, karaoke/ASS/HTML tags and duplicated cues", () => {
    const srt = [
      "\uFEFF1",
      "00:00:00,000 --> 00:00:02,000",
      "<v Speaker><i>Hola</i> &amp; bienvenidos</v>",
      "",
      "2",
      "00:00:02,000 --> 00:00:04,000",
      "Hola &amp; bienvenidos",
      "",
      "3",
      "00:00:04,000 --> 00:00:06,000",
      "{\\an8}mundo <00:00:05.000>&lt;3",
    ].join("\r\n");

    expect(cleanSrt(srt)).toBe("Hola & bienvenidos mundo <3");
    expect(cleanSrt("")).toBe("");
    expect(cleanSrt("WEBVTT\n\nNOTE ignore\n")).toBe("");
  });
});
