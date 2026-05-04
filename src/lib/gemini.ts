import { env, hasGeminiConfig } from "@/lib/env";

type GeminiUsageMetadata = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
};

type GeminiGenerateOptions = {
  model: string;
  userText: string;
  systemInstruction?: string;
  temperature?: number;
};

type GeminiGenerateResult = {
  text?: string;
  usageMetadata?: GeminiUsageMetadata;
};

function getGeminiApiKey() {
  if (!hasGeminiConfig() || !env.GEMINI_API_KEY) {
    throw new Error("Gemini no esta configurado.");
  }

  return env.GEMINI_API_KEY;
}

function extractGeminiText(payload: Record<string, unknown>) {
  const candidates = payload.candidates;

  if (!Array.isArray(candidates)) {
    return "";
  }

  return candidates
    .flatMap((candidate) => {
      if (!candidate || typeof candidate !== "object") {
        return [];
      }

      const content = (candidate as { content?: unknown }).content;
      if (!content || typeof content !== "object") {
        return [];
      }

      const parts = (content as { parts?: unknown }).parts;
      if (!Array.isArray(parts)) {
        return [];
      }

      return parts.map((part) => {
        if (!part || typeof part !== "object") {
          return "";
        }

        const text = (part as { text?: unknown }).text;
        return typeof text === "string" ? text : "";
      });
    })
    .filter(Boolean)
    .join("\n\n")
    .trim();
}

export async function generateGeminiContent({
  model,
  userText,
  systemInstruction,
  temperature = 0.35,
}: GeminiGenerateOptions): Promise<GeminiGenerateResult> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(getGeminiApiKey())}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: userText }],
          },
        ],
        generationConfig: {
          temperature,
        },
        ...(systemInstruction
          ? {
              systemInstruction: {
                parts: [{ text: systemInstruction }],
              },
            }
          : {}),
      }),
      cache: "no-store",
    },
  );

  const payload = (await response.json()) as Record<string, unknown>;

  if (!response.ok) {
    const errorMessage =
      typeof payload.error === "object" &&
      payload.error !== null &&
      typeof (payload.error as { message?: unknown }).message === "string"
        ? ((payload.error as { message?: string }).message ?? "")
        : "";

    throw new Error(
      `Gemini error: ${response.status} ${response.statusText}${errorMessage ? ` - ${errorMessage}` : ""}`,
    );
  }

  return {
    text: extractGeminiText(payload),
    usageMetadata:
      payload.usageMetadata && typeof payload.usageMetadata === "object"
        ? (payload.usageMetadata as GeminiUsageMetadata)
        : undefined,
  };
}
