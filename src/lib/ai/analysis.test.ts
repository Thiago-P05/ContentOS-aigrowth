import {
  buildAnalysisPlan,
  buildMetadataFallbackText,
  chooseAnalysisInput,
  getInsightPromptProfile,
} from "@/lib/ai/analysis";
import { DEFAULT_CONTENT_ANALYSIS_PROMPT } from "@/lib/ai/prompts/base";
import { buildBriefSection } from "@/lib/ai/prompts/brief";
import { buildOutputContract } from "@/lib/ai/prompts/contract";
import { buildPromptStrategy } from "@/lib/ai/prompts/rubrics";
import { getDefaultPlatformConnectionBriefFields } from "@/lib/connection-briefs";
import { maybeAnalyzeContentItem } from "@/lib/content-analysis-agent";
import type { ContentItem, TextAsset } from "@/lib/types";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: {
    OPENROUTER_API_KEY_ANALYSIS: "analysis-test-key" as string | undefined,
    OPENROUTER_API_KEY_TRANSCRIPTION: "transcription-test-key",
    OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA: "competencia-test-key",
    OPENROUTER_ANALYSIS_MODEL: "analysis-test-model",
  },
  getContentDetail: vi.fn(),
  claim: vi.fn(),
  setAnalysisState: vi.fn(),
  upsertInsight: vi.fn(),
  upsertTextAsset: vi.fn(),
  readPrompt: vi.fn(),
  constructClient: vi.fn(),
  complete: vi.fn(),
}));

vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/observability/langfuse", () => ({
  withLangfuseSpan: (_config: unknown, run: () => unknown) => run(),
  withLangfuseGeneration: (_config: unknown, run: () => unknown) => run(),
}));
vi.mock("@/lib/supabase/repository", () => ({
  getContentDetail: mocks.getContentDetail,
  claimContentAnalysisProcessing: mocks.claim,
  setAnalysisState: mocks.setAnalysisState,
  upsertInsight: mocks.upsertInsight,
  upsertTextAsset: mocks.upsertTextAsset,
}));
vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: mocks.readPrompt }) }),
    }),
  }),
}));
vi.mock("openai", () => ({
  default: class OpenAI {
    chat = { completions: { create: mocks.complete } };
    constructor(options: unknown) { mocks.constructClient(options); }
  },
}));

const brief = getDefaultPlatformConnectionBriefFields();

const baseItem: ContentItem = {
  id: "1",
  platform: "instagram",
  connectionId: null,
  externalId: "abc",
  publishedAt: "2025-12-10T12:00:00.000Z",
  title: "Como estructurar un reel",
  description: "Descripcion larga",
  caption: null,
  durationSeconds: 62,
  permalink: null,
  thumbnailUrl: null,
  mediaUrl: null,
  status: "published",
  analysisStatus: "pending",
  analysisInputText: null,
  transcriptionStatus: "not_applicable",
  transcriptionModel: null,
  transcriptionError: null,
  transcriptionUpdatedAt: null,
  rawPayload: {},
  createdAt: "2025-12-10T12:00:00.000Z",
  updatedAt: "2025-12-10T12:00:00.000Z",
};

describe("analysis helpers", () => {
  it("combina caption y transcript cuando ambos existen", () => {
    const assets: TextAsset[] = [
      {
        id: "a",
        contentItemId: "1",
        sourceType: "transcript",
        content: "Transcript disponible",
        language: "es",
        rawPayload: {},
        createdAt: "",
        updatedAt: "",
      },
      {
        id: "b",
        contentItemId: "1",
        sourceType: "official_caption",
        content: "Caption oficial",
        language: "es",
        rawPayload: {},
        createdAt: "",
        updatedAt: "",
      },
    ];

    const result = chooseAnalysisInput(baseItem, assets);

    expect(result.sourceType).toBe("transcript");
    expect(result.content).toContain("Caption oficial");
    expect(result.content).toContain("Transcript disponible");
  });

  it("arma metadata fallback sin metricas", () => {
    const result = buildMetadataFallbackText(baseItem);

    expect(result).toContain("Plataforma: instagram");
    expect(result).not.toContain("Views:");
    expect(result).not.toContain("Likes:");
  });

  it("usa prompt de historia para stories de instagram", () => {
    expect(
      getInsightPromptProfile({
        ...baseItem,
        platform: "instagram",
        rawPayload: { media_product_type: "STORY" },
      }),
    ).toBe("instagram_story");
  });

  it("usa short_video para reels", () => {
    expect(
      getInsightPromptProfile({
        ...baseItem,
        platform: "instagram",
        mediaUrl: "https://example.com/reel.mp4",
        rawPayload: { media_product_type: "REELS", media_type: "VIDEO" },
      }),
    ).toBe("short_video");
  });

  it("usa carousel para carruseles", () => {
    expect(
      getInsightPromptProfile({
        ...baseItem,
        platform: "instagram",
        rawPayload: { media_type: "CAROUSEL_ALBUM" },
      }),
    ).toBe("carousel");
  });

  it("usa long_video para YouTube", () => {
    expect(
      getInsightPromptProfile({
        ...baseItem,
        platform: "youtube",
      }),
    ).toBe("long_video");
  });

  it("usa multimodal_video para reels de instagram sin transcript", () => {
    const plan = buildAnalysisPlan(
      {
        ...baseItem,
        platform: "instagram",
        mediaUrl: "https://example.com/reel.mp4",
        rawPayload: { media_product_type: "REELS", media_type: "VIDEO" },
      },
      { sourceType: "official_caption", content: "Texto base" },
      brief,
    );

    expect(plan.evidenceMode).toBe("multimodal_video");
    expect(plan.prompt).not.toContain("Metricas:");
  });

  it("prefiere text/transcript sobre multimodal_video cuando hay transcript listo", () => {
    const plan = buildAnalysisPlan(
      {
        ...baseItem,
        platform: "instagram",
        mediaUrl: "https://example.com/reel.mp4",
        thumbnailUrl: "https://example.com/cover.jpg",
        rawPayload: { media_product_type: "REELS", media_type: "VIDEO" },
      },
      { sourceType: "transcript", content: "Caption:\nHola\n\nTranscripcion:\nHola mundo" },
      brief,
    );

    expect(plan.evidenceMode).toBe("text_plus_cover");
    expect(plan.remoteAssets).toEqual([
      { label: "Portada", url: "https://example.com/cover.jpg" },
    ]);
  });

  it("usa text_only con transcript sin portada (no reenvia video)", () => {
    const plan = buildAnalysisPlan(
      {
        ...baseItem,
        platform: "instagram",
        mediaUrl: "https://example.com/reel.mp4",
        thumbnailUrl: null,
        rawPayload: { media_product_type: "REELS", media_type: "VIDEO" },
      },
      { sourceType: "transcript", content: "Transcripcion del reel" },
      brief,
    );

    expect(plan.evidenceMode).toBe("text_only");
    expect(plan.remoteAssets).toEqual([]);
  });

  it("no incluye videoPotential en el contrato del modelo", () => {
    const contract = buildOutputContract();

    expect(contract).not.toContain("videoPotential");
  });

  it("conserva la intro por defecto exacta y sólo reemplaza esa sección", () => {
    const input = { sourceType: "official_caption", content: "Texto base" } as const;
    const intro = [
      "Sos un analista senior de contenido para una sola marca.",
      "Tu trabajo es evaluar si una pieza sirve estrategicamente para el negocio segun el publico objetivo y el formato.",
      "No uses metricas de performance para juzgar la pieza. Juzgala por fit estrategico, claridad, hook, simpleza, fuerza visual y CTA.",
    ].join("\n\n");
    const fixed = [
      buildOutputContract(),
      "Perfil de analisis: short_video",
      "Modo de evidencia: text_only",
      "Plataforma: instagram",
      "Fuente principal: official_caption",
      buildBriefSection(brief),
      buildPromptStrategy("short_video"),
      "Limitacion: no hay evidencia visual directa. Analiza solo con el texto y metadata disponible. No inventes observaciones visuales.",
      "Texto base de la pieza:",
      input.content,
    ].join("\n\n");
    const original = buildAnalysisPlan(baseItem, input, brief);
    expect(original.prompt).toBe(`${intro}\n\n${fixed}`);
    expect(buildAnalysisPlan(baseItem, input, brief, "Intro personalizada\nSegunda línea")).toEqual({
      ...original,
      prompt: `Intro personalizada\nSegunda línea\n\n${fixed}`,
    });
  });

  it("usa text_plus_cover para tiktok sin video remoto", () => {
    const plan = buildAnalysisPlan(
      {
        ...baseItem,
        platform: "tiktok",
        thumbnailUrl: "https://example.com/cover.jpg",
      },
      { sourceType: "metadata_fallback", content: "Texto base" },
      brief,
    );

    expect(plan.evidenceMode).toBe("text_plus_cover");
  });

  it("usa portada como evidencia para YouTube", () => {
    const plan = buildAnalysisPlan(
      {
        ...baseItem,
        platform: "youtube",
        thumbnailUrl: "https://example.com/youtube-cover.jpg",
      },
      { sourceType: "official_caption", content: "Texto base" },
      brief,
    );

    expect(plan.promptProfile).toBe("long_video");
    expect(plan.evidenceMode).toBe("text_plus_cover");
  });
});

describe("prompt persistido en maybeAnalyzeContentItem → OpenRouter", () => {
  const item = { ...baseItem, caption: "Contenido de prueba" };
  const detail = { item, snapshots: [], textAssets: [], insight: null };

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.env.OPENROUTER_API_KEY_ANALYSIS = "analysis-test-key";
    mocks.getContentDetail.mockResolvedValue(detail);
    mocks.claim.mockResolvedValue("claim-token");
    mocks.setAnalysisState.mockResolvedValue(undefined);
    mocks.complete.mockResolvedValue({ choices: [{ message: { content: '{"summary":"Resumen"}' } }] });
  });

  it.each(["ready", "fallback"])("reusa %s sin buscar el prompt ni llamar al LLM", async (analysisStatus) => {
    mocks.getContentDetail.mockResolvedValueOnce({
      ...detail,
      item: { ...item, analysisStatus },
      insight: { videoPotential: null },
    });
    expect(await maybeAnalyzeContentItem(item)).toMatchObject({ attempted: false, outcome: "reused" });
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.readPrompt).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
  });

  it("no lee el prompt en cooldown ni ante un claim denegado", async () => {
    mocks.getContentDetail.mockResolvedValueOnce({
      ...detail,
      item: {
        ...item, analysisStatus: "failed",
        rawPayload: { analysisError: { at: new Date().toISOString(), attempts: 1 } },
      },
    });
    expect(await maybeAnalyzeContentItem(item)).toMatchObject({ attempted: false, outcome: "skipped" });
    expect(mocks.claim).not.toHaveBeenCalled();

    mocks.claim.mockResolvedValueOnce(false);
    expect(await maybeAnalyzeContentItem(item)).toMatchObject({ attempted: false, outcome: "skipped" });
    expect(mocks.readPrompt).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
  });

  it("no usa las keys de transcripción/competencia ni consulta el prompt si falta la key de análisis", async () => {
    mocks.env.OPENROUTER_API_KEY_ANALYSIS = undefined;
    expect(await maybeAnalyzeContentItem(item)).toMatchObject({
      outcome: "failed", error: "OpenRouter no esta configurado para analisis.",
    });
    expect(mocks.readPrompt).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
  });

  it("aplica el override y sigue generando con el default si falta la migración", async () => {
    const override = "Prioriza claridad de la propuesta.";
    mocks.readPrompt
      .mockResolvedValueOnce({ data: { prompt: override }, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "PGRST205" } });
    for (const intro of [override, DEFAULT_CONTENT_ANALYSIS_PROMPT]) {
      expect(await maybeAnalyzeContentItem(item)).toMatchObject({ attempted: true, outcome: "fallback" });
      expect(mocks.complete).toHaveBeenLastCalledWith(expect.objectContaining({
        model: "analysis-test-model",
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: [{ type: "text", text: expect.stringContaining(`${intro}\n\n${buildOutputContract()}`) }] }],
      }));
    }
    expect(mocks.readPrompt).toHaveBeenCalledTimes(2);
    expect(mocks.upsertInsight).toHaveBeenCalledTimes(2);
  });

  it("distingue errores de permisos de una tabla faltante y no llama al LLM", async () => {
    mocks.readPrompt.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "permission denied" } });
    expect(await maybeAnalyzeContentItem(item)).toMatchObject({
      outcome: "failed", error: expect.stringContaining("42501"),
    });
    expect(mocks.complete).not.toHaveBeenCalled();
  });
});
