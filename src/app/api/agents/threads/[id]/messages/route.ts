import { GoogleGenAI } from "@google/genai";
import {
  AGENT_PROMPT_HISTORY_LIMIT,
  buildAgentContext,
  buildAgentPromptParts,
  generateAgentThreadTitle,
  normalizeAgentUsage,
  type AgentProvider,
  type AgentUsageMetadata,
} from "@/lib/agents/chat";
import {
  env,
  getContentAssistantAnthropicApiKey,
  getContentAssistantOpenAIApiKey,
  getContentAssistantXaiApiKey,
  hasGeminiConfig,
  hasOpenAIConfig,
} from "@/lib/env";
import {
  getContentAssistantModelOption,
  isContentAssistantModelKey,
  type ContentAssistantModelKey,
} from "@/lib/agents/model-options";
import { flushLangfuse, withLangfuseGeneration, withLangfuseTrace } from "@/lib/observability/langfuse";
import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import {
  createAgentMessage,
  listAgentMessages,
  listAgentMessagesForPrompt,
  renameAgentThread,
} from "@/lib/supabase/repository";
import { fetchAgentThreadRow } from "@/lib/supabase/queries";
import { toAgentThread } from "@/lib/supabase/mappers";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let geminiClient: GoogleGenAI | null = null;

type ResolvedAgentModel = {
  provider: AgentProvider;
  model: string;
  modelCompany: string;
  modelKey: ContentAssistantModelKey | "gemini";
  reasoningEnabled?: boolean;
};

function getGeminiClient() {
  if (!hasGeminiConfig()) {
    throw new Error("Gemini no esta configurado.");
  }

  if (!geminiClient) {
    geminiClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }

  return geminiClient;
}

function isAgentProvider(value: unknown): value is AgentProvider {
  return value === "gemini" || value === "openai" || value === "xai" || value === "anthropic";
}

function resolveAgentModel(
  agentType: string,
  provider: AgentProvider,
  modelKey: unknown,
  requestedModel: string | null,
): ResolvedAgentModel | null {
  if (agentType === "content_assistant") {
    const selectedModelKey = isContentAssistantModelKey(modelKey) ? modelKey : "openai";
    const option = getContentAssistantModelOption(selectedModelKey);

    if (provider !== option.provider) {
      return null;
    }

    if (selectedModelKey === "xai") {
      return {
        provider: "xai",
        model: env.CONTENT_ASSISTANT_GROK_MODEL,
        modelCompany: option.company,
        modelKey: selectedModelKey,
        reasoningEnabled: true,
      };
    }

    if (selectedModelKey === "anthropic") {
      return {
        provider: "anthropic",
        model: env.CONTENT_ASSISTANT_CLAUDE_MODEL,
        modelCompany: option.company,
        modelKey: selectedModelKey,
      };
    }

    return {
      provider: "openai",
      model: env.CONTENT_ASSISTANT_OPENAI_MODEL || env.OPENAI_TEXT_MODEL,
      modelCompany: option.company,
      modelKey: selectedModelKey,
    };
  }

  return {
    provider,
    model: requestedModel || (provider === "gemini" ? env.GEMINI_TEXT_MODEL : provider === "xai" ? env.CONTENT_ASSISTANT_GROK_MODEL : provider === "anthropic" ? env.CONTENT_ASSISTANT_CLAUDE_MODEL : env.OPENAI_TEXT_MODEL),
    modelCompany: provider === "gemini" ? "Google" : provider === "xai" ? "xAI" : provider === "anthropic" ? "Anthropic" : "OpenAI",
    modelKey: provider === "gemini" ? "gemini" : provider === "xai" ? "xai" : provider === "anthropic" ? "anthropic" : "openai",
  };
}

function normalizeChatCompletionContent(content: unknown) {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && "text" in part) {
        const text = (part as { text?: unknown }).text;
        return typeof text === "string" ? text : "";
      }
      return "";
    })
    .join("\n")
    .trim();
}

function looksLikeApiKey(value: string) {
  return /^(sk-|sk-ant-|sk-or-|xai-|AIza)/i.test(value.trim());
}

function getModelConfigError(selectedModel: ResolvedAgentModel) {
  if (!looksLikeApiKey(selectedModel.model)) {
    return null;
  }

  const modelEnvKey =
    selectedModel.modelKey === "xai"
      ? "CONTENT_ASSISTANT_GROK_MODEL"
      : selectedModel.modelKey === "anthropic"
        ? "CONTENT_ASSISTANT_CLAUDE_MODEL"
        : selectedModel.modelKey === "openai"
          ? "CONTENT_ASSISTANT_OPENAI_MODEL"
          : "GEMINI_TEXT_MODEL";
  const apiKeyEnvKey =
    selectedModel.modelKey === "xai"
      ? "CONTENT_ASSISTANT_XAI_API_KEY"
      : selectedModel.modelKey === "anthropic"
        ? "CONTENT_ASSISTANT_ANTHROPIC_API_KEY"
        : selectedModel.modelKey === "openai"
          ? "CONTENT_ASSISTANT_OPENAI_API_KEY"
          : "GEMINI_API_KEY";

  return `${modelEnvKey} parece contener una API key. Esa variable debe contener el nombre del modelo; la key va en ${apiKeyEnvKey}.`;
}

function getContentAssistantOpenRouterApiKey(selectedModel: ResolvedAgentModel) {
  if (selectedModel.modelKey === "xai") {
    return getContentAssistantXaiApiKey();
  }

  if (selectedModel.modelKey === "anthropic") {
    return getContentAssistantAnthropicApiKey();
  }

  if (selectedModel.modelKey === "openai") {
    return getContentAssistantOpenAIApiKey();
  }

  return null;
}

function getContentAssistantOpenRouterApiKeyEnvName(selectedModel: ResolvedAgentModel) {
  if (selectedModel.modelKey === "xai") return "CONTENT_ASSISTANT_XAI_API_KEY";
  if (selectedModel.modelKey === "anthropic") return "CONTENT_ASSISTANT_ANTHROPIC_API_KEY";
  return "CONTENT_ASSISTANT_OPENAI_API_KEY";
}

function usesContentAssistantOpenRouterGateway(agentType: string, provider: AgentProvider) {
  return agentType === "content_assistant" && (provider === "openai" || provider === "xai" || provider === "anthropic");
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "agent-messages-list",
      rateLimit: { limit: 120, windowSeconds: 60 },
      requireOrigin: false,
    });

    const { id } = await context.params;
    const messages = await listAgentMessages(id);
    return NextResponse.json({ messages });
  } catch (error) {
    await flushLangfuse();
    logRouteError("api-agent-messages-list", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudieron listar los mensajes.") },
      { status: getErrorStatus(error) },
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "agent-message-send",
      rateLimit: { limit: 25, windowSeconds: 60 },
    });

    const { id } = await context.params;
    const payload = (await request.json()) as {
      content?: string;
      provider?: AgentProvider;
      model?: string | null;
      modelKey?: ContentAssistantModelKey | string | null;
    };
    const content = payload.content?.trim();
    const provider = payload.provider;
    const requestedModel = payload.model?.trim() || null;

    if (!isAgentProvider(provider)) {
      return NextResponse.json({ error: "Provider de agente no soportado." }, { status: 400 });
    }

    if (!content) {
      return NextResponse.json({ error: "El mensaje no puede estar vacio." }, { status: 400 });
    }

    const threadRow = await fetchAgentThreadRow(id);
    if (!threadRow) {
      return NextResponse.json({ error: "Chat no encontrado." }, { status: 404 });
    }

    const initialThread = toAgentThread(threadRow);
    const selectedModel = resolveAgentModel(initialThread.agentType, provider, payload.modelKey, requestedModel);

    if (!selectedModel) {
      return NextResponse.json({ error: "Modelo de agente no soportado." }, { status: 400 });
    }

    const modelConfigError = getModelConfigError(selectedModel);
    if (modelConfigError) {
      return NextResponse.json({ error: modelConfigError }, { status: 400 });
    }

    const response = await withLangfuseTrace(
      {
        name: "agent.chat",
        sessionId: id,
        input: { content, provider: selectedModel.provider, modelKey: selectedModel.modelKey },
        metadata: {
          agentType: initialThread.agentType,
          threadId: id,
          platform: initialThread.platform,
          connectionId: initialThread.connectionId ?? "all",
          provider: selectedModel.provider,
          modelCompany: selectedModel.modelCompany,
          modelKey: selectedModel.modelKey,
        },
        tags: ["agent-chat", `agent:${initialThread.agentType}`, `provider:${selectedModel.provider}`, `model:${selectedModel.modelCompany}`],
        output: (result) => ({
          assistantMessageId: result.reply.id,
          model: result.reply.model,
          messageCount: result.messages.length,
        }),
      },
      async () => {
        let thread = initialThread;
        const [history, promptHistory] = await Promise.all([
          listAgentMessages(id),
          listAgentMessagesForPrompt(id, AGENT_PROMPT_HISTORY_LIMIT - 1),
        ]);
        const userMessage = await createAgentMessage({
          threadId: id,
          role: "user",
          content,
          metadata: {
            provider: selectedModel.provider,
            modelCompany: selectedModel.modelCompany,
            modelKey: selectedModel.modelKey,
          },
        });

        if (history.length === 0 && thread.title.trim().toLowerCase() === "nuevo chat") {
          thread = await renameAgentThread(id, await generateAgentThreadTitle(content));
        }

        let assistantDraft: {
          content: string;
          model: string;
          provider: AgentProvider;
          context: Awaited<ReturnType<typeof buildAgentContext>>;
          usage: AgentUsageMetadata;
        };
        const promptMessages = [...promptHistory, userMessage].slice(-AGENT_PROMPT_HISTORY_LIMIT);
        const contextData = await buildAgentContext(thread.platform, thread.connectionId, thread.agentType, {
          latestUserMessage: content,
        });
        const promptParts = buildAgentPromptParts(thread, promptMessages, contextData);

        if (usesContentAssistantOpenRouterGateway(thread.agentType, selectedModel.provider)) {
          const apiKey = getContentAssistantOpenRouterApiKey(selectedModel);
          if (!apiKey) {
            throw new Error(
              `${selectedModel.modelCompany} no esta configurado para Content Assistant. Configura ${getContentAssistantOpenRouterApiKeyEnvName(selectedModel)} con una API key de OpenRouter en Sass/.env.local.`,
            );
          }
          const startedAt = Date.now();
          const payloadJson = await withLangfuseGeneration(
            {
              name: `agent.chat.openrouter.${selectedModel.provider}`,
              model: selectedModel.model,
              modelParameters: selectedModel.reasoningEnabled
                ? { temperature: 0.35, reasoning: "enabled" }
                : { temperature: 0.35 },
              input: { system: promptParts.system, user: promptParts.user },
              metadata: {
                provider: selectedModel.provider,
                gateway: "openrouter",
                agentType: thread.agentType,
                platform: thread.platform,
                modelCompany: selectedModel.modelCompany,
                modelKey: selectedModel.modelKey,
              },
              output: (result) => result.outputText,
              usage: (result) => normalizeAgentUsage(selectedModel.provider, selectedModel.model, 0, result.rawUsage),
            },
            async () => {
              const requestBody: Record<string, unknown> = {
                model: selectedModel.model,
                temperature: 0.35,
                usage: { include: true },
                messages: [
                  { role: "system", content: promptParts.system },
                  { role: "user", content: promptParts.user },
                ],
              };

              if (selectedModel.reasoningEnabled) {
                requestBody.reasoning = { enabled: true };
              }

              const providerResponse = await fetch(`${env.OPENROUTER_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${apiKey}`,
                  "HTTP-Referer": env.APP_URL ?? "http://localhost:3000",
                  "X-OpenRouter-Title": "ContentOS",
                },
                body: JSON.stringify(requestBody),
              });
              if (!providerResponse.ok) {
                const errorText = await providerResponse.text();
                throw new Error(
                  `OpenRouter ${selectedModel.modelCompany} error: ` +
                    providerResponse.status +
                    " " +
                    providerResponse.statusText +
                    (errorText ? " - " + errorText : ""),
                );
              }
              const providerPayload = (await providerResponse.json()) as {
                choices?: Array<{ message?: { content?: unknown } }>;
                usage?: unknown;
              };
              return {
                outputText: normalizeChatCompletionContent(providerPayload.choices?.[0]?.message?.content),
                rawUsage: providerPayload.usage,
              };
            },
          );
          const durationMs = Date.now() - startedAt;
          if (!payloadJson.outputText) {
            throw new Error(`OpenRouter ${selectedModel.modelCompany} no devolvio texto util.`);
          }
          assistantDraft = {
            content: payloadJson.outputText,
            model: selectedModel.model,
            provider: selectedModel.provider,
            context: contextData,
            usage: normalizeAgentUsage(selectedModel.provider, selectedModel.model, durationMs, payloadJson.rawUsage),
          };
        } else if (selectedModel.provider === "openai") {
          const apiKey =
            thread.agentType === "content_assistant"
              ? getContentAssistantOpenAIApiKey()
              : env.OPENAI_API_KEY;
          if (!apiKey || (thread.agentType !== "content_assistant" && !hasOpenAIConfig())) {
            throw new Error("OpenAI no esta configurado. Configura CONTENT_ASSISTANT_OPENAI_API_KEY o OPENAI_API_KEY en Sass/.env.local.");
          }
          const startedAt = Date.now();
          const payloadJson = await withLangfuseGeneration(
            {
              name: "agent.chat.openai",
              model: selectedModel.model,
              input: { system: promptParts.system, user: promptParts.user },
              metadata: {
                provider: "openai",
                agentType: thread.agentType,
                platform: thread.platform,
                modelCompany: selectedModel.modelCompany,
                modelKey: selectedModel.modelKey,
              },
              output: (result) => result.outputText,
              usage: (result) => normalizeAgentUsage("openai", selectedModel.model, 0, result.rawUsage),
            },
            async () => {
              const providerResponse = await fetch(`${env.OPENAI_BASE_URL.replace(/\/$/, "")}/responses`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
                body: JSON.stringify({
                  model: selectedModel.model,
                  instructions: promptParts.system,
                  input: promptParts.user,
                }),
              });
              if (!providerResponse.ok) {
                const errorText = await providerResponse.text();
                throw new Error("OpenAI error: " + providerResponse.status + " " + providerResponse.statusText + (errorText ? " - " + errorText : ""));
              }
              const providerPayload = (await providerResponse.json()) as {
                output_text?: string;
                output?: Array<{ content?: Array<{ text?: string; refusal?: string }> }>;
                usage?: unknown;
              };
              const outputText =
                providerPayload.output_text?.trim() ||
                providerPayload.output
                  ?.flatMap((item) => (Array.isArray(item.content) ? item.content : []))
                  .map((part) => (typeof part?.text === "string" ? part.text : typeof part?.refusal === "string" ? part.refusal : ""))
                  .filter(Boolean)
                  .join("\n\n")
                  .trim() ||
                "";
              return { outputText, rawUsage: providerPayload.usage };
            },
          );
          const durationMs = Date.now() - startedAt;
          if (!payloadJson.outputText) {
            throw new Error("OpenAI no devolvio texto util.");
          }
          assistantDraft = {
            content: payloadJson.outputText,
            model: selectedModel.model,
            provider: "openai",
            context: contextData,
            usage: normalizeAgentUsage("openai", selectedModel.model, durationMs, payloadJson.rawUsage),
          };
        } else if (selectedModel.provider === "xai" || selectedModel.provider === "anthropic") {
          throw new Error("xAI y Anthropic solo estan habilitados en Content Assistant mediante OpenRouter.");
        } else if (selectedModel.provider === "gemini") {
          if (!hasGeminiConfig()) {
            throw new Error("Gemini no esta configurado.");
          }
          const client = getGeminiClient();
          const startedAt = Date.now();
          const modelResponse = await withLangfuseGeneration(
            {
              name: "agent.chat.gemini",
              model: selectedModel.model,
              modelParameters: { temperature: 0.35 },
              input: { system: promptParts.system, user: promptParts.user },
              metadata: { provider: "gemini", agentType: thread.agentType, platform: thread.platform },
              output: (result) => result.text?.trim() ?? "",
              usage: (result) => normalizeAgentUsage("gemini", selectedModel.model, 0, (result as { usageMetadata?: unknown }).usageMetadata),
            },
            () => client.models.generateContent({
              model: selectedModel.model,
              contents: [{ text: promptParts.user }],
              config: { systemInstruction: promptParts.system, temperature: 0.35 },
            }),
          );
          const durationMs = Date.now() - startedAt;
          assistantDraft = {
            content: (() => { const value = modelResponse.text?.trim() ?? ""; if (!value) throw new Error("Gemini no devolvio texto util."); return value; })(),
            model: selectedModel.model,
            provider: "gemini",
            context: contextData,
            usage: normalizeAgentUsage(
              "gemini",
              selectedModel.model,
              durationMs,
              (modelResponse as { usageMetadata?: unknown }).usageMetadata,
            ),
          };
        } else {
          throw new Error("Provider de agente no soportado.");
        }

        const assistantMessage = await createAgentMessage({
          threadId: id,
          role: "assistant",
          content: assistantDraft.content,
          model: assistantDraft.model,
          metadata: {
            context: assistantDraft.context,
            provider: assistantDraft.provider,
            modelCompany: selectedModel.modelCompany,
            modelKey: selectedModel.modelKey,
            usage: assistantDraft.usage,
          },
        });

        return {
          messages: [...history, userMessage, assistantMessage],
          thread,
          reply: assistantMessage,
        };
      },
    );

    await flushLangfuse();

    return NextResponse.json(response);
  } catch (error) {
    await flushLangfuse();
    logRouteError("api-agent-message-send", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo responder en el agente.") },
      { status: getErrorStatus(error) },
    );
  }
}
