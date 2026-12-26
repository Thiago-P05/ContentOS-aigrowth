import { beforeEach, describe, expect, it, vi } from "vitest";
import { listContentCatalog } from "@/lib/supabase/read-repository";
import type { ContentRow } from "@/lib/supabase/types";

const mocks = vi.hoisted(() => ({
  fetchRows: vi.fn(),
  fetchLatestSnapshots: vi.fn(),
  fetchInsights: vi.fn(),
}));

vi.mock("@/lib/env", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/env")>(),
  hasSupabaseConfig: () => true,
}));
vi.mock("@/lib/supabase/queries", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/supabase/queries")>(),
  fetchContentRows: mocks.fetchRows,
  fetchLatestSnapshotRows: mocks.fetchLatestSnapshots,
  fetchInsightRows: mocks.fetchInsights,
}));
vi.mock("@/lib/cache/read-cache", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/cache/read-cache")>(),
  getDashboardCacheGeneration: async () => 0,
  getCachedJson: async () => null,
  setCachedJson: async () => undefined,
}));
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  cache: <T,>(fn: T) => fn,
}));
vi.mock("next/server", () => ({ after: () => undefined }));

function row(id: string, platform: "youtube" | "instagram", rawPayload: Record<string, unknown>): ContentRow {
  return {
    id,
    platform,
    connection_id: platform === "youtube" ? "yt-1" : "ig-1",
    external_id: id,
    published_at: "2026-03-10T12:00:00.000Z",
    title: id,
    description: null,
    caption: null,
    duration_seconds: 60,
    permalink: null,
    thumbnail_url: null,
    media_url: null,
    content_format: null,
    status: "published",
    analysis_status: "pending",
    analysis_input_text: null,
    transcription_status: "not_applicable",
    transcription_model: null,
    transcription_error: null,
    transcription_updated_at: null,
    raw_payload: rawPayload,
    created_at: "2026-03-10T12:00:00.000Z",
    updated_at: "2026-03-10T12:00:00.000Z",
  };
}

describe("listContentCatalog visibility before limit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchLatestSnapshots.mockResolvedValue([]);
    mocks.fetchInsights.mockResolvedValue([]);
  });

  it("escanea filas ocultas antes de aplicar limit y devuelve solo visibles", async () => {
    const hiddenRows = Array.from({ length: 40 }, (_, index) =>
      row(`hidden-${index}`, "youtube", { status: { privacyStatus: index % 2 ? "private" : "unlisted" } }),
    );
    const visibleRows = [
      row("visible-1", "instagram", { media_type: "VIDEO" }),
      row("visible-2", "instagram", { media_type: "VIDEO" }),
    ];
    const allRows = [...hiddenRows, ...visibleRows];
    mocks.fetchRows.mockImplementation(async (filters?: { limit?: number; offset?: number }) => {
      const offset = filters?.offset ?? 0;
      const limit = filters?.limit ?? allRows.length;
      return allRows.slice(offset, offset + limit);
    });

    const items = await listContentCatalog({ platform: "all", limit: 2, offset: 0 });

    expect(items.map((item) => item.id)).toEqual(["visible-1", "visible-2"]);
    expect(mocks.fetchRows).toHaveBeenCalledTimes(2);
    expect(mocks.fetchRows.mock.calls[0]?.[0]).toMatchObject({ limit: 30, offset: 0 });
    expect(mocks.fetchRows.mock.calls[1]?.[0]).toMatchObject({ offset: 30 });
  });

  it("aplica offset sobre el resultado visible, no sobre filas crudas ocultas", async () => {
    const rows = [
      row("hidden-a", "youtube", {}),
      row("visible-a", "instagram", { media_type: "VIDEO" }),
      row("hidden-b", "youtube", { status: { privacyStatus: "private" } }),
      row("visible-b", "instagram", { media_type: "VIDEO" }),
    ];
    mocks.fetchRows.mockImplementation(async (filters?: { limit?: number; offset?: number }) => {
      const offset = filters?.offset ?? 0;
      const limit = filters?.limit ?? rows.length;
      return rows.slice(offset, offset + limit);
    });

    const items = await listContentCatalog({ platform: "all", limit: 1, offset: 1 });

    expect(items.map((item) => item.id)).toEqual(["visible-b"]);
  });
});
