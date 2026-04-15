import { FileState, GoogleGenAI } from "@google/genai";
import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import {
  buildAnalysisPlan,
  buildMetadataFallbackText,
  chooseAnalysisInput,
  getInsightPromptProfile,
  type AnalysisRemoteAsset,
  type InsightPromptProfile,
} from "@/lib/ai/analysis-strategy";
import { env, hasGeminiConfig } from "@/lib/env";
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

let geminiClient: GoogleGenAI | null = null;

type UploadedGeminiAsset = {
  label: string;
  fileName: string;
  fileUri: string;
  mimeType: string;
  localFilePath: string;
};

function getGeminiClient() {
  if (!hasGeminiConfig()) {
    throw new Error("Gemini no esta configurado.");
  }

  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey: env.GEMINI_API_KEY,
    });
  }

  return geminiClient;
}
function normalizeModelJson(raw: string | undefined) {
  const value = raw?.trim() ?? "{}";

  if (!value.startsWith("```")) {
    return value;
  }

  const codeFence = String.fromCharCode(96).repeat(3);
  return value.replace(codeFence + "json", "").replace(codeFence, "").trim();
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
      return "video/quicktime";
    default:
      return "video/mp4";
  }
}

function inferExtension(mimeType: string) {
  switch (mimeType) {
    case "image/jpeg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/webp":
      return ".webp";
    case "image/gif":
      return ".gif";
    case "audio/mpeg":
      return ".mp3";
    case "audio/wav":
      return ".wav";
    case "audio/mp4":
      return ".m4a";
    case "audio/aac":
      return ".aac";
    case "audio/ogg":
      return ".ogg";
    case "video/webm":
      return ".webm";
    case "video/quicktime":
      return ".mov";
    default:
      return ".mp4";
  }
}

async function downloadRemoteAsset(mediaUrl: string) {
  const response = await fetch(mediaUrl, {
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error("No se pudo descargar media para Gemini: " + String(response.status));
  }

  const mimeType = inferMimeType(mediaUrl, response.headers.get("content-type"));
  const filePath = join(tmpdir(), `content-os-${randomUUID()}${inferExtension(mimeType)}`);

  await writeFile(filePath, Buffer.from(await response.arrayBuffer()));

  return {
    filePath,
    mimeType,
  };
}

async function waitForFileReady(
  client: GoogleGenAI,
  fileName: string,
  purpose: string,
) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const current = await client.files.get({
      name: fileName,
    });

    if (current.state === FileState.ACTIVE) {
      return current;
    }

    if (current.state === FileState.FAILED) {
      throw new Error("Gemini no pudo procesar el archivo subido para " + purpose + ".");
    }

    await new Promise((resolve) => {
      setTimeout(resolve, 1500);
    });
  }

  throw new Error("Gemini no activo el archivo a tiempo para " + purpose + ".");
}

export async function transcribeRemoteMedia(mediaUrl: string) {
  const client = getGeminiClient();
  const { filePath, mimeType } = await downloadRemoteAsset(mediaUrl);
  let uploadedName: string | null = null;

  try {
    const uploaded = await client.files.upload({
      file: filePath,
      config: {
        mimeType,
        displayName: "content-os-" + Date.now(),
      },
    });
    uploadedName = uploaded.name ?? null;

    if (!uploaded.name) {
      throw new Error("Gemini no devolvio un nombre de archivo para la transcripcion.");
    }

    const readyFile =
      uploaded.state === FileState.ACTIVE && uploaded.uri
        ? uploaded
        : await waitForFileReady(client, uploaded.name, "transcripcion");

    if (!readyFile.uri) {
      throw new Error("Gemini no devolvio una URI de archivo utilizable.");
    }

    const response = await client.models.generateContent({
      model: env.GEMINI_TRANSCRIPTION_MODEL,
      contents: [
        {
          text: "Transcribi este audio o video en su idioma original. Devolve solo el texto plano, sin resumen ni comentarios.",
        },
        {
          fileData: {
            fileUri: readyFile.uri,
            mimeType: readyFile.mimeType ?? mimeType,
          },
        },
      ] as never,
      config: {
        temperature: 0.1,
      },
    });

    return response.text?.trim() ?? "";
  } finally {
    if (uploadedName) {
      await client.files.delete({
        name: uploadedName,
      }).catch(() => undefined);
    }

    await rm(filePath, {
      force: true,
    });
  }
}

async function uploadRemoteAsset(
  client: GoogleGenAI,
  asset: AnalysisRemoteAsset,
): Promise<UploadedGeminiAsset> {
  const { filePath, mimeType } = await downloadRemoteAsset(asset.url);

  const uploaded = await client.files.upload({
    file: filePath,
    config: {
      mimeType,
      displayName: asset.label + "-" + Date.now(),
    },
  });

  if (!uploaded.name) {
    await rm(filePath, { force: true }).catch(() => undefined);
    throw new Error("Gemini no devolvio un nombre de archivo para la evidencia.");
  }

  const readyFile =
    uploaded.state === FileState.ACTIVE && uploaded.uri
      ? uploaded
      : await waitForFileReady(client, uploaded.name, asset.label);

  if (!readyFile.uri) {
    await client.files.delete({ name: uploaded.name }).catch(() => undefined);
    await rm(filePath, { force: true }).catch(() => undefined);
    throw new Error("Gemini no devolvio una URI de archivo utilizable para la evidencia.");
  }

  return {
    label: asset.label,
    fileName: uploaded.name,
    fileUri: readyFile.uri,
    mimeType: readyFile.mimeType ?? mimeType,
    localFilePath: filePath,
  };
}

async function cleanupUploadedAssets(
  client: GoogleGenAI,
  assets: UploadedGeminiAsset[],
) {
  await Promise.all(
    assets.map(async (asset) => {
      await client.files.delete({ name: asset.fileName }).catch(() => undefined);
      await rm(asset.localFilePath, { force: true }).catch(() => undefined);
    }),
  );
}

export async function generateInsight(
  item: ContentItem,
  analysisInput: AnalysisInput,
  brief: PlatformConnectionBriefFields,
): Promise<InsightDraft> {
  const client = getGeminiClient();
  const plan = buildAnalysisPlan(item, analysisInput, brief);
  const uploadedAssets: UploadedGeminiAsset[] = [];

  try {
    for (const remoteAsset of plan.remoteAssets) {
      uploadedAssets.push(await uploadRemoteAsset(client, remoteAsset));
    }

    const contents: Array<Record<string, unknown>> = [{ text: plan.prompt }];

    for (const asset of uploadedAssets) {
      contents.push({ text: "Evidencia visual: " + asset.label });
      contents.push({
        fileData: {
          fileUri: asset.fileUri,
          mimeType: asset.mimeType,
        },
      });
    }

    const response = await client.models.generateContent({
      model: env.GEMINI_TEXT_MODEL,
      contents: contents as never,
      config: {
        responseMimeType: "application/json",
        temperature: 0.2,
      },
    });

    const raw = normalizeModelJson(response.text);
    const parsed = JSON.parse(raw) as Partial<InsightDraft> & {
      hookType?: unknown;
      hookAssessment?: unknown;
    };

    const hookType =
      typeof parsed.hookType === "string" && parsed.hookType.trim()
        ? parsed.hookType.trim()
        : "otro";
    const hookAssessment =
      typeof parsed.hookAssessment === "string" && parsed.hookAssessment.trim()
        ? parsed.hookAssessment.trim()
        : null;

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
      rawPayload: {
        analysisInput,
        evidenceMode: plan.evidenceMode,
        promptProfile: plan.promptProfile,
        remoteAssets: uploadedAssets.map((asset) => ({
          label: asset.label,
          mimeType: asset.mimeType,
        })),
        model: env.GEMINI_TEXT_MODEL,
        parsed,
      },
    };
  } finally {
    await cleanupUploadedAssets(client, uploadedAssets);
  }
}

export async function generateEmbedding(text: string) {
  const client = getGeminiClient();
  const response = await client.models.embedContent({
    model: env.GEMINI_EMBEDDING_MODEL,
    contents: text.slice(0, 8000),
  });

  return response.embeddings?.[0]?.values ?? [];
}
