import { env, hasGeminiConfig } from "@/lib/env";
import { generateGeminiContent } from "@/lib/gemini";
import { fetchInstagramAudienceOverview } from "@/lib/instagram-live";
import { fetchPlatformDailyInsightRows } from "@/lib/supabase/queries";
import {
  getDashboardOverview,
  getPlatformConnectionBrief,
  getContentTextAssetsByItemIds,
  listContentCatalog,
} from "@/lib/supabase/repository";
import {
  detectContentAssistantCommand,
  getContentAssistantCommandGuide,
} from "@/lib/agents/commands";
import { getAgentDefinition } from "@/lib/agents/definitions";
import {
  estimateLangfuseCostDetails,
  withLangfuseGeneration,
  withLangfuseSpan,
} from "@/lib/observability/langfuse";
import { metricValue } from "@/lib/utils";
import type {
  AgentMessage,
  AgentThread,
  AgentType,
  AudienceOverview,
  ContentListItem,
  Platform,
  TextAsset,
} from "@/lib/types";

export type AgentProvider = "gemini" | "openai" | "xai" | "anthropic";
export const AGENT_PROMPT_HISTORY_LIMIT = 15;

const REFERENCE_CONTENT_LIMIT = 8;
const TRANSCRIPT_EXCERPT_LIMIT = 1200;

export type AgentUsageMetadata = {
  provider: AgentProvider;
  model: string;
  durationMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  inputCostUsd: number | null;
  outputCostUsd: number | null;
  totalCostUsd: number | null;
};

function toAudienceSummary(audience: AudienceOverview | null) {
  if (!audience) return null;

  return {
    sourceLabel: audience.sourceLabel,
    totalFollowers: audience.totalFollowers,
    topCountries: audience.countries.slice(0, 5),
    topCities: audience.cities.slice(0, 5),
    topProvinces: audience.provinces.slice(0, 5),
    genders: audience.genders,
    ages: audience.ages,
  };
}

function toDailyMetricsSummary(rows: Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>) {
  return rows.slice(-14).map((row) => ({
    date: row.insight_date,
    views: row.views,
    reach: row.reach,
    interactions: row.content_interactions,
    profileVisits: row.profile_visits,
    linkClicks: row.link_clicks,
    followerCount: row.follower_count,
  }));
}

export function getAgentSystemPrompt(agentType: AgentType = "content_assistant") {
  const agent = getAgentDefinition(agentType);
  return [
    agent.simpleSystemPrompt,
    agentType === "content_assistant" ? getContentAssistantCommandGuide() : null,
    "Usa primero el contexto real de la base antes de decir que no sabes.",
    "Si preguntan por rendimiento diario, revisa dailyMetrics.",
    "No inventes metricas ni cites datos que no esten en el contexto.",
    "Si falta contexto, decilo y propone el siguiente paso util.",
  ].filter(Boolean).join("\n\n");
}

function compactText(value: string | null | undefined, maxLength: number) {
  const normalized = value?.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return null;
  }

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return normalized.slice(0, maxLength).trimEnd() + "...";
}

function getTranscriptExcerpt(textAssets: TextAsset[]) {
  const transcript = textAssets.find((asset) => asset.sourceType === "transcript");
  return compactText(transcript?.content, TRANSCRIPT_EXCERPT_LIMIT);
}

function getContentMetrics(item: ContentListItem) {
  return {
    views: metricValue(item.latestMetrics, "views", "viewCount", "reach") ?? null,
    reach: metricValue(item.latestMetrics, "reach") ?? null,
    likes: metricValue(item.latestMetrics, "likes") ?? null,
    comments: metricValue(item.latestMetrics, "comments") ?? null,
    shares: metricValue(item.latestMetrics, "shares") ?? null,
    saves: metricValue(item.latestMetrics, "saves") ?? null,
  };
}

export function toAgentReferenceContent(item: ContentListItem, textAssets: TextAsset[]) {
  const insight = item.latestInsight;

  return {
    id: item.id,
    externalId: item.externalId,
    title: item.title ?? (item.caption ? item.caption.slice(0, 80) : null) ?? item.externalId,
    publishedAt: item.publishedAt,
    platform: item.platform,
    caption: compactText(item.caption, 500),
    metrics: getContentMetrics(item),
    transcriptExcerpt: getTranscriptExcerpt(textAssets),
    aiInsight: insight
      ? {
          summary: compactText(insight.summary, 700),
          hooks: insight.hooks.slice(0, 5),
          strengths: insight.strengths.slice(0, 5),
          weaknesses: insight.weaknesses.slice(0, 5),
          improvements: insight.improvements.slice(0, 5),
          topics: insight.topics.slice(0, 6),
          hookType: insight.hookType,
          hookAssessment: compactText(insight.hookAssessment, 500),
          evidenceMode: insight.evidenceMode,
          confidence: insight.confidence,
        }
      : null,
  };
}

async function buildReferenceContent(catalog: ContentListItem[]) {
  const selectedItems = catalog
    .slice()
    .sort((a, b) => {
      const left = metricValue(a.latestMetrics, "views", "viewCount", "reach") ?? 0;
      const right = metricValue(b.latestMetrics, "views", "viewCount", "reach") ?? 0;
      return right - left;
    })
    .slice(0, REFERENCE_CONTENT_LIMIT);

  if (selectedItems.length === 0) {
    return [];
  }

  let textAssetsByItemId: Map<string, TextAsset[]>;
  try {
    textAssetsByItemId = await getContentTextAssetsByItemIds(selectedItems.map((item) => item.id));
  } catch {
    textAssetsByItemId = new Map();
  }

  return selectedItems.map((item) =>
    toAgentReferenceContent(item, textAssetsByItemId.get(item.id) ?? []),
  );
}

/** Compact snapshot stored on assistant messages (ids/usage only — not full graph). */
export function toAgentContextMessageMetadata(
  context: Awaited<ReturnType<typeof buildAgentContext>>,
) {
  return {
    platform: context.platform,
    connectionId: context.connectionId,
    selectedConnectionId: context.selectedConnectionId,
    activeCommand: context.activeCommand?.command ?? null,
    referenceContentIds: context.referenceContent.map((item) => item.id),
    last30DaysContentIds: context.last30DaysContent.map((item) => item.id),
    recentCatalogIds: context.recentCatalog.map((item) => item.id),
  };
}

export async function buildAgentContext(
  platform: Platform = "instagram",
  connectionId?: string | null,
  agentType: AgentType = "content_assistant",
  options?: {
    latestUserMessage?: string | null;
  },
) {
  return withLangfuseSpan(
    {
      name: "agent.context.build",
      input: { platform, connectionId, agentType },
      metadata: { agentType, platform, connectionId: connectionId ?? "all" },
      output: (context) => ({
        referenceContent: context.referenceContent.length,
        recentCatalog: context.recentCatalog.length,
        activeCommand: context.activeCommand?.command ?? null,
      }),
    },
    async () => {
      const isContentAssistant = agentType === "content_assistant";
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

      // content_assistant: skip getDashboardOverview (heavy unused graph).
      // Load brief + catalog (30d) only; other agents keep the richer overview path.
      const [overview, catalog, dailyRows, audience, brief] = await Promise.all([
        isContentAssistant
          ? Promise.resolve(null)
          : getDashboardOverview("month", platform, connectionId ?? null, null),
        listContentCatalog({
          platform,
          connectionId: connectionId ?? null,
          limit: isContentAssistant ? 30 : 6,
          publishedAfter: isContentAssistant ? thirtyDaysAgo : undefined,
        }),
        isContentAssistant
          ? Promise.resolve([])
          : fetchPlatformDailyInsightRows({ platform, connectionId: connectionId ?? null }),
        platform === "instagram" && !isContentAssistant
          ? fetchInstagramAudienceOverview(connectionId ?? null)
          : Promise.resolve(null),
        isContentAssistant && connectionId
          ? getPlatformConnectionBrief(connectionId)
          : Promise.resolve(null),
      ]);

      const last30DaysContent = isContentAssistant
        ? catalog
            .slice()
            .sort((a, b) => {
              const left = metricValue(a.latestMetrics, "views", "viewCount", "reach") ?? 0;
              const right = metricValue(b.latestMetrics, "views", "viewCount", "reach") ?? 0;
              return right - left;
            })
            .slice(0, 20)
            .map((item) => ({
              id: item.id,
              title: item.title ?? (item.caption ? item.caption.slice(0, 80) : null) ?? item.externalId,
              publishedAt: item.publishedAt,
              platform: item.platform,
              views: metricValue(item.latestMetrics, "views", "viewCount", "reach") ?? null,
              likes: metricValue(item.latestMetrics, "likes") ?? null,
              comments: metricValue(item.latestMetrics, "comments") ?? null,
              shares: metricValue(item.latestMetrics, "shares") ?? null,
              saves: metricValue(item.latestMetrics, "saves") ?? null,
            }))
        : [];
      const activeCommand =
        isContentAssistant && options?.latestUserMessage
          ? detectContentAssistantCommand(options.latestUserMessage)
          : null;
      const referenceContent = isContentAssistant ? await buildReferenceContent(catalog) : [];

      return {
        platform,
        connectionId: connectionId ?? null,
        activeCommand: activeCommand
          ? {
              command: activeCommand.command,
              mode: activeCommand.mode,
              description: activeCommand.description,
              expectedInput: activeCommand.expectedInput,
              outputFormat: activeCommand.outputFormat,
            }
          : null,
        selectedConnectionId: isContentAssistant
          ? connectionId ?? null
          : overview!.selectedConnectionId,
        availableConnections: isContentAssistant
          ? []
          : overview!.availableConnections.map((connection) => ({
              id: connection.id,
              platform: connection.platform,
              displayName: connection.displayName,
              username: connection.accountUsername,
              externalId: connection.accountExternalId,
            })),
        brief: brief
          ? {
              offer: brief.offer,
              idealCustomerProfile: brief.idealCustomerProfile,
              corePain: brief.corePain,
              desiredOutcome: brief.desiredOutcome,
              differentiator: brief.differentiator,
              toneGuidelines: brief.toneGuidelines,
              avoidGuidelines: brief.avoidGuidelines,
              primaryCta: brief.primaryCta,
              notes: brief.notes,
            }
          : null,
        last30DaysContent,
        referenceContent,
        performanceTotals: isContentAssistant ? null : overview!.performanceTotals,
        performanceAvailability: isContentAssistant
          ? null
          : overview!.performanceAvailability,
        dailyMetrics: isContentAssistant ? [] : toDailyMetricsSummary(dailyRows),
        audienceSummary: toAudienceSummary(audience),
        topContent: isContentAssistant
          ? []
          : overview!.topContent.slice(0, 5).map((item) => ({
              id: item.id,
              title: item.title ?? item.caption ?? item.externalId,
              publishedAt: item.publishedAt,
              views: item.latestMetrics.views ?? item.latestMetrics.viewCount ?? null,
              comments: item.latestMetrics.comments ?? null,
            })),
        recentComments: isContentAssistant
          ? []
          : overview!.recentComments.slice(0, 8).map((comment) => ({
              author: comment.authorDisplayName ?? comment.authorUsername ?? "Usuario",
              text: comment.text,
              commentedAt: comment.commentedAt,
              contentItemId: comment.contentItemId,
            })),
        recentCatalog: catalog.slice(0, 8).map((item) => ({
          id: item.id,
          title: item.title ?? item.caption ?? item.externalId,
          publishedAt: item.publishedAt,
          platform: item.platform,
        })),
      };
    },
  );
}

export function buildAgentConversationTranscript(messages: AgentMessage[]) {
  return messages
    .map((message) => message.role.toUpperCase() + ": " + message.content)
    .join("\n\n");
}

export function buildAgentPromptParts(
  thread: AgentThread,
  messages: AgentMessage[],
  context: Awaited<ReturnType<typeof buildAgentContext>>,
) {
  const system = getAgentSystemPrompt(thread.agentType);
  const contextBlock = [
    "Thread actual: " + thread.title,
    "Plataforma foco: " + thread.platform,
    "Connection actual: " + (thread.connectionId ?? "sin filtro de cuenta"),
    "Contexto de negocio:",
    // Compact JSON (no pretty-print) to reduce prompt tokens.
    JSON.stringify(context),
  ].join("\n\n");
  const history = buildAgentConversationTranscript(messages) || "Sin historial previo.";
  const instruction = "Responde al ultimo mensaje del usuario usando primero los datos del contexto.";
  const user = [
    contextBlock,
    "Historial del chat:",
    history,
    instruction,
  ].join("\n\n");

  return {
    system,
    context: contextBlock,
    history,
    instruction,
    user,
    combined: [system, user].join("\n\n"),
  };
}

function readUsageNumber(rawUsage: unknown, keys: string[]) {
  if (!rawUsage || typeof rawUsage !== "object") {
    return null;
  }

  for (const key of keys) {
    const value = (rawUsage as Record<string, unknown>)[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
  }

  return null;
}

export function normalizeAgentUsage(
  provider: AgentProvider,
  model: string,
  durationMs: number,
  rawUsage: unknown,
): AgentUsageMetadata {
  const inputTokens = readUsageNumber(rawUsage, [
    "inputTokens",
    "input_tokens",
    "prompt_tokens",
    "promptTokenCount",
  ]);
  const outputTokens = readUsageNumber(rawUsage, [
    "outputTokens",
    "output_tokens",
    "completion_tokens",
    "candidatesTokenCount",
  ]);
  const explicitTotal = readUsageNumber(rawUsage, [
    "totalTokens",
    "total_tokens",
    "totalTokenCount",
  ]);
  const totalTokens =
    explicitTotal ??
    (inputTokens !== null || outputTokens !== null
      ? (inputTokens ?? 0) + (outputTokens ?? 0)
      : null);

  const costDetails = estimateLangfuseCostDetails(
    { inputTokens, outputTokens, totalTokens },
    model,
  );

  return {
    provider,
    model,
    durationMs,
    inputTokens,
    outputTokens,
    totalTokens,
    inputCostUsd: costDetails?.input ?? null,
    outputCostUsd: costDetails?.output ?? null,
    totalCostUsd: costDetails?.total ?? null,
  };
}

export async function generateAgentReply(thread: AgentThread, messages: AgentMessage[]) {
  if (!hasGeminiConfig()) {
    throw new Error("Gemini no esta configurado.");
  }

  const context = await buildAgentContext(thread.platform, thread.connectionId, thread.agentType);
  const promptParts = buildAgentPromptParts(thread, messages, context);
  const startedAt = Date.now();
  const response = await withLangfuseGeneration(
    {
      name: "agent.chat.gemini",
      model: env.GEMINI_TEXT_MODEL,
      modelParameters: { temperature: 0.35 },
      input: { system: promptParts.system, user: promptParts.user },
      metadata: { provider: "gemini", agentType: thread.agentType, platform: thread.platform },
      output: (result) => result.text?.trim() ?? "",
      usage: (result) =>
        normalizeAgentUsage(
          "gemini",
          env.GEMINI_TEXT_MODEL,
          0,
          (result as { usageMetadata?: unknown }).usageMetadata,
        ),
    },
    () => generateGeminiContent({
      model: env.GEMINI_TEXT_MODEL,
      userText: promptParts.user,
      systemInstruction: promptParts.system,
      temperature: 0.35,
    }),
  );
  const durationMs = Date.now() - startedAt;

  return {
    content: response.text?.trim() || "No pude generar una respuesta util.",
    model: env.GEMINI_TEXT_MODEL,
    provider: "gemini" as const,
    context,
    usage: normalizeAgentUsage(
      "gemini",
      env.GEMINI_TEXT_MODEL,
      durationMs,
      (response as { usageMetadata?: unknown }).usageMetadata,
    ),
  };
}

function fallbackAgentThreadTitle(input: string) {
  const compact = input.replace(/\s+/g, " ").trim();
  if (!compact) return "Nuevo chat";

  const candidate = compact
    .replace(/^\/+/, "")
    .replace(/[\"'`]/g, "")
    .replace(/[.!?]+$/g, "")
    .trim()
    .split(" ")
    .slice(0, 6)
    .join(" ");

  return candidate.slice(0, 56).trim() || "Nuevo chat";
}

export async function generateAgentThreadTitle(firstMessage: string) {
  const fallback = fallbackAgentThreadTitle(firstMessage);

  if (!hasGeminiConfig()) {
    return fallback;
  }

  try {
    const prompt = [
      "Genera un titulo corto para un chat.",
      "Reglas: 3 a 6 palabras, util y descriptivo, sin comillas, sin punto final.",
      "Mensaje inicial del usuario:",
      firstMessage,
    ].join("\n");
    const response = await withLangfuseGeneration(
      {
        name: "agent.thread.title",
        model: env.GEMINI_TEXT_MODEL,
        modelParameters: { temperature: 0.2 },
        input: prompt,
        metadata: { provider: "gemini" },
        output: (result) => result.text?.trim() ?? "",
        usage: (result) =>
          normalizeAgentUsage(
            "gemini",
            env.GEMINI_TEXT_MODEL,
            0,
            (result as { usageMetadata?: unknown }).usageMetadata,
          ),
      },
      () => generateGeminiContent({
        model: env.GEMINI_TEXT_MODEL,
        userText: prompt,
        temperature: 0.2,
      }),
    );

    return fallbackAgentThreadTitle(response.text?.trim() || fallback);
  } catch {
    return fallback;
  }
}
