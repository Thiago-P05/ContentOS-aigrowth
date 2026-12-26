import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchYouTubeDailyInsights } from "@/lib/clients/youtube-daily";
import type { PlatformConnectionCredentials } from "@/lib/types";

const connection: PlatformConnectionCredentials = {
  id: "youtube-connection",
  platform: "youtube",
  accountExternalId: "UC123",
  accountUsername: null,
  displayName: "Creator",
  accessToken: "access-token",
  refreshToken: "refresh-token",
  tokenExpiresAt: null,
  refreshTokenExpiresAt: null,
  scopes: [],
  status: "active",
  rawProfile: {},
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

type Activity = Record<string, number>;

const ACTIVITY_KEYS = [
  "views", "engagedViews", "likes", "comments", "shares", "estimatedMinutesWatched", "averageViewDuration",
];

const report = (names: string[], rows: Array<Array<string | number>>) =>
  new Response(JSON.stringify({ columnHeaders: names.map((name) => ({ name })), rows }), { status: 200 });

const activityRow = (day: string, activity: Activity) => [day, ...ACTIVITY_KEYS.map((key) => activity[key] ?? 0)];

/** Fakes Data + Analytics APIs. `activity` is per video and day, so filters really matter. */
function stubYouTube(
  videos: Array<{ id: string; privacy?: string }>,
  channelDays: Array<[string, number, number]>,
  activity: Record<string, Record<string, Activity>>,
  options: { cursoIds?: string[]; publicVideoCount?: number } = {},
) {
  const reports: URL[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: URL | string, init?: RequestInit) => {
    // Every request is bounded by a timeout.
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const url = new URL(String(input));
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (url.pathname.endsWith("/channels")) {
      const videoCount = options.publicVideoCount ??
        videos.filter((video) => video.privacy === "public").length;
      return json({ items: [{
        statistics: { videoCount: String(videoCount) },
        contentDetails: { relatedPlaylists: { uploads: "uploads" } },
      }] });
    }
    if (url.pathname.endsWith("/playlistItems")) {
      const ids = url.searchParams.get("playlistId") === "curso"
        ? options.cursoIds ?? []
        : videos.map((video) => video.id);
      return json({ items: ids.map((videoId) => ({ contentDetails: { videoId } })) });
    }
    if (url.pathname.endsWith("/playlists")) {
      return json({ items: options.cursoIds ? [{ id: "curso", snippet: { title: "Curso" } }] : [] });
    }
    if (url.pathname.endsWith("/videos")) {
      const requested = new Set(url.searchParams.get("id")!.split(","));
      return json({
        items: videos.filter((video) => requested.has(video.id))
          .map((video) => ({ id: video.id, status: { privacyStatus: video.privacy } })),
      });
    }

    reports.push(url);
    const filter = url.searchParams.get("filters");
    if (!filter) {
      return report(
        ["day", "views", "subscribersGained", "subscribersLost"],
        channelDays.map(([day, gained, lost]) => [day, 999_999, gained, lost]),
      );
    }

    const ids = filter.replace("video==", "").split(",");
    const rows = channelDays.flatMap(([day]) => {
      const entries = ids.flatMap((id): Activity[] => (activity[id]?.[day] ? [activity[id][day]] : []));
      if (entries.length === 0) return [];
      const views = entries.reduce((sum, entry) => sum + (entry.views ?? 0), 0);
      return [activityRow(day, Object.fromEntries(ACTIVITY_KEYS.map((key) => [
        key,
        key === "averageViewDuration"
          ? entries.reduce((sum, entry) => sum + (entry[key] ?? 0) * (entry.views ?? 0), 0) / (views || 1)
          : entries.reduce((sum, entry) => sum + (entry[key] ?? 0), 0),
      ])))];
    });
    return report(["day", ...ACTIVITY_KEYS], rows);
  }));
  return reports;
}

describe("fetchYouTubeDailyInsights", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date("2026-06-03T12:00:00.000Z"), toFake: ["Date"] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("suma actividad solo de los videos publicos y deja suscriptores a nivel canal", async () => {
    const day = "2026-06-01";
    const secret = { [day]: { views: 5000, likes: 500, estimatedMinutesWatched: 9000, averageViewDuration: 900 } };
    const reports = stubYouTube(
      [
        { id: "pub", privacy: "public" },
        { id: "private", privacy: "private" },
        { id: "unlisted", privacy: "unlisted" },
        { id: "unknown" },
        { id: "course", privacy: "public" },
      ],
      [[day, 4, 1]],
      {
        pub: { [day]: { views: 100, engagedViews: 80, likes: 12, comments: 3, shares: 2, estimatedMinutesWatched: 250.5, averageViewDuration: 42.5 } },
        private: secret, unlisted: secret, unknown: secret, course: secret,
      },
      { cursoIds: ["course"] },
    );

    const rows = await fetchYouTubeDailyInsights(connection);

    expect(rows).toEqual([expect.objectContaining({
      platform: "youtube",
      connectionId: "youtube-connection",
      insightDate: day,
      views: 100,
      likes: 12,
      comments: 3,
      shares: 2,
      watchTimeMinutes: 250.5,
      averageViewDurationSeconds: 42.5,
      follows: 4,
      subscribersGained: 4,
      subscribersLost: 1,
    })]);
    expect(reports.map((url) => url.searchParams.get("filters"))).toEqual([null, "video==pub"]);
    expect(reports.every((url) => url.searchParams.get("dimensions") === "day")).toBe(true);
    // Todo el historico, para reescribir filas guardadas con totales del canal.
    expect(reports.every((url) => url.searchParams.get("startDate") === "2025-12-01")).toBe(true);
  });

  it("parte en lotes de 500 IDs y pondera el promedio por vistas", async () => {
    const day = "2026-06-01";
    const videos = Array.from({ length: 501 }, (_, index) => ({ id: "v" + index, privacy: "public" }));
    const reports = stubYouTube(videos, [[day, 0, 0]], {
      v0: { [day]: { views: 300, likes: 3, averageViewDuration: 10 } },
      v500: { [day]: { views: 100, likes: 1, averageViewDuration: 50 } },
    });

    const [row] = await fetchYouTubeDailyInsights(connection);

    expect(row).toMatchObject({ views: 400, likes: 4, averageViewDurationSeconds: 20 });
    expect(reports.slice(1).map((url) => url.searchParams.get("filters")!.split(",").length)).toEqual([500, 1]);
  });

  it("escribe cero en un dia con actividad solo privada para pisar lo guardado", async () => {
    stubYouTube([{ id: "pub", privacy: "public" }], [["2026-06-01", 2, 0]], {});

    const [row] = await fetchYouTubeDailyInsights(connection);

    expect(row).toMatchObject({
      views: 0, likes: 0, watchTimeMinutes: 0, averageViewDurationSeconds: null, subscribersGained: 2,
    });
  });

  it("no escribe ceros si el listado viene vacio pero el canal informa videos publicos", async () => {
    stubYouTube([], [["2026-06-01", 2, 0]], {}, { publicVideoCount: 12 });

    await expect(fetchYouTubeDailyInsights(connection)).rejects.toThrow("se conservan las metricas diarias");
  });

  it("corta cada pedido a los 30 s", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    stubYouTube([{ id: "pub", privacy: "public" }], [["2026-06-01", 0, 0]], {});

    await fetchYouTubeDailyInsights(connection);

    expect(timeout.mock.calls.length).toBeGreaterThanOrEqual(5);
    expect(new Set(timeout.mock.calls.map(([ms]) => ms))).toEqual(new Set([30_000]));
    timeout.mockRestore();
  });

  it("en un canal que de verdad no tiene videos publicos escribe cero sin pedir actividad sin filtro", async () => {
    const reports = stubYouTube([{ id: "private", privacy: "private" }], [["2026-06-01", 0, 0]], {});

    const [row] = await fetchYouTubeDailyInsights(connection);

    expect(row).toMatchObject({ views: 0, likes: 0 });
    expect(reports).toHaveLength(1);
  });
});
