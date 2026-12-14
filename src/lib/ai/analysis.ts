import { MAX_TRANSCRIPTION_MEDIA_BYTES, PlatformMediaUnavailable } from "../platform-transcript-source";
import { isWhisperModel } from "./openrouter-catalog";
import { extractSpeechAudio, transcribeWhisper, transcriptionFailure } from "./whisper";
import OpenAI from "openai";
import { extname } from "node:path";
import {
  buildAnalysisPlan,
  buildMetadataFallbackText,
  chooseAnalysisInput,
  getInsightPromptProfile,
  type InsightPromptProfile,
} from "@/lib/ai/analysis-strategy";
import { parseVideoPotentialEstimate } from "@/lib/ai/video-potential";
import { env } from "@/lib/env";
import type { OpenRouterAgentConfig } from "@/lib/ai/legacy-openrouter-config";
import { withLangfuseGeneration, withLangfuseSpan } from "@/lib/observability/langfuse";
import type {
  AnalysisInput,
  ContentItem,
  InsightDraft,
  PlatformConnectionBriefFields,
} from "@/lib/types";

export {
  buildAnalysisPlan,
  buildMetadataFallbackText,
  chooseAnalysisInput,
  getInsightPromptProfile,
};
export type { InsightPromptProfile };

type OpenRouterContentPart = Record<string, unknown>;

type EncodedOpenRouterAsset = {
  label: string;
  mimeType: string;
  contentType: string;
  part: OpenRouterContentPart;
};

let openRouterAnalysisClient: OpenAI | null = null;
let openRouterTranscriptionClient: OpenAI | null = null;

function createOpenRouterClient(apiKey: string, official = false) {
  return new OpenAI({
    apiKey,
    baseURL: official ? "https://openrouter.ai/api/v1" : env.OPENROUTER_BASE_URL,
    maxRetries: 0,
    timeout: 4 * 60 * 1000,
    defaultHeaders: {
      "HTTP-Referer": env.APP_URL ?? "http://localhost:3000",
      "X-OpenRouter-Title": "ContentOS",
    },
  });
}

function getOpenRouterClient(agent: "analysis" | "transcription", config?: OpenRouterAgentConfig) {
  if (config?.apiKey) return createOpenRouterClient(config.apiKey, true);
  const apiKey =
    agent === "analysis"
      ? env.OPENROUTER_API_KEY_ANALYSIS ?? env.OPENROUTER_API_KEY
      : env.OPENROUTER_API_KEY_TRANSCRIPTION ?? env.OPENROUTER_API_KEY;

  if (!apiKey) {
    throw new Error(
      agent === "analysis"
        ? "OpenRouter no esta configurado para analisis."
        : "OpenRouter no esta configurado para transcripcion.",
    );
  }

  // Explicit catalog IDs describe the official OpenRouter API, not an arbitrary proxy.
  if (config?.explicitModel) return createOpenRouterClient(apiKey, true);

  if (agent === "analysis") {
    openRouterAnalysisClient ??= createOpenRouterClient(apiKey);
    return openRouterAnalysisClient;
  }

  openRouterTranscriptionClient ??= createOpenRouterClient(apiKey);
  return openRouterTranscriptionClient;
}

function normalizeModelJson(raw: string | undefined) {
  const value = raw?.trim() ?? "{}";

  if (!value.startsWith("```")) {
    return value;
  }

  return value.replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "").trim();
}

function normalizeConfidence(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.min(1, value));
  }

  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    const numeric = Number(normalized.replace(",", "."));

    if (Number.isFinite(numeric)) {
      return Math.max(0, Math.min(1, numeric));
    }

    if (["alta", "high", "muy alta"].includes(normalized)) {
      return 0.85;
    }

    if (["media", "medium", "moderada"].includes(normalized)) {
      return 0.6;
    }

    if (["baja", "low", "muy baja"].includes(normalized)) {
      return 0.35;
    }
  }

  return 0.5;
}

function parseStringArray(value: unknown) {
  return Array.isArray(value)
    ? value.filter(
        (entry): entry is string => typeof entry === "string" && entry.trim().length > 0,
      )
    : [];
}

function getCompletionText(content: unknown) {
  if (typeof content === "string") {
    return content.trim();
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          const text = (part as { text?: unknown }).text;
          return typeof text === "string" ? text : "";
        }
        return "";
      })
      .join("")
      .trim();
  }

  return "";
}

function inferMimeType(mediaUrl: string, contentType: string | null) {
  if (contentType) {
    return contentType.split(";")[0]?.trim() || "application/octet-stream";
  }

  const extension = extname(new URL(mediaUrl).pathname).toLowerCase();

  switch (extension) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".mp3":
      return "audio/mpeg";
    case ".wav":
      return "audio/wav";
    case ".m4a":
      return "audio/mp4";
    case ".aac":
      return "audio/aac";
    case ".ogg":
      return "audio/ogg";
    case ".webm":
      return "video/webm";
    case ".mov":
      return "video/mov";
    default:
      return "video/mp4";
  }
}

function isImageMime(mimeType: string) {
  return mimeType.startsWith("image/");
}

function isAudioMime(mimeType: string) {
  return mimeType.startsWith("audio/");
}

function isVideoMime(mimeType: string) {
  return mimeType.startsWith("video/");
}

function getAudioFormat(mimeType: string) {
  switch (mimeType) {
    case "audio/mpeg":
      return "mp3";
    case "audio/mp4":
      return "m4a";
    case "audio/x-m4a":
      return "m4a";
    case "audio/aac":
      return "aac";
    case "audio/ogg":
      return "ogg";
    case "audio/flac":
      return "flac";
    case "audio/aiff":
      return "aiff";
    default:
      return "wav";
  }
}

async function inferRemoteAssetMimeType(mediaUrl: string) {
  try {
    const response = await fetch(mediaUrl, {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });

    if (response.ok) {
      return inferMimeType(mediaUrl, response.headers.get("content-type"));
    }
  } catch {
    // Some media CDNs reject HEAD. Fall back to the URL extension.
  }

  return inferMimeType(mediaUrl, null);
}

async function downloadRemoteAsset(mediaUrl: string) {
  const response = await fetch(mediaUrl, {
    cache: "no-store",
    signal: AbortSignal.timeout(60_000),
  });

  if (!response.ok) {
    throw new Error("No se pudo descargar media para OpenRouter: " + String(response.status));
  }

  return {
    mimeType: inferMimeType(mediaUrl, response.headers.get("content-type")),
    buffer: Buffer.from(await response.arrayBuffer()),
  };
}

const MAX_EXPLICIT_VIDEO_BYTES = MAX_TRANSCRIPTION_MEDIA_BYTES;
const SUPPORTED_VIDEO_MIME = new Set(["video/mp4", "video/mpeg", "video/mov", "video/webm"]);

function remainingTime(deadline: number, maximum: number) {
  const remaining = deadline - Date.now();
  if (remaining < 1000) throw new Error("Se agotó el tiempo disponible para transcribir.");
  return Math.min(remaining, maximum);
}

async function downloadBoundedMedia(mediaUrl: string, allowAudio = false, deadline = Infinity, noRedirect = false) {
  const response = await fetch(mediaUrl, { cache: "no-store", redirect: noRedirect ? "error" : "follow", signal: AbortSignal.timeout(remainingTime(deadline, 60_000)) })
    .catch(() => {
      if (noRedirect) throw new PlatformMediaUnavailable();
      throw new Error("No se pudo descargar el video para transcribir.");
    });
  if (noRedirect && !response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new PlatformMediaUnavailable();
  }
  if (!response.ok) throw new Error(`No se pudo descargar el video (HTTP ${response.status}).`);
  const mimeType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (noRedirect && !isAudioMime(mimeType) && !isVideoMime(mimeType)) throw new PlatformMediaUnavailable();
  if (!SUPPORTED_VIDEO_MIME.has(mimeType) && !(allowAudio &&
      (isAudioMime(mimeType) || mimeType === "video/quicktime" || mimeType === "application/octet-stream"))) {
    throw new Error("Formato de video no soportado.");
  }
  const length = response.headers.get("content-length");
  if (length && /^\d+$/.test(length) && Number(length) > MAX_EXPLICIT_VIDEO_BYTES) {
    throw new Error("El video supera el limite de 20 MiB.");
  }
  if (!response.body) throw new Error("No se pudo descargar el video.");
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read().catch(() => {
        throw new Error("Se interrumpió la descarga del video.");
      });
      if (done) break;
      total += value.byteLength;
      if (total > MAX_EXPLICIT_VIDEO_BYTES) {
        void reader.cancel().catch(() => {});
        throw new Error("El video supera el limite de 20 MiB.");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  if (!total) throw new Error("El archivo está vacío.");
  return { mimeType, bytes: Buffer.concat(chunks, total) };
}

async function downloadExplicitVideo(mediaUrl: string, deadline = Infinity) {
  const { mimeType, bytes } = await downloadBoundedMedia(mediaUrl, false, deadline);
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
}

async function buildOpenRouterMediaPart(
  mediaUrl: string,
  label: string,
  explicitModel = false,
): Promise<EncodedOpenRouterAsset> {
  const remoteMimeType = await inferRemoteAssetMimeType(mediaUrl);

  if (isVideoMime(remoteMimeType)) {
    if (explicitModel) {
      const url = await downloadExplicitVideo(mediaUrl);
      return { label, mimeType: remoteMimeType, contentType: "video_url",
        part: { type: "video_url", video_url: { url } } };
    }
    return {
      label,
      mimeType: remoteMimeType,
      contentType: "video_url",
      part: {
        type: "video_url",
        videoUrl: { url: mediaUrl },
        video_url: { url: mediaUrl },
      },
    };
  }

  const { buffer, mimeType } = await downloadRemoteAsset(mediaUrl);
  const base64 = buffer.toString("base64");

  if (isImageMime(mimeType)) {
    const url = `data:${mimeType};base64,${base64}`;
    return {
      label,
      mimeType,
      contentType: "image_url",
      part: {
        type: "image_url",
        imageUrl: { url },
        image_url: { url },
      },
    };
  }

  if (isAudioMime(mimeType)) {
    const inputAudio = {
      data: base64,
      format: getAudioFormat(mimeType),
    };
    return {
      label,
      mimeType,
      contentType: "input_audio",
      part: {
        type: "input_audio",
        inputAudio,
        input_audio: inputAudio,
      },
    };
  }

  throw new Error(`Tipo de media no soportado para OpenRouter: ${mimeType}`);
}

// Only retry a rejected download. Once bytes reach a provider we must never replay it.
// Some TikTok CDNs label the same MP3 as video/mp4. ID3 alone is not
// enough: verify a Layer III frame after the synchsafe ID3v2 tag length.
function isTaggedMp3(bytes: Buffer) {
  if (bytes.length < 14 || bytes.toString("ascii", 0, 3) !== "ID3") return false;
  let offset = 0;
  for (const byte of bytes.subarray(6, 10)) {
    if (byte > 127) return false;
    offset = offset * 128 + byte;
  }
  offset += 10;
  return offset + 4 <= bytes.length && bytes[offset] === 0xff &&
    (bytes[offset + 1] & 0xe6) === 0xe2 && (bytes[offset + 1] & 0x18) !== 0x08 &&
    (bytes[offset + 2] & 0xf0) !== 0xf0 && (bytes[offset + 2] & 0x0c) !== 0x0c;
}

async function downloadPlatformMedia(mediaUrl: string, deadline: number, alternatives: string[]) {
  for (const url of [mediaUrl, ...alternatives.slice(0, 2)]) {
    try {
      const media = await downloadBoundedMedia(url, true, deadline, true);
      if (media.mimeType === "video/mp4" && isTaggedMp3(media.bytes)) {
        return { bytes: media.bytes, mimeType: "audio/mpeg" };
      }
      return media;
    } catch (error) {
      if (!(error instanceof PlatformMediaUnavailable)) throw error;
    }
  }
  throw new PlatformMediaUnavailable();
}

async function inlinePlatformMedia(mediaUrl: string, deadline: number, alternatives: string[]): Promise<EncodedOpenRouterAsset> {
  const { bytes, mimeType } = await downloadPlatformMedia(mediaUrl, deadline, alternatives);
  const data = bytes.toString("base64");
  const label = "Media principal";
  if (isAudioMime(mimeType)) {
    const format = mimeType === "audio/webm" ? "webm" : getAudioFormat(mimeType);
    return { label, mimeType, contentType: "input_audio", part: { type: "input_audio", input_audio: { data, format } } };
  }
  if (!isVideoMime(mimeType)) throw new Error("La plataforma no entregó un video compatible.");
  return { label, mimeType, contentType: "video_url",
    part: { type: "video_url", video_url: { url: `data:${mimeType};base64,${data}` } } };
}

export async function transcribeRemoteMedia(mediaUrl: string, config?: OpenRouterAgentConfig, platformSource = false, alternatives: string[] = []) {
  // Share the budget between attempts, leaving time for auth, persistence and response.
  // Platform lookups (OAuth, captions and player) may already have consumed part of the route budget.
  const deadline = Date.now() + (platformSource ? 215_000 : 260_000);
  const model = config?.model ?? env.OPENROUTER_TRANSCRIPTION_MODEL;
  if (isWhisperModel(model)) {
    const key = config?.apiKey || env.OPENROUTER_API_KEY_TRANSCRIPTION || env.OPENROUTER_API_KEY;
    if (!key) throw new Error("OpenRouter no esta configurado para transcripcion.");
    const { bytes, mimeType } = platformSource
      ? await downloadPlatformMedia(mediaUrl, deadline, alternatives)
      : await downloadBoundedMedia(mediaUrl, true, deadline);
    const audio = await extractSpeechAudio(bytes, mimeType);
    return transcribeWhisper({ ...config, model }, key, audio, remainingTime(deadline, 240_000));
  }
  const client = getOpenRouterClient("transcription", config);
  const media = await withLangfuseSpan(
    {
      name: "content.transcription.prepare_media",
      input: platformSource ? { source: "platform" } : { mediaUrl },
      metadata: { provider: "openrouter" },
      output: (asset) => ({ mimeType: asset.mimeType, contentType: asset.contentType }),
    },
    () => platformSource ? inlinePlatformMedia(mediaUrl, deadline, alternatives) : buildOpenRouterMediaPart(mediaUrl, "Media principal", config?.explicitModel),
  );
  const instruction = "Transcribi este audio o video en su idioma original. Devolve solo el texto plano, sin resumen ni comentarios.";
  const response = await withLangfuseGeneration(
    {
      name: "content.transcription.openrouter",
      model,
      modelParameters: { temperature: 0.1 },
      input: {
        instruction,
        media: { label: media.label, mimeType: media.mimeType, contentType: media.contentType },
      },
      metadata: { provider: "openrouter", agentType: "content_transcription" },
      output: (result) => getCompletionText(result.choices[0]?.message.content),
      usage: (result) => ({
        inputTokens: result.usage?.prompt_tokens ?? null,
        outputTokens: result.usage?.completion_tokens ?? null,
        totalTokens: result.usage?.total_tokens ?? null,
      }),
    },
    async () => {
      const send = (part: OpenRouterContentPart) => client.chat.completions.create({
        model, temperature: 0.1,
        messages: [{ role: "user", content: [{ type: "text", text: instruction }, part] as never }],
      }, { timeout: remainingTime(deadline, 240_000) });
      try {
        return await send(media.part);
      } catch (error) {
        const failure = error as { status?: number; message?: string; code?: string };
        // Only retry explicit input rejections. A network timeout could be a billable completion.
        const rejectedUrl = [400, 415, 422].includes(failure?.status ?? 0)
          && /video_url|invalid_url|\burl\b|download|fetch|base64|remote media/i.test(
            String(failure?.code ?? "") + " " + String(failure?.message ?? ""),
          );
        if (platformSource || !rejectedUrl || media.contentType !== "video_url" || config?.explicitModel) {
          throw transcriptionFailure(failure?.status);
        }
        const url = await downloadExplicitVideo(mediaUrl, deadline);
        try {
          return await send({ type: "video_url", video_url: { url } });
        } catch (retryError) {
          throw transcriptionFailure((retryError as { status?: number })?.status);
        }
      }
    },
  );

  return getCompletionText(response.choices[0]?.message.content);
}

export async function generateInsight(
  item: ContentItem,
  analysisInput: AnalysisInput,
  brief: PlatformConnectionBriefFields,
  config?: OpenRouterAgentConfig,
): Promise<InsightDraft> {
  const client = getOpenRouterClient("analysis", config);
  const model = config?.model ?? env.OPENROUTER_ANALYSIS_MODEL;
  const plan = buildAnalysisPlan(item, analysisInput, brief);
  const encodedAssets: EncodedOpenRouterAsset[] = [];

  for (const remoteAsset of plan.remoteAssets) {
    encodedAssets.push(await withLangfuseSpan(
      {
        name: "content.analysis.prepare_media",
        input: { label: remoteAsset.label, url: remoteAsset.url },
        metadata: {
          provider: "openrouter",
          contentItemId: item.id,
          externalId: item.externalId,
        },
        output: (asset) => ({ label: asset.label, mimeType: asset.mimeType, contentType: asset.contentType }),
      },
      () => buildOpenRouterMediaPart(remoteAsset.url, remoteAsset.label, config?.explicitModel),
    ));
  }

  const content: OpenRouterContentPart[] = [{ type: "text", text: plan.prompt }];

  for (const asset of encodedAssets) {
    content.push({ type: "text", text: "Evidencia visual: " + asset.label });
    content.push(asset.part);
  }

  const response = await withLangfuseGeneration(
    {
      name: "content.analysis.openrouter",
      model,
      modelParameters: { temperature: 0.2 },
      input: {
        contentItemId: item.id,
        externalId: item.externalId,
        platform: item.platform,
        evidenceMode: plan.evidenceMode,
        promptProfile: plan.promptProfile,
        prompt: plan.prompt,
        remoteAssets: encodedAssets.map((asset) => ({
          label: asset.label,
          mimeType: asset.mimeType,
          contentType: asset.contentType,
        })),
      },
      metadata: {
        provider: "openrouter",
        agentType: "content_analysis",
        contentItemId: item.id,
        externalId: item.externalId,
        evidenceMode: plan.evidenceMode,
      },
      output: (result) => getCompletionText(result.choices[0]?.message.content),
      usage: (result) => ({
        inputTokens: result.usage?.prompt_tokens ?? null,
        outputTokens: result.usage?.completion_tokens ?? null,
        totalTokens: result.usage?.total_tokens ?? null,
      }),
    },
    async () => {
      try {
        return await client.chat.completions.create({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      ...(config?.explicitModel ? { provider: { require_parameters: true } } : {}),
      messages: [
        {
          role: "user",
          content: content as never,
        },
      ],
        } as never);
      } catch {
        throw new Error("La solicitud de analisis a OpenRouter fallo.");
      }
    },
  );

  const raw = normalizeModelJson(getCompletionText(response.choices[0]?.message.content));
  const parsed = JSON.parse(raw) as Partial<InsightDraft> & {
    hookType?: unknown;
    hookAssessment?: unknown;
    videoPotential?: unknown;
  };

  const hookType =
    typeof parsed.hookType === "string" && parsed.hookType.trim()
      ? parsed.hookType.trim()
      : "otro";
  const hookAssessment =
    typeof parsed.hookAssessment === "string" && parsed.hookAssessment.trim()
      ? parsed.hookAssessment.trim()
      : null;
  const videoPotential = parseVideoPotentialEstimate(parsed.videoPotential);

  return {
    summary: parsed.summary ?? "No se pudo generar un resumen.",
    strengths: parseStringArray(parsed.strengths),
    weaknesses: parseStringArray(parsed.weaknesses),
    improvements: parseStringArray(parsed.improvements),
    topics: parseStringArray(parsed.topics),
    hooks: parseStringArray(parsed.hooks),
    hookType,
    hookAssessment,
    evidenceMode: plan.evidenceMode,
    confidence: normalizeConfidence(parsed.confidence),
    videoPotential,
    rawPayload: {
      provider: "openrouter",
      analysisInput,
      evidenceMode: plan.evidenceMode,
      promptProfile: plan.promptProfile,
      remoteAssets: encodedAssets.map((asset) => ({
        label: asset.label,
        mimeType: asset.mimeType,
        contentType: asset.contentType,
      })),
      model,
      videoPotential,
      parsed,
    },
  };
}

export async function generateEmbedding(text: string) {
  void text;
  return [];
}
