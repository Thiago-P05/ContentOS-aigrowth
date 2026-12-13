import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ContentDetailPage from "./page";
import { AIAnalysisCard } from "@/components/ai-analysis-card";
import { AnalyzeContentButton } from "@/components/analyze-content-button";
import { ReelTranscriptionCard } from "@/components/reel-transcription-card";
import { TranscribeContentButton } from "@/components/transcribe-content-button";

const { detail, options, notFound } = vi.hoisted(() => ({
  detail: vi.fn(),
  options: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("not found");
  }),
}));

vi.mock("@/lib/server-auth", () => ({ requireAllowedPageUser: vi.fn() }));
vi.mock("@/lib/supabase/repository", () => ({
  getContentPageDetail: detail,
  listContentScriptAssociationOptions: options,
}));
vi.mock("next/navigation", () => ({ notFound, useRouter: vi.fn() }));

const contentId = "12345678-1234-4234-8234-123456789abc";

function collect(
  node: ReactNode,
  type: unknown,
  out: Array<ReactElement<Record<string, unknown>>> = [],
) {
  if (Array.isArray(node)) {
    for (const child of node) collect(child, type, out);
    return out;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return out;
  if (node.type === type) out.push(node);
  collect(node.props.children as ReactNode, type, out);
  return out;
}

function collectElements(
  node: ReactNode,
  predicate: (element: ReactElement<Record<string, unknown>>) => boolean,
  out: Array<ReactElement<Record<string, unknown>>> = [],
) {
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, predicate, out);
    return out;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return out;
  if (predicate(node)) out.push(node);
  collectElements(node.props.children as ReactNode, predicate, out);
  return out;
}

function findElement(
  node: ReactNode,
  type: unknown,
): ReactElement<Record<string, unknown>> | undefined {
  return collect(node, type)[0];
}

function detailResult(overrides: {
  item?: Record<string, unknown>;
  textAssets?: Array<Record<string, unknown>>;
} = {}) {
  return {
    item: {
      id: contentId,
      platform: "instagram",
      externalId: "external-1",
      title: "Reel de prueba",
      caption: null,
      contentFormat: "Reel",
      rawPayload: { media_product_type: "REELS" },
      publishedAt: "2026-01-01T00:00:00Z",
      thumbnailUrl: null,
      mediaUrl: "https://example.com/reel.mp4",
      permalink: null,
      analysisStatus: "ready",
      analysisProcessingStartedAt: null,
      transcriptionStatus: "ready",
      transcriptionModel: "model/transcription",
      transcriptionError: "provider error detail",
      transcriptionUpdatedAt: "2026-01-02T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
      ...overrides.item,
    },
    snapshots: [],
    textAssets: overrides.textAssets ?? [],
    insight: null,
  };
}

describe("content detail manual actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    detail.mockResolvedValue(detailResult());
    options.mockResolvedValue([]);
  });

  it("renderiza analizar y transcribir como acciones independientes y lado a lado", async () => {
    detail.mockResolvedValue(
      detailResult({
        item: {
          analysisStatus: "failed",
          transcriptionStatus: "failed",
        },
      }),
    );

    const tree = await ContentDetailPage({ params: Promise.resolve({ id: contentId }) });
    const analyzeActions = collect(tree, AnalyzeContentButton);
    const transcribeActions = collect(tree, TranscribeContentButton);

    expect(analyzeActions).toHaveLength(1);
    expect(transcribeActions).toHaveLength(1);
    expect(analyzeActions[0].props).toMatchObject({
      contentId,
      status: "failed",
      compact: true,
    });
    expect(transcribeActions[0].props).toEqual({
      contentId,
      status: "failed",
      eligible: true,
      compact: true,
      canRetryProcessing: false,
    });
    expect(transcribeActions[0].props).not.toHaveProperty("analysisStatus");

    const actionRows = collectElements(
      tree,
      (element) =>
        typeof element.props.className === "string" &&
        element.props.className.includes("flex w-full flex-row items-start gap-2"),
    );
    expect(actionRows).toHaveLength(1);
    expect(actionRows[0].props.className).not.toContain("flex-col");
    expect(collect(actionRows[0], AnalyzeContentButton)).toHaveLength(1);
    expect(collect(actionRows[0], TranscribeContentButton)).toHaveLength(1);
  });

  it("muestra Transcripto junto a Analizado y evita repetir la transcripcion", async () => {
    const tree = await ContentDetailPage({ params: Promise.resolve({ id: contentId }) });

    const analysisCard = findElement(tree, AIAnalysisCard);
    const transcriptionCard = findElement(tree, ReelTranscriptionCard);

    expect(analysisCard?.props.transcriptionStatus).toBe("ready");
    expect(transcriptionCard?.props).toMatchObject({
      status: "ready",
      eligible: true,
    });
    expect(collect(tree, TranscribeContentButton)).toHaveLength(0);
    expect(collect(tree, AnalyzeContentButton)).toHaveLength(0);
  });

  it("cuenta un transcriptAsset real aunque el estado persistido sea viejo", async () => {
    detail.mockResolvedValue(
      detailResult({
        item: {
          transcriptionStatus: "pending",
          transcriptionModel: null,
          transcriptionError: null,
        },
        textAssets: [
          {
            id: "asset-1",
            contentItemId: contentId,
            sourceType: "transcript",
            content: "Transcripcion real guardada",
            language: "es",
            rawPayload: { model: "model/transcript-asset" },
            createdAt: "2026-01-03T00:00:00Z",
            updatedAt: "2026-01-03T00:00:00Z",
          },
        ],
      }),
    );

    const tree = await ContentDetailPage({ params: Promise.resolve({ id: contentId }) });
    const analysisCard = findElement(tree, AIAnalysisCard);
    const transcriptionCard = findElement(tree, ReelTranscriptionCard);

    expect(analysisCard?.props.transcriptionStatus).toBe("ready");
    expect(transcriptionCard?.props).toMatchObject({
      status: "ready",
      transcript: "Transcripcion real guardada",
      model: "model/transcript-asset",
    });
    expect(collect(tree, TranscribeContentButton)).toHaveLength(0);
  });
});
