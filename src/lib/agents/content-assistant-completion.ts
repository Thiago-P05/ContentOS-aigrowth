import {
  getContentAssistantModelOption,
  isContentAssistantModelKey,
  type ContentAssistantModelKey,
} from "@/lib/agents/model-options";
import { normalizeAgentUsage, type AgentProvider, type AgentUsageMetadata } from "@/lib/agents/chat";
import {
  env,
  getContentAssistantAnthropicApiKey,
  getContentAssistantOpenAIApiKey,
  getContentAssistantXaiApiKey,
} from "@/lib/env";
import { withLangfuseGeneration } from "@/lib/observability/langfuse";

export type ResolvedContentAssistantModel = {
  provider: Exclude<AgentProvider, "gemini">;
  model: string;
  modelCompany: string;
  modelKey: ContentAssistantModelKey;
  reasoningEnabled?: boolean;
};

export type ContentAssistantCompletionResult = {
  content: string;
  provider: Exclude<AgentProvider, "gemini">;
  model: string;
  modelCompany: string;
  modelKey: ContentAssistantModelKey;
  usage: AgentUsageMetadata;
};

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

export function resolveContentAssistantModel(
  modelKey: unknown,
): ResolvedContentAssistantModel | null {
  const selectedModelKey = isContentAssistantModelKey(modelKey) ? modelKey : "openai";
  const option = getContentAssistantModelOption(selectedModelKey);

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

export function getContentAssistantModelConfigError(selectedModel: ResolvedContentAssistantModel) {
  if (!looksLikeApiKey(selectedModel.model)) {
    return null;
  }

  const modelEnvKey =
    selectedModel.modelKey === "xai"
      ? "CONTENT_ASSISTANT_GROK_MODEL"
      : selectedModel.modelKey === "anthropic"
        ? "CONTENT_ASSISTANT_CLAUDE_MODEL"
        : "CONTENT_ASSISTANT_OPENAI_MODEL";
  const apiKeyEnvKey =
    selectedModel.modelKey === "xai"
      ? "CONTENT_ASSISTANT_XAI_API_KEY"
      : selectedModel.modelKey === "anthropic"
        ? "CONTENT_ASSISTANT_ANTHROPIC_API_KEY"
        : "CONTENT_ASSISTANT_OPENAI_API_KEY";

  return `${modelEnvKey} parece contener una API key. Esa variable debe contener el nombre del modelo; la key va en ${apiKeyEnvKey}.`;
}

export function getContentAssistantOpenRouterApiKey(selectedModel: ResolvedContentAssistantModel) {
  if (selectedModel.modelKey === "xai") {
    return getContentAssistantXaiApiKey();
  }

  if (selectedModel.modelKey === "anthropic") {
    return getContentAssistantAnthropicApiKey();
  }

  return getContentAssistantOpenAIApiKey();
}

export function getContentAssistantOpenRouterApiKeyEnvName(
  selectedModel: ResolvedContentAssistantModel,
) {
  if (selectedModel.modelKey === "xai") return "CONTENT_ASSISTANT_XAI_API_KEY";
  if (selectedModel.modelKey === "anthropic") return "CONTENT_ASSISTANT_ANTHROPIC_API_KEY";
  return "CONTENT_ASSISTANT_OPENAI_API_KEY";
}

export async function generateContentAssistantCompletion(input: {
  modelKey: ContentAssistantModelKey;
  system: string;
  user: string;
  traceName: string;
  metadata?: Record<string, unknown>;
  temperature?: number;
  responseFormat?: "json_object";
}): Promise<ContentAssistantCompletionResult> {
  const selectedModel = resolveContentAssistantModel(input.modelKey);

  if (!selectedModel) {
    throw new Error("Modelo de Content Assistant no soportado.");
  }

  const modelConfigError = getContentAssistantModelConfigError(selectedModel);
  if (modelConfigError) {
    throw new Error(modelConfigError);
  }

  const apiKey = getContentAssistantOpenRouterApiKey(selectedModel);
  if (!apiKey) {
    throw new Error(
      `${selectedModel.modelCompany} no esta configurado para Content Assistant. Configura ${getContentAssistantOpenRouterApiKeyEnvName(selectedModel)} o OPENROUTER_API_KEY en Sass/.env.local.`,
    );
  }

  const startedAt = Date.now();
  const payloadJson = await withLangfuseGeneration(
    {
      name: input.traceName,
      model: selectedModel.model,
      modelParameters: selectedModel.reasoningEnabled
        ? { temperature: input.temperature ?? 0.35, reasoning: "enabled" }
        : { temperature: input.temperature ?? 0.35 },
      input: { system: input.system, user: input.user },
      metadata: {
        provider: selectedModel.provider,
        gateway: "openrouter",
        modelCompany: selectedModel.modelCompany,
        modelKey: selectedModel.modelKey,
        ...(input.metadata ?? {}),
      },
      output: (result) => result.outputText,
      usage: (result) =>
        normalizeAgentUsage(selectedModel.provider, selectedModel.model, 0, result.rawUsage),
    },
    async () => {
      const requestBody: Record<string, unknown> = {
        model: selectedModel.model,
        temperature: input.temperature ?? 0.35,
        usage: { include: true },
        messages: [
          { role: "system", content: input.system },
          { role: "user", content: input.user },
        ],
      };

      if (input.responseFormat) {
        requestBody.response_format = { type: input.responseFormat };
      }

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

  return {
    content: payloadJson.outputText,
    model: selectedModel.model,
    provider: selectedModel.provider,
    modelCompany: selectedModel.modelCompany,
    modelKey: selectedModel.modelKey,
    usage: normalizeAgentUsage(
      selectedModel.provider,
      selectedModel.model,
      durationMs,
      payloadJson.rawUsage,
    ),
  };
}
