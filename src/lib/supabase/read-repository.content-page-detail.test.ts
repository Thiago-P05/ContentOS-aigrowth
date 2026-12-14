import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getContentDetail, getContentPageDetail } from "@/lib/supabase/read-repository";
import type { AIInsightRow, ContentRow, SnapshotRow, TextAssetRow } from "@/lib/supabase/types";

const { getSupabaseAdminMock } = vi.hoisted(() => ({
  getSupabaseAdminMock: vi.fn(),
}));

vi.mock("@/lib/env", async () => {
  const actual = await vi.importActual<typeof import("@/lib/env")>("@/lib/env");
  return {
    ...actual,
    hasSupabaseConfig: () => true,
    getMissingEnvKeys: () => [],
  };
});

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: getSupabaseAdminMock,
}));

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  };
});

vi.mock("next/server", () => ({
  after: () => {},
}));

type MockCall = {
  table: string;
  eq: Record<string, unknown>;
  in: Record<string, unknown[]>;
  limit: number | null;
  maybeSingle: boolean;
  orders: Array<{ column: string; ascending: boolean }>;
};

const state: {
  content: ContentRow[];
  snapshots: SnapshotRow[];
  textAssets: TextAssetRow[];
  insights: AIInsightRow[];
  calls: MockCall[];
} = {
  content: [],
  snapshots: [],
  textAssets: [],
  insights: [],
  calls: [],
};

function rowsForTable(table: string): Array<Record<string, unknown>> {
  switch (table) {
    case "content_items":
      return state.content;
    case "content_metric_snapshots":
      return state.snapshots;
    case "content_text_assets":
    case "effective_content_text_assets":
      return state.textAssets;
    case "ai_insights":
      return state.insights;
    default:
      return [];
  }
}

function execute(call: MockCall) {
  let rows = rowsForTable(call.table).filter((row) => {
    for (const [column, value] of Object.entries(call.eq)) {
      if (row[column] !== value) {
        return false;
      }
    }
    for (const [column, values] of Object.entries(call.in)) {
      if (!values.includes(row[column])) {
        return false;
      }
    }
    return true;
  });

  for (const order of [...call.orders].reverse()) {
    rows = [...rows].sort((left, right) => {
      const compared = String(left[order.column] ?? "").localeCompare(String(right[order.column] ?? ""));
      return order.ascending ? compared : -compared;
    });
  }

  if (typeof call.limit === "number") {
    rows = rows.slice(0, call.limit);
  }

  if (call.maybeSingle) {
    return { data: rows[0] ?? null, error: null };
  }

  return { data: rows, error: null };
}

function createQuery(table: string) {
  const call: MockCall = {
    table,
    eq: {},
    in: {},
    limit: null,
    maybeSingle: false,
    orders: [],
  };
  state.calls.push(call);

  const query = {
    select() {
      return query;
    },
    eq(column: string, value: unknown) {
      call.eq[column] = value;
      return query;
    },
    in(column: string, values: unknown[]) {
      call.in[column] = values;
      return query;
    },
    order(column: string, options?: { ascending?: boolean }) {
      call.orders.push({ column, ascending: options?.ascending !== false });
      return query;
    },
    limit(value: number) {
      call.limit = value;
      return query;
    },
    maybeSingle() {
      call.maybeSingle = true;
      return Promise.resolve(execute(call));
    },
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
      try {
        return Promise.resolve(execute(call)).then(resolve, reject);
      } catch (error) {
        return Promise.reject(error).then(resolve, reject);
      }
    },
  };

  return query;
}

function contentRow(id: string): ContentRow {
  return {
    id,
    platform: "instagram",
    connection_id: "ig-1",
    external_id: id,
    published_at: "2026-03-10T12:00:00.000Z",
    title: "Reel",
    description: null,
    caption: null,
    duration_seconds: 12,
    permalink: null,
    thumbnail_url: null,
    media_url: null,
    content_format: null,
    status: "published",
    analysis_status: "ready",
    analysis_input_text: null,
    transcription_status: "ready",
    transcription_model: "whisper",
    transcription_error: null,
    transcription_updated_at: "2026-03-10T13:00:00.000Z",
    raw_payload: {},
    created_at: "2026-03-10T12:00:00.000Z",
    updated_at: "2026-03-10T13:00:00.000Z",
  };
}

function snapshotRow(id: string, capturedAt: string, views: number): SnapshotRow {
  return {
    id,
    content_item_id: "item-1",
    source_platform: "instagram",
    captured_at: capturedAt,
    metrics: { views },
    raw_payload: {},
    created_at: capturedAt,
  };
}

function textAssetRow(id: string, sourceType: TextAssetRow["source_type"], content: string): TextAssetRow {
  return {
    id,
    content_item_id: "item-1",
    source_type: sourceType,
    content,
    language: "es",
    raw_payload: { model: "whisper" },
    created_at: "2026-03-10T13:00:00.000Z",
    updated_at: "2026-03-10T13:00:00.000Z",
  };
}

function insightRow(): AIInsightRow {
  return {
    id: "insight-1",
    content_item_id: "item-1",
    summary: "ok",
    strengths: [],
    weaknesses: [],
    improvements: [],
    topics: [],
    hooks: [],
    hook_type: null,
    hook_assessment: null,
    evidence_mode: "text_only",
    confidence: 1,
    model: "test",
    raw_payload: {},
    created_at: "2026-03-10T13:00:00.000Z",
    updated_at: "2026-03-10T13:00:00.000Z",
  };
}

describe("content page detail projection", () => {
  beforeEach(() => {
    state.content = [contentRow("item-1")];
    state.snapshots = [
      snapshotRow("snap-old", "2026-03-01T00:00:00.000Z", 10),
      snapshotRow("snap-new", "2026-03-20T00:00:00.000Z", 90),
    ];
    state.textAssets = [
      textAssetRow("caption-1", "platform_caption", "una caption"),
      textAssetRow("transcript-1", "transcript", "hola mundo"),
    ];
    state.insights = [insightRow()];
    state.calls = [];
    getSupabaseAdminMock.mockReturnValue({
      from: (table: string) => createQuery(table),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("uses original assets before the view migration without masking other errors", async () => {
    const admin = (code: string) => ({ from: (table: string) => {
      if (table !== "effective_content_text_assets") return createQuery(table);
      const query = createQuery(table);
      return Object.assign(query, { maybeSingle: async () => ({ error: { code, message: "read failed" } }) });
    } });
    getSupabaseAdminMock.mockReturnValue(admin("PGRST205"));
    expect((await getContentPageDetail("item-1"))?.textAssets[0].content).toBe("hola mundo");
    state.calls = [];
    getSupabaseAdminMock.mockReturnValue(admin("XX000"));
    await expect(getContentPageDetail("item-1")).rejects.toThrow();
    expect(state.calls.find(call => call.table === "content_text_assets")).toBeUndefined();
  });

  it("resolves shared text as ready without changing the target status", async () => {
    state.content[0].transcription_status = "pending";
    state.textAssets[1].raw_payload = { linkedFromId: "original", linkedFromPlatform: "youtube" };
    const detail = await getContentPageDetail("item-1");
    expect(detail?.item.transcriptionStatus).toBe("ready");
    expect(detail?.textAssets[0].rawPayload.linkedFromId).toBe("original");
    expect(state.content[0].transcription_status).toBe("pending");
  });

  it("returns null when the content item is missing", async () => {
    state.content = [];
    await expect(getContentPageDetail("item-1")).resolves.toBeNull();
  });

  it("loads only the latest snapshot and transcript for the page", async () => {
    const detail = await getContentPageDetail("item-1");

    expect(detail?.snapshots.map((snapshot) => snapshot.id)).toEqual(["snap-new"]);
    expect(detail?.textAssets.map((asset) => asset.sourceType)).toEqual(["transcript"]);
    expect(detail?.insight?.id).toBe("insight-1");

    const snapshotCall = state.calls.find((call) => call.table === "content_metric_snapshots");
    expect(snapshotCall?.limit).toBe(1);
    expect(snapshotCall?.maybeSingle).toBe(true);
    expect(snapshotCall?.orders[0]).toEqual({ column: "captured_at", ascending: false });

    const textCall = state.calls.find((call) => call.table === "effective_content_text_assets");
    expect(textCall?.eq.source_type).toBe("transcript");
    expect(textCall?.limit).toBeNull();
  });

  it("keeps empty optional page fields when snapshot and transcript are absent", async () => {
    state.snapshots = [];
    state.textAssets = [textAssetRow("caption-1", "platform_caption", "una caption")];

    const detail = await getContentPageDetail("item-1");
    expect(detail?.snapshots).toEqual([]);
    expect(detail?.textAssets).toEqual([]);
  });

  it("keeps full snapshot and text-asset history for getContentDetail", async () => {
    const detail = await getContentDetail("item-1");

    expect(detail?.snapshots.map((snapshot) => snapshot.id)).toEqual(["snap-new", "snap-old"]);
    expect(detail?.textAssets.map((asset) => asset.sourceType)).toEqual(["platform_caption", "transcript"]);

    const snapshotCall = state.calls.find((call) => call.table === "content_metric_snapshots");
    expect(snapshotCall?.limit).toBeNull();
    expect(snapshotCall?.maybeSingle).toBe(false);

    const textCall = state.calls.find((call) => call.table === "effective_content_text_assets");
    expect(textCall?.eq.source_type).toBeUndefined();
  });
});
