import { GoogleGenAI } from "@google/genai";
import { env, hasGeminiConfig } from "@/lib/env";
import { fetchInstagramAudienceOverview } from "@/lib/instagram-live";
import { fetchPlatformDailyInsightRows } from "@/lib/supabase/queries";
import { getDashboardOverview, listContentCatalog } from "@/lib/supabase/repository";
import { getAgentDefinition } from "@/lib/ai/agents";
import type { AudienceOverview, Platform, SparkMessage, SparkThread, AgentType } from "@/lib/types";

export type SparkProvider = "gemini" | "openai" | "lmstudio";


let sparkClient: GoogleGenAI | null = null;

function getSparkClient() {
  if (!hasGeminiConfig()) {
    throw new Error("Gemini no esta configurado.");
  }

  if (!sparkClient) {
    sparkClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }

  return sparkClient;
}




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

export function getSparkSystemPrompt(agentType: AgentType = "brainstormer") {
  const agent = getAgentDefinition(agentType);
  return [
    agent.simpleSystemPrompt,
    "Usa primero el contexto real de la base antes de decir que no sabes.",
    "Si preguntan por rendimiento diario, revisa dailyMetrics.",
    "No inventes metricas ni cites datos que no esten en el contexto.",
    "Si falta contexto, decilo y propone el siguiente paso util.",
  ].join("\n");
}

export async function buildSparkContext(
  platform: Platform = "instagram",
  connectionId?: string | null,
  agentType?: AgentType
) {
  const isCreative = agentType === "copywriting" || agentType === "brainstormer";

  const [overview, catalog, dailyRows, audience] = await Promise.all([
    getDashboardOverview("month", platform, connectionId ?? null, null),
    listContentCatalog({
      platform,
      connectionId: connectionId ?? null,
      limit: isCreative ? 2 : 6,
    }),
    isCreative ? Promise.resolve([]) : fetchPlatformDailyInsightRows({
      platform,
      connectionId: connectionId ?? null,
    }),
    (platform === "instagram" && !isCreative)
      ? fetchInstagramAudienceOverview(connectionId ?? null)
      : Promise.resolve(null),
  ]);

  return {
    platform,
    connectionId: connectionId ?? null,
    selectedConnectionId: overview.selectedConnectionId,
    availableConnections: overview.availableConnections.map((connection) => ({
      id: connection.id,
      platform: connection.platform,
      displayName: connection.displayName,
      username: connection.accountUsername,
      externalId: connection.accountExternalId,
    })),
    performanceTotals: isCreative ? null : overview.performanceTotals,
    performanceAvailability: overview.performanceAvailability,
    dailyMetrics: isCreative ? [] : toDailyMetricsSummary(dailyRows),
    audienceSummary: toAudienceSummary(audience),
    topContent: isCreative ? [] : overview.topContent.slice(0, 5).map((item) => ({
      id: item.id,
      title: item.title ?? item.caption ?? item.externalId,
      publishedAt: item.publishedAt,
      views: item.latestMetrics.views ?? item.latestMetrics.viewCount ?? null,
      comments: item.latestMetrics.comments ?? null,
    })),
    recentComments: isCreative ? [] : overview.recentComments.slice(0, 8).map((comment) => ({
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
}

function buildConversationPrompt(
  thread: SparkThread,
  messages: SparkMessage[],
  context: Awaited<ReturnType<typeof buildSparkContext>>,
) {
  const transcript = messages
    .map((message) => message.role.toUpperCase() + ": " + message.content)
    .join("\n\n");

  return [
    getSparkSystemPrompt(thread.agentType),
    "Thread actual: " + thread.title,
    "Plataforma foco: " + thread.platform,
    "Connection actual: " + (thread.connectionId ?? "sin filtro de cuenta"),
    "Contexto de negocio:",
    JSON.stringify(context, null, 2),
    "Historial del chat:",
    transcript,
    "Responde al ultimo mensaje del usuario usando primero los datos del contexto.",
  ].join("\n\n");
}

export async function generateSparkReply(thread: SparkThread, messages: SparkMessage[]) {
  const client = getSparkClient();
  const context = await buildSparkContext(thread.platform, thread.connectionId, thread.agentType);
  const response = await client.models.generateContent({
    model: env.GEMINI_TEXT_MODEL,
    contents: [{ text: buildConversationPrompt(thread, messages, context) }],
    config: {
      temperature: 0.35,
    },
  });

  return {
    content: response.text?.trim() || "No pude generar una respuesta util.",
    model: env.GEMINI_TEXT_MODEL,
    provider: "gemini" as const,
    context,
  };
}
function fallbackSparkThreadTitle(input: string) {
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

export async function generateSparkThreadTitle(firstMessage: string) {
  const fallback = fallbackSparkThreadTitle(firstMessage);

  if (!hasGeminiConfig()) {
    return fallback;
  }

  try {
    const client = getSparkClient();
    const response = await client.models.generateContent({
      model: env.GEMINI_TEXT_MODEL,
      contents: [
        {
          text: [
            "Genera un titulo corto para un chat.",
            "Reglas: 3 a 6 palabras, util y descriptivo, sin comillas, sin punto final.",
            "Mensaje inicial del usuario:",
            firstMessage,
          ].join("\n"),
        },
      ],
      config: { temperature: 0.2 },
    });

    return fallbackSparkThreadTitle(response.text?.trim() || fallback);
  } catch {
    return fallback;
  }
}

