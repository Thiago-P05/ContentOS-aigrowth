import { isValidElement, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ContentPage from "./page";
import { AnalyzeContentButton } from "@/components/analyze-content-button";
import { ContentKindLabel } from "@/components/content-kind-label";
import { TranscribeContentButton } from "@/components/transcribe-content-button";
import { TranscriptReadyBadge } from "@/components/reel-transcription-card";
import { Badge } from "@/components/ui/badge";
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

function textOf(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (isValidElement<Record<string, unknown>>(node)) {
    return textOf(node.props.children as ReactNode);
  }
  return "";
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

describe("content library YouTube labels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listConnections.mockResolvedValue([]);
  });

  it("explica Short/Video en la etiqueta, fuera del link y sin parrafo fijo", async () => {
    listPage.mockResolvedValue({
      items: [libraryItem("short", { platform: "youtube", rawPayload: { contentDetails: { duration: "PT1M" } } })],
      nextCursor: null,
    });

    const tree = await ContentPage({ searchParams: Promise.resolve({ platform: "youtube" }) });

    const [label] = collect(tree, ContentKindLabel);
    expect(label.props).toMatchObject({ kind: "Short", criterion: expect.stringContaining("5 min") });
    expect(collect(tree, Link).flatMap((link) => collect(link, ContentKindLabel))).toEqual([]);
    expect(textOf(tree)).not.toContain("No es la clasificación oficial");
  });
});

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

  it("mantiene los botones lado a lado en la tarjeta y no los apila", async () => {
    listPage.mockResolvedValue({
      items: [
        libraryItem("content-a", {
          analysisStatus: "failed",
          transcriptionStatus: "failed",
        }),
      ],
      nextCursor: null,
    });

    const tree = await ContentPage({ searchParams: Promise.resolve({}) });
    const actionRows = collectElements(
      tree,
      (element) =>
        typeof element.props.className === "string" &&
        element.props.className.includes("border-t border-border p-3"),
    );

    expect(actionRows).toHaveLength(1);
    expect(actionRows[0].props.className).toContain("flex-row");
    expect(actionRows[0].props.className).not.toContain("flex-col");
    expect(collect(actionRows[0], AnalyzeContentButton)).toHaveLength(1);
    expect(collect(actionRows[0], TranscribeContentButton)).toHaveLength(1);
  });

  it("muestra Pendiente y Transcripto juntos si solo falta analizar", async () => {
    listPage.mockResolvedValue({
      items: [libraryItem("only-transcribed", {
        analysisStatus: "pending",
        hasInsight: false,
        transcriptionStatus: "ready",
      })],
      nextCursor: null,
    });
    const tree = await ContentPage({ searchParams: Promise.resolve({}) });
    expect(collect(tree, Badge).map(textOf)).toEqual(["Pendiente"]);
    expect(collect(tree, TranscriptReadyBadge)).toHaveLength(1);
    expect(collect(tree, AnalyzeContentButton)).toHaveLength(1);
    expect(collect(tree, TranscribeContentButton)).toHaveLength(0);
  });

  it("muestra Transcripto junto a Analizado cuando la transcripcion esta lista", async () => {
    listPage.mockResolvedValue({
      items: [
        libraryItem("content-ready", {
          analysisStatus: "ready",
          transcriptionStatus: "ready",
        }),
      ],
      nextCursor: null,
    });

    const tree = await ContentPage({ searchParams: Promise.resolve({}) });
    const badges = collect(tree, Badge);
    const transcriptBadges = collect(tree, TranscriptReadyBadge);

    expect(badges.map(textOf)).toEqual(["Analizado"]);
    expect(transcriptBadges).toHaveLength(1);
    const statusRows = collectElements(tree, (element) => {
      const children = element.props.children;
      if (!Array.isArray(children)) return false;
      return (
        children.some((child) => isValidElement(child) && child.type === Badge) &&
        children.some((child) => isValidElement(child) && child.type === TranscriptReadyBadge)
      );
    });
    expect(statusRows).toHaveLength(1);
    expect(collect(tree, TranscribeContentButton)).toHaveLength(0);
  });
});
