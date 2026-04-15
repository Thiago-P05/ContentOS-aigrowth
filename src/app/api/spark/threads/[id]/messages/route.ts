import { GoogleGenAI } from "@google/genai";
import {
  buildSparkContext,
  generateSparkReply,
  generateSparkThreadTitle,
  getSparkSystemPrompt,
  type SparkProvider,
} from "@/lib/ai/spark";
import { env, hasGeminiConfig, hasLmStudioConfig, hasOpenAIConfig } from "@/lib/env";
import { createSparkMessage, listSparkMessages, renameSparkThread } from "@/lib/supabase/repository";
import { fetchSparkThreadRow } from "@/lib/supabase/queries";
import { toSparkThread } from "@/lib/supabase/mappers";
import type { SparkMessage } from "@/lib/types";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let geminiClient: GoogleGenAI | null = null;

function getGeminiClient() {
  if (!hasGeminiConfig()) {
    throw new Error("Gemini no esta configurado.");
  }

  if (!geminiClient) {
    geminiClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }

  return geminiClient;
}

function buildConversationTranscript(messages: SparkMessage[]) {
  return messages.map((message) => `${message.role.toUpperCase()}: ${message.content}`).join("\n\n");
}

function normalizeLmStudioContent(content: unknown) {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content.map((part) => (part && typeof part === "object" && "text" in part ? String((part as { text?: unknown }).text ?? "") : typeof part === "string" ? part : "")).join("\n").trim();
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const messages = await listSparkMessages(id);
    return NextResponse.json({ messages });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "No se pudieron listar los mensajes." },
      { status: 500 },
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const payload = (await request.json()) as { content?: string; provider?: SparkProvider; model?: string | null };
    const content = payload.content?.trim();
    const provider = payload.provider;
    const requestedModel = payload.model?.trim() || null;

    if (provider !== "gemini" && provider !== "openai" && provider !== "lmstudio") {
      return NextResponse.json({ error: "Provider de Spark no soportado." }, { status: 400 });
    }

    if (!content) {
      return NextResponse.json({ error: "El mensaje no puede estar vacio." }, { status: 400 });
    }

    const threadRow = await fetchSparkThreadRow(id);
    if (!threadRow) {
      return NextResponse.json({ error: "Chat no encontrado." }, { status: 404 });
    }

    let thread = toSparkThread(threadRow);
    const history = await listSparkMessages(id);
    const userMessage = await createSparkMessage({
      threadId: id,
      role: "user",
      content,
      metadata: { provider, requestedModel: payload.model ?? null },
    });

    if (history.length === 0 && thread.title.trim().toLowerCase() === "nuevo chat") {
      thread = await renameSparkThread(id, await generateSparkThreadTitle(content));
    }

    let assistantDraft: {
      content: string;
      model: string;
      provider: SparkProvider;
      context: Awaited<ReturnType<typeof buildSparkContext>>;
    };

    if (provider === "lmstudio") {
      if (!hasLmStudioConfig()) {
        throw new Error("LM Studio no esta configurado.");
      }
      const contextData = await buildSparkContext(thread.platform, thread.connectionId, thread.agentType);
      const selectedModel = requestedModel || env.LMSTUDIO_MODEL?.trim() || "local-model";
      const response = await fetch(`${env.LMSTUDIO_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: selectedModel,
          messages: [
            {
              role: "system",
              content: [
                getSparkSystemPrompt(thread.agentType),
                "Thread actual: " + thread.title,
                "Plataforma foco: " + thread.platform,
                "Connection actual: " + (thread.connectionId ?? "sin filtro de cuenta"),
                "Contexto de negocio:",
                JSON.stringify(contextData, null, 2),
              ].join("\n\n"),
            },
            ...([...history, userMessage].map((message) => {
              return { role: message.role === "assistant" ? "assistant" : "user", content: message.content };
            })), 

          ],
        }),
      });
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error("LM Studio error: " + response.status + " " + response.statusText + (errorText ? " - " + errorText : ""));
      }
      const payloadJson = (await response.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
      assistantDraft = {
        content: (() => { const value = normalizeLmStudioContent(payloadJson.choices?.[0]?.message?.content); if (!value) throw new Error("LM Studio no devolvio texto util."); return value; })(),
        model: selectedModel,
        provider: "lmstudio",
        context: contextData,
      };
    } else if (provider === "openai") {
      if (!hasOpenAIConfig()) { throw new Error("OpenAI no esta configurado."); }
      const contextData = await buildSparkContext(thread.platform, thread.connectionId, thread.agentType);
      const selectedModel = requestedModel || env.OPENAI_TEXT_MODEL;
      const response = await fetch(`${env.OPENAI_BASE_URL.replace(/\/$/, "")}/responses`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.OPENAI_API_KEY}` },
        body: JSON.stringify({
          model: selectedModel,
          input: [
            getSparkSystemPrompt(thread.agentType),
            "Thread actual: " + thread.title,
            "Plataforma foco: " + thread.platform,
            "Connection actual: " + (thread.connectionId ?? "sin filtro de cuenta"),
            "Contexto de negocio:",
            JSON.stringify(contextData, null, 2),
            "Historial del chat:",
            buildConversationTranscript([...history, userMessage]),
            "Responde al ultimo mensaje del usuario usando primero los datos del contexto.",
          ].join("\n\n"),
        }),
      });
      if (!response.ok) { const errorText = await response.text(); throw new Error("OpenAI error: " + response.status + " " + response.statusText + (errorText ? " - " + errorText : "")); }
            const payloadJson = (await response.json()) as {
        output_text?: string;
        output?: Array<{ content?: Array<{ text?: string; refusal?: string }> }>;
      };
      const openAIContent =
        payloadJson.output_text?.trim() ||
        payloadJson.output
          ?.flatMap((item) => (Array.isArray(item.content) ? item.content : []))
          .map((part) => (typeof part?.text === "string" ? part.text : typeof part?.refusal === "string" ? part.refusal : ""))
          .filter(Boolean)
          .join("\n\n")
          .trim() ||
        "";
      if (!openAIContent) {
        throw new Error("OpenAI no devolvio texto util.");
      }
      assistantDraft = {
        content: openAIContent,
        model: selectedModel,
        provider: "openai",
        context: contextData,
      };
    } else if (provider === "gemini") {
      if (!hasGeminiConfig()) {
        throw new Error("Gemini no esta configurado.");
      }
      const contextData = await buildSparkContext(thread.platform, thread.connectionId, thread.agentType);
      const client = getGeminiClient();
      const response = await client.models.generateContent({
        model: requestedModel ?? env.GEMINI_TEXT_MODEL,
        contents: [{ text: [
          getSparkSystemPrompt(thread.agentType),
          "Thread actual: " + thread.title,
          "Plataforma foco: " + thread.platform,
          "Connection actual: " + (thread.connectionId ?? "sin filtro de cuenta"),
          "Contexto de negocio:",
          JSON.stringify(contextData, null, 2),
          "Historial del chat:",
          buildConversationTranscript([...history, userMessage]),
          "Responde al ultimo mensaje del usuario usando primero los datos del contexto.",
        ].join("\n\n") }],
        config: { temperature: 0.35 },
      });
      assistantDraft = {
        content: (() => { const value = response.text?.trim() ?? ""; if (!value) throw new Error("Gemini no devolvio texto util."); return value; })(),
        model: requestedModel ?? env.GEMINI_TEXT_MODEL,
        provider: "gemini",
        context: contextData,
      };
    } else {
      assistantDraft = await generateSparkReply(thread, [...history, userMessage]);
    }

    const assistantMessage = await createSparkMessage({
      threadId: id,
      role: "assistant",
      content: assistantDraft.content,
      model: assistantDraft.model,
      metadata: { context: assistantDraft.context, provider: assistantDraft.provider },
    });

    return NextResponse.json({
      messages: [...history, userMessage, assistantMessage],
      thread,
      reply: assistantMessage,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "No se pudo responder en Spark." },
      { status: 500 },
    );
  }
}
