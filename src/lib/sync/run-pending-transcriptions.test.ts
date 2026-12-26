import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasTranscriptionEnabledAccount,
  listPendingTranscriptionIds,
  MAX_VIDEOS_PER_RUN,
  transcribePendingInline,
  transcribePendingVideo,
  YOUTUBE_CAPTION_VIDEOS_PER_DAY,
} from "@/lib/sync/run-pending-transcriptions";
import type { ContentRow } from "@/lib/supabase/types";

const mocks = vi.hoisted(() => ({
  connections: vi.fn(), candidates: vi.fn(), transcriptIds: vi.fn(), rowById: vi.fn(), count: vi.fn(),
  claim: vi.fn(), textAssets: vi.fn(), setState: vi.fn(), upsertAsset: vi.fn(), provider: vi.fn(), legacy: vi.fn(),
}));

vi.mock("@/lib/supabase/queries", () => ({
  fetchTranscriptionCandidateRows: mocks.candidates,
  fetchContentLibraryTranscriptIds: mocks.transcriptIds,
  fetchContentRowById: mocks.rowById,
  countYouTubeTranscriptionsSince: mocks.count,
}));
vi.mock("@/lib/supabase/repository", () => ({
  listPlatformConnections: mocks.connections,
  claimContentTranscriptionProcessing: mocks.claim,
  getContentTextAssets: mocks.textAssets,
  setTranscriptionState: mocks.setState,
  upsertTextAsset: mocks.upsertAsset,
}));
vi.mock("@/lib/ai/analysis", () => ({ transcribeRemoteMedia: mocks.provider }));
vi.mock("@/lib/ai/legacy-openrouter-config", () => ({
  createLegacyOpenRouterConfigResolver: () => async () => ({ model: "vendor/model", apiKey: "key" }),
  resolveLegacyOpenRouterConfig: vi.fn(),
}));
vi.mock("@/lib/observability/langfuse", () => ({
  withLangfuseSpan: (_: unknown, run: () => unknown) => run(),
}));
vi.mock("@/lib/env", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/env")>(),
  hasInstagramLegacyConfig: mocks.legacy,
}));

const CAPTIONS = "https://www.googleapis.com/auth/youtube.force-ssl";
const account = (id: string, overrides: Record<string, unknown> = {}) => ({
  id, platform: "instagram", status: "active", scopes: [],
  autoAnalysisEnabled: false, autoTranscriptionEnabled: true, ...overrides,
});
const ago = (minutes: number) => new Date(Date.now() - minutes * 60 * 1000).toISOString();

function row(id: string, overrides: Partial<ContentRow> = {}): ContentRow {
  return {
    id, platform: "instagram", connection_id: "c1", external_id: id, published_at: "2026-03-10T12:00:00.000Z",
    title: id, description: null, caption: null, duration_seconds: 30, permalink: null, thumbnail_url: null,
    media_url: "https://cdn.test/reel.mp4", content_format: null, status: "published", analysis_status: "pending",
    analysis_input_text: null, transcription_status: "not_applicable", transcription_model: null,
    transcription_error: null, transcription_updated_at: null, raw_payload: { media_product_type: "REELS" },
    created_at: "2026-03-10T12:00:00.000Z", updated_at: "2026-03-10T12:00:00.000Z", ...overrides,
  };
}

const youtube = (id: string, overrides: Partial<ContentRow> = {}) => row(id, {
  platform: "youtube", connection_id: "yt", media_url: null, permalink: "https://www.youtube.com/watch?v=" + id,
  raw_payload: { status: { privacyStatus: "public" } }, ...overrides,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  mocks.connections.mockResolvedValue([account("c1")]);
  mocks.legacy.mockReturnValue(false);
  mocks.candidates.mockResolvedValue([]);
  mocks.transcriptIds.mockResolvedValue([]);
  mocks.count.mockResolvedValue(0);
  mocks.textAssets.mockResolvedValue([]);
  mocks.claim.mockResolvedValue("claim-token");
  mocks.provider.mockResolvedValue("texto");
  mocks.setState.mockResolvedValue(true);
});

describe("listPendingTranscriptionIds", () => {
  it("pide solo las cuentas activas con el interruptor, tambien con el analisis apagado", async () => {
    mocks.connections.mockResolvedValue([
      account("c1"),
      account("off", { autoTranscriptionEnabled: false }),
      account("gone", { status: "disconnected" }),
    ]);

    await listPendingTranscriptionIds();

    expect(mocks.candidates).toHaveBeenCalledWith({ connectionIds: ["c1"], includeLegacy: false });
  });

  it("incluye el historico y reintenta fallidos vencidos y processing con lease vencido", async () => {
    mocks.candidates.mockResolvedValue([
      row("failed-old", { transcription_status: "failed", transcription_updated_at: ago(25 * 60) }),
      row("historic"),
      row("failed-recent", { transcription_status: "failed", transcription_updated_at: ago(60) }),
      row("stale", { transcription_status: "processing", transcription_updated_at: ago(16) }),
      row("running", { transcription_status: "processing", transcription_updated_at: ago(1) }),
      row("linked-or-transcribed"),
      row("carousel", { raw_payload: { media_type: "CAROUSEL_ALBUM" } }),
      youtube("unknown-duration", { connection_id: "c1", duration_seconds: null }),
      youtube("private", { connection_id: "c1", raw_payload: { status: { privacyStatus: "private" } } }),
    ]);
    mocks.transcriptIds.mockResolvedValue([{ content_item_id: "linked-or-transcribed" }]);

    // Los fallidos van al final para que no dejen sin turno al resto.
    await expect(listPendingTranscriptionIds()).resolves.toEqual(["historic", "stale", "failed-old"]);
  });

  it("no vuelve a listar videos con 5 intentos fallidos, salvo un corte por cerrar", async () => {
    const capped = { media_product_type: "REELS", transcriptionAttempts: 5 };
    mocks.candidates.mockResolvedValue([
      row("capped-failed", { raw_payload: capped, transcription_status: "failed", transcription_updated_at: ago(25 * 60) }),
      row("capped-cut", { raw_payload: capped, transcription_status: "processing", transcription_updated_at: ago(16) }),
      row("four", { raw_payload: { ...capped, transcriptionAttempts: 4 } }),
    ]);

    await expect(listPendingTranscriptionIds()).resolves.toEqual(["capped-cut", "four"]);
  });

  it("limita cada run y no repite los ya intentados", async () => {
    mocks.candidates.mockResolvedValue(Array.from({ length: MAX_VIDEOS_PER_RUN + 5 }, (_, i) => row("v" + i)));

    const first = await listPendingTranscriptionIds();

    expect(first).toHaveLength(MAX_VIDEOS_PER_RUN);
    await expect(listPendingTranscriptionIds(first)).resolves.toEqual([]);
    await expect(listPendingTranscriptionIds(["v0"])).resolves.not.toContain("v0");
  });

  it("respeta el tope diario de subtitulos solo en cuentas de YouTube con ese permiso", async () => {
    mocks.connections.mockResolvedValue([
      account("c1"),
      account("yt", { platform: "youtube", scopes: [CAPTIONS] }),
      account("yt-public", { platform: "youtube" }),
    ]);
    mocks.candidates.mockResolvedValue([
      ...Array.from({ length: 30 }, (_, i) => youtube("quota-" + i)),
      youtube("no-quota", { connection_id: "yt-public" }),
      row("reel"),
    ]);
    mocks.count.mockResolvedValue(YOUTUBE_CAPTION_VIDEOS_PER_DAY - 2);

    await expect(listPendingTranscriptionIds()).resolves.toEqual(["quota-0", "quota-1", "no-quota", "reel"]);
    expect(mocks.count).toHaveBeenCalledWith(["yt"], expect.any(String));
  });
});

describe("transcribePendingVideo", () => {
  it("el step pago vuelve a descartar un YouTube de mas de 5 minutos", async () => {
    mocks.connections.mockResolvedValue([account("yt", { platform: "youtube" })]);
    mocks.rowById.mockResolvedValue(youtube("abcdefghijk", { duration_seconds: 301 }));

    await expect(transcribePendingVideo("abcdefghijk")).resolves.toMatchObject({ outcome: "not_applicable" });
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.provider).not.toHaveBeenCalled();
  });

  it("vuelve a mirar el interruptor: apagado a mitad de run no gasta", async () => {
    mocks.rowById.mockImplementation(async (id: string) => row(id));

    await expect(transcribePendingVideo("a")).resolves.toMatchObject({ outcome: "ready" });
    mocks.connections.mockResolvedValue([account("c1", { autoTranscriptionEnabled: false })]);
    await expect(transcribePendingVideo("b")).resolves.toMatchObject({ outcome: "not_applicable" });

    expect(mocks.provider).toHaveBeenCalledTimes(1);
    expect(mocks.claim).toHaveBeenCalledTimes(1);
  });

  it("dos ejecuciones simultaneas del mismo video pagan una sola vez", async () => {
    mocks.rowById.mockImplementation(async (id: string) => row(id));
    mocks.claim.mockResolvedValueOnce("claim-token").mockResolvedValue(null);

    const results = await Promise.all([transcribePendingVideo("a"), transcribePendingVideo("a")]);

    expect(results.map((result) => result.outcome).sort()).toEqual(["ready", "skipped"]);
    expect(mocks.provider).toHaveBeenCalledTimes(1);
  });

  it("no paga si el transcript ya existe", async () => {
    mocks.rowById.mockResolvedValue(row("a"));
    mocks.textAssets.mockResolvedValue([{ sourceType: "transcript", content: "previo", rawPayload: {} }]);

    await expect(transcribePendingVideo("a")).resolves.toMatchObject({ outcome: "reused" });
    expect(mocks.provider).not.toHaveBeenCalled();
  });

  it("registra un fallo previo al claim con cooldown sin pisar un estado nuevo", async () => {
    mocks.rowById.mockResolvedValue(row("a"));
    mocks.textAssets.mockRejectedValue(new Error("db down"));

    await expect(transcribePendingVideo("a")).resolves.toMatchObject({ outcome: "failed" });
    expect(mocks.setState).toHaveBeenCalledExactlyOnceWith("a", expect.objectContaining({
      transcriptionStatus: "failed",
      expected: { status: "not_applicable", updatedAt: null },
    }));
  });
});

describe("transcribePendingInline", () => {
  it("drena la lista y un video fallido no frena al siguiente", async () => {
    mocks.candidates.mockResolvedValue([row("a"), row("b")]);
    mocks.rowById.mockImplementation(async (id: string) => row(id));
    mocks.provider.mockRejectedValueOnce(new Error("provider down"));

    const stats = await transcribePendingInline();

    expect(stats).toMatchObject({ attempted: 2, ready: 1, failed: 1 });
  });

  it("sabe si hay alguna cuenta para transcribir", async () => {
    await expect(hasTranscriptionEnabledAccount()).resolves.toBe(true);
    mocks.connections.mockResolvedValue([account("c1", { autoTranscriptionEnabled: false })]);
    await expect(hasTranscriptionEnabledAccount()).resolves.toBe(false);
  });
});
