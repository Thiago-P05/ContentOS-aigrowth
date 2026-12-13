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

function findElement(
  node: ReactNode,
  type: unknown,
): ReactElement<Record<string, unknown>> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, type);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return undefined;
  if (node.type === type) return node;
  return findElement(node.props.children as ReactNode, type);
}

function findAction(
  tree: ReactNode,
  cardType: unknown,
  actionType: unknown,
): ReactElement<Record<string, unknown>> | undefined {
  const card = findElement(tree, cardType);
  const action = card?.props.action;
  if (!isValidElement<Record<string, unknown>>(action)) return undefined;
  return action.type === actionType ? action : undefined;
}

describe("content detail manual actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    detail.mockResolvedValue({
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
        transcriptionStatus: "failed",
        transcriptionModel: "model/transcription",
        transcriptionError: "provider error detail",
        transcriptionUpdatedAt: "2026-01-02T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
      },
      snapshots: [],
      textAssets: [],
      insight: null,
    });
    options.mockResolvedValue([]);
  });

  it("renderiza analizar y transcribir como acciones independientes", async () => {
    const tree = await ContentDetailPage({ params: Promise.resolve({ id: contentId }) });

    const analyzeAction = findAction(tree, AIAnalysisCard, AnalyzeContentButton);
    const transcribeAction = findAction(tree, ReelTranscriptionCard, TranscribeContentButton);

    expect(analyzeAction).toBeDefined();
    expect(transcribeAction).toBeDefined();
    expect(analyzeAction).not.toBe(transcribeAction);
    expect(analyzeAction?.props).toMatchObject({ contentId, status: "ready" });
    expect(transcribeAction?.props).toEqual({
      contentId,
      status: "failed",
      eligible: true,
      canRetryProcessing: false,
    });
    expect(transcribeAction?.props).not.toHaveProperty("analysisStatus");
  });
});
