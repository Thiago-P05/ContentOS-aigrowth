import { describe, expect, it } from "vitest";
import {
  buildAgentPromptParts,
  getAgentSystemPrompt,
  normalizeAgentUsage,
  toAgentReferenceContent,
} from "@/lib/agents/chat";
import type { AgentMessage, AgentThread, ContentListItem, TextAsset } from "@/lib/types";

function buildThread(): AgentThread {
  return {
    id: "thread-1",
    title: "Ideas de contenido",
    agentType: "content_assistant",
    platform: "instagram",
    connectionId: "connection-1",
    createdAt: "2026-04-01T00:00:00.000Z",
    updatedAt: "2026-04-01T00:00:00.000Z",
  };
}

function buildMessage(index: number, role: AgentMessage["role"], content: string): AgentMessage {
  return {
    id: `message-${index}`,
    threadId: "thread-1",
    role,
    content,
    model: null,
    metadata: {},
    createdAt: `2026-04-01T00:00:${String(index).padStart(2, "0")}.000Z`,
  };
}

function buildContentItem(): ContentListItem {
  return {
    id: "content-1",
    platform: "instagram",
    connectionId: "connection-1",
    externalId: "external-1",
    publishedAt: "2026-04-01T00:00:00.000Z",
    title: null,
    description: null,
    caption: "Caption del contenido",
    durationSeconds: null,
    permalink: null,
    thumbnailUrl: null,
    mediaUrl: null,
    status: "published",
    analysisStatus: "ready",
    analysisInputText: null,
    transcriptionStatus: "ready",
    transcriptionModel: "gemini",
    transcriptionError: null,
    transcriptionUpdatedAt: "2026-04-01T00:00:00.000Z",
    rawPayload: {},
    createdAt: "2026-04-01T00:00:00.000Z",
    updatedAt: "2026-04-01T00:00:00.000Z",
    latestMetrics: {
      views: 1000,
      reach: 800,
      likes: 100,
      comments: 20,
      shares: 10,
      saves: 30,
    },
    latestInsight: {
      id: "insight-1",
      contentItemId: "content-1",
      summary: "Buen hook y promesa clara.",
      strengths: ["Hook claro"],
      weaknesses: ["CTA mejorable"],
      improvements: ["Pedir una palabra clave"],
      topics: ["IA"],
      hooks: ["Tu negocio pierde tiempo"],
      hookType: "dolor",
      hookAssessment: "Funciona porque ataca un dolor concreto.",
      evidenceMode: "text_only",
      confidence: 0.8,
      model: "gemini",
      videoPotential: null,
      rawPayload: {},
      createdAt: "2026-04-01T00:00:00.000Z",
      updatedAt: "2026-04-01T00:00:00.000Z",
    },
  };
}

function buildTranscriptAsset(content: string): TextAsset {
  return {
    id: "text-1",
    contentItemId: "content-1",
    sourceType: "transcript",
    content,
    language: "es",
    rawPayload: {},
    createdAt: "2026-04-01T00:00:00.000Z",
    updatedAt: "2026-04-01T00:00:00.000Z",
  };
}

describe("agent chat helpers", () => {
  it("incluye comandos del content assistant dentro del system prompt", () => {
    const prompt = getAgentSystemPrompt("content_assistant");

    expect(prompt).toContain("## COMANDOS DISPONIBLES");
    expect(prompt).toContain("/ideas");
    expect(prompt).toContain("/guion");
  });

  it("arma prompt separado en system y user context", () => {
    const parts = buildAgentPromptParts(
      buildThread(),
      [
        buildMessage(1, "user", "Hola"),
        buildMessage(2, "assistant", "Que necesitas?"),
      ],
      {
        platform: "instagram",
        activeCommand: null,
        referenceContent: [],
      } as never,
    );

    expect(parts.system).toContain("Sos el Asistente de Contenido");
    expect(parts.user).toContain("Contexto de negocio");
    expect(parts.user).toContain("USER: Hola");
    expect(parts.user).toContain("ASSISTANT: Que necesitas?");
  });

  it("normaliza usage de distintos providers", () => {
    expect(
      normalizeAgentUsage("gemini", "gemini-2.5-flash", 1200, {
        promptTokenCount: 100,
        candidatesTokenCount: 50,
        totalTokenCount: 150,
      }),
    ).toMatchObject({ inputTokens: 100, outputTokens: 50, totalTokens: 150 });

    expect(
      normalizeAgentUsage("openai", "gpt-5-mini", 900, {
        input_tokens: 40,
        output_tokens: 20,
      }),
    ).toMatchObject({ inputTokens: 40, outputTokens: 20, totalTokens: 60 });

    expect(
      normalizeAgentUsage("openai", "openai/gpt-5-mini", 900, {
        prompt_tokens: 1000,
        completion_tokens: 500,
      }),
    ).toMatchObject({
      inputTokens: 1000,
      outputTokens: 500,
      totalTokens: 1500,
      inputCostUsd: 0.00025,
      outputCostUsd: 0.001,
      totalCostUsd: 0.00125,
    });
  });

  it("crea referenceContent compacto con transcript e insight existente", () => {
    const reference = toAgentReferenceContent(
      buildContentItem(),
      [buildTranscriptAsset("x".repeat(1400))],
    );

    expect(reference.metrics.views).toBe(1000);
    expect(reference.transcriptExcerpt?.length).toBeLessThanOrEqual(1203);
    expect(reference.aiInsight?.summary).toContain("Buen hook");
    expect(reference.aiInsight?.improvements).toEqual(["Pedir una palabra clave"]);
  });
});
