import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ContentPage from "./page";
import { AnalyzeContentButton } from "@/components/analyze-content-button";
import { TranscribeContentButton } from "@/components/transcribe-content-button";
import type { ContentLibraryItem } from "@/lib/types";

const { listConnections, listPage, redirect } = vi.hoisted(() => ({
  listConnections: vi.fn(),
  listPage: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock("@/lib/server-auth", () => ({ requireAllowedPageUser: vi.fn() }));
vi.mock("@/lib/supabase/repository", () => ({ listPlatformConnections: listConnections }));
vi.mock("@/lib/supabase/read-repository", () => ({ listContentLibraryPage: listPage }));
vi.mock("@/lib/env", () => ({
  getMissingEnvKeys: () => [],
  hasInstagramLegacyConfig: () => true,
  hasSupabaseConfig: () => true,
}));
vi.mock("next/navigation", () => ({ redirect, useRouter: vi.fn() }));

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

function libraryItem(
  id: string,
  overrides: Partial<ContentLibraryItem> = {},
): ContentLibraryItem {
  return {
    id,
    platform: "instagram",
    connectionId: "connection-1",
    publishedAt: "2026-03-01T12:00:00.000Z",
    title: id,
    caption: null,
    mediaUrl: "https://example.com/reel.mp4",
    thumbnailUrl: null,
    analysisStatus: "pending",
    analysisProcessingStartedAt: null,
    transcriptionStatus: "pending",
    transcriptionUpdatedAt: null,
    rawPayload: { media_product_type: "REELS" },
    latestMetrics: {},
    hasInsight: false,
    ...overrides,
  };
}

describe("content library manual actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listConnections.mockResolvedValue([]);
  });

  it("muestra analizar y transcribir por separado sin exigir el estado del otro", async () => {
    const staleProcessingStartedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const items = [
      libraryItem("content-a", {
        analysisStatus: "ready",
        transcriptionStatus: "failed",
      }),
      libraryItem("content-b", {
        analysisStatus: "failed",
        transcriptionStatus: "ready",
      }),
      libraryItem("content-c", {
        analysisStatus: "processing",
        analysisProcessingStartedAt: staleProcessingStartedAt,
        transcriptionStatus: "processing",
        transcriptionUpdatedAt: staleProcessingStartedAt,
      }),
      libraryItem("content-d", {
        analysisStatus: "pending",
        transcriptionStatus: "pending",
        mediaUrl: null,
      }),
    ];
    listPage.mockResolvedValue({ items, nextCursor: null });

    const tree = await ContentPage({ searchParams: Promise.resolve({}) });
    const analyzeActions = collect(tree, AnalyzeContentButton);
    const transcribeActions = collect(tree, TranscribeContentButton);

    expect(redirect).not.toHaveBeenCalled();
    expect(analyzeActions.map((action) => action.props.contentId)).toEqual([
      "content-b",
      "content-c",
      "content-d",
    ]);
    expect(transcribeActions.map((action) => action.props.contentId)).toEqual([
      "content-a",
      "content-c",
    ]);
    expect(transcribeActions[0].props).toEqual({
      contentId: "content-a",
      status: "failed",
      eligible: true,
      compact: true,
      canRetryProcessing: false,
    });
    expect(transcribeActions[1].props).toMatchObject({
      contentId: "content-c",
      status: "processing",
      canRetryProcessing: true,
    });
    for (const action of analyzeActions) {
      expect(action.props).not.toHaveProperty("transcriptionStatus");
    }
    for (const action of transcribeActions) {
      expect(action.props).not.toHaveProperty("analysisStatus");
    }
  });
});
