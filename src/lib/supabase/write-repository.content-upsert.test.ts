import { beforeEach, describe, expect, it, vi } from "vitest";
import { upsertContentItem } from "@/lib/supabase/write-repository";
import type { NormalizedContentInput } from "@/lib/types";

const { getSupabaseAdminMock } = vi.hoisted(() => ({
  getSupabaseAdminMock: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: getSupabaseAdminMock,
}));

type Row = Record<string, unknown>;

const state: { rows: Map<string, Row>; writes: Row[]; clock: number } = {
  rows: new Map(),
  writes: [],
  clock: 0,
};

function contentKey(row: Row) {
  return `${String(row.platform)}:${String(row.external_id)}`;
}

function makeRow(payload: Row): Row {
  state.clock += 1;
  const timestamp = `2026-03-10T12:00:${String(state.clock).padStart(2, "0")}.000Z`;
  return {
    id: `db-${payload.external_id}-${state.clock}`,
    platform: payload.platform,
    connection_id: payload.connection_id ?? null,
    external_id: payload.external_id,
    published_at: payload.published_at,
    title: payload.title ?? null,
    description: payload.description ?? null,
    caption: payload.caption ?? null,
    duration_seconds: payload.duration_seconds ?? null,
    permalink: payload.permalink ?? null,
    thumbnail_url: payload.thumbnail_url ?? null,
    media_url: payload.media_url ?? null,
    content_format: payload.content_format ?? null,
    status: payload.status ?? "published",
    analysis_status: "pending",
    analysis_input_text: null,
    transcription_status: payload.transcription_status ?? "not_applicable",
    transcription_model: payload.transcription_model ?? null,
    transcription_error: payload.transcription_error ?? null,
    transcription_updated_at: payload.transcription_updated_at ?? null,
    raw_payload: payload.raw_payload ?? {},
    created_at: timestamp,
    updated_at: timestamp,
  };
}

function createQuery(table: string) {
  if (table !== "content_items") {
    throw new Error(`Unexpected table ${table}`);
  }

  const filters: Array<[string, unknown]> = [];
  let operation: "select" | "upsert" = "select";
  let payload: Row | null = null;

  const execute = () => {
    if (operation === "upsert") {
      state.writes.push({ ...payload! });
      const existing = state.rows.get(contentKey(payload!));
      const next = existing ? Object.assign(existing, payload) : makeRow(payload!);
      state.rows.set(contentKey(next), next);
      return { data: { ...next }, error: null };
    }

    const existing = [...state.rows.values()].find((row) =>
      filters.every(([column, value]) => row[column] === value),
    );
    return { data: existing ? { ...existing } : null, error: null };
  };

  const query = {
    upsert: (value: Row) => {
      operation = "upsert";
      payload = value;
      return query;
    },
    select: () => query,
    eq: (column: string, value: unknown) => {
      filters.push([column, value]);
      return query;
    },
    maybeSingle: () => Promise.resolve(execute()),
    single: () => Promise.resolve(execute()),
  };

  return query;
}

const item: NormalizedContentInput = {
  platform: "instagram",
  connectionId: "conn-1",
  externalId: "ext-1",
  publishedAt: "2026-03-10T12:00:00.000Z",
  title: "Reel",
  description: null,
  caption: null,
  durationSeconds: 30,
  permalink: null,
  thumbnailUrl: null,
  mediaUrl: "https://cdn.test/reel.mp4",
  metrics: { views: 10 },
  rawPayload: { media_product_type: "REELS" },
  textAssets: [],
};

function stored() {
  return state.rows.get("instagram:ext-1")!;
}

describe("upsertContentItem preserves background state", () => {
  beforeEach(() => {
    state.rows.clear();
    state.writes = [];
    state.clock = 0;
    getSupabaseAdminMock.mockReturnValue({ from: createQuery });
  });

  it("conserva analysisError al reemplazar raw_payload (cooldown y maximo de intentos)", async () => {
    const analysisError = { at: "2026-03-10T00:00:00.000Z", attempts: 4, message: "fallo" };
    state.rows.set("instagram:ext-1", makeRow({
      ...item,
      external_id: "ext-1",
      raw_payload: { stale: true, analysisError },
    }));

    await upsertContentItem(item);

    expect(stored().raw_payload).toEqual({ ...item.rawPayload, analysisError });
  });

  it("conserva el contador de intentos de transcripcion (tope automatico)", async () => {
    state.rows.set("instagram:ext-1", makeRow({
      ...item,
      external_id: "ext-1",
      raw_payload: { stale: true, transcriptionAttempts: 4 },
    }));

    await upsertContentItem(item);

    expect(stored().raw_payload).toEqual({ ...item.rawPayload, transcriptionAttempts: 4 });
  });

  it("no inventa analysisError en filas nuevas", async () => {
    await upsertContentItem(item);

    expect(stored().raw_payload).toEqual(item.rawPayload);
  });

  it.each(["processing", "ready", "failed"])("nunca escribe el estado de transcripcion (%s)", async (status) => {
    state.rows.set("instagram:ext-1", makeRow({ ...item, external_id: "ext-1", transcription_status: status }));

    const result = await upsertContentItem(item);

    expect(result.transcriptionStatus).toBe(status);
    expect(state.writes).toHaveLength(1);
    expect(Object.keys(state.writes[0]).filter((key) => key.startsWith("transcription_"))).toEqual([]);
  });
});
