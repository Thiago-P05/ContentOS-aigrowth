import {
  DEFAULT_GEMINI_EMBEDDING_MODEL,
  DEFAULT_GEMINI_TEXT_MODEL,
  DEFAULT_GEMINI_TRANSCRIPTION_MODEL,
} from "@/lib/constants";
import type { Platform } from "@/lib/types";
import { z } from "zod";

function normalizeEnvValue(value: string | undefined) {
  const normalized = value?.trim();
  return normalized ? normalized : undefined;
}

const envSchema = z.object({
  APP_URL: z.string().url().optional(),
  AUTH_USERNAME: z.string().min(1).optional(),
  AUTH_PASSWORD: z.string().min(1).optional(),
  AUTH_SECRET: z.string().min(1).optional(),
  CONNECTION_ENCRYPTION_SECRET: z.string().min(16).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_TEXT_MODEL: z.string().min(1).default(DEFAULT_GEMINI_TEXT_MODEL),
  GEMINI_EMBEDDING_MODEL: z
    .string()
    .min(1)
    .default(DEFAULT_GEMINI_EMBEDDING_MODEL),
  GEMINI_TRANSCRIPTION_MODEL: z
    .string()
    .min(1)
    .default(DEFAULT_GEMINI_TRANSCRIPTION_MODEL),
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  OPENAI_TEXT_MODEL: z.string().min(1).default("gpt-5-mini"),
  SPARK_PROVIDER: z.enum(["gemini", "openai", "lmstudio"]).default("gemini"),
  LMSTUDIO_MODEL: z.string().min(1).optional(),
  LMSTUDIO_BASE_URL: z.string().url().default("http://127.0.0.1:1234/v1"),
  INSTAGRAM_CLIENT_ID: z.string().min(1).optional(),
  INSTAGRAM_CLIENT_SECRET: z.string().min(1).optional(),
  INSTAGRAM_ACCESS_TOKEN: z.string().min(1).optional(),
  INSTAGRAM_USER_ID: z.string().min(1).optional(),
  INSTAGRAM_API_BASE_URL: z
    .string()
    .url()
    .default("https://graph.facebook.com"),
  INSTAGRAM_GRAPH_API_VERSION: z.string().min(1).default("v25.0"),
  TIKTOK_CLIENT_KEY: z.string().min(1).optional(),
  TIKTOK_CLIENT_SECRET: z.string().min(1).optional(),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  // IDs de conexión separados por coma que NO deben generar análisis de IA
  // Útil para evitar doble análisis cuando el mismo contenido se publica en múltiples plataformas
  SKIP_AI_ANALYSIS_CONNECTIONS: z.string().optional(),
});

export function getEnv() {
  return envSchema.parse({
    APP_URL: normalizeEnvValue(process.env.APP_URL),
    AUTH_USERNAME: normalizeEnvValue(process.env.AUTH_USERNAME),
    AUTH_PASSWORD: normalizeEnvValue(process.env.AUTH_PASSWORD),
    AUTH_SECRET: normalizeEnvValue(process.env.AUTH_SECRET),
    CONNECTION_ENCRYPTION_SECRET: normalizeEnvValue(process.env.CONNECTION_ENCRYPTION_SECRET),
    GEMINI_API_KEY: normalizeEnvValue(process.env.GEMINI_API_KEY),
    GEMINI_TEXT_MODEL: normalizeEnvValue(process.env.GEMINI_TEXT_MODEL),
    GEMINI_EMBEDDING_MODEL: normalizeEnvValue(process.env.GEMINI_EMBEDDING_MODEL),
    GEMINI_TRANSCRIPTION_MODEL: normalizeEnvValue(process.env.GEMINI_TRANSCRIPTION_MODEL),
    OPENAI_API_KEY: normalizeEnvValue(process.env.OPENAI_API_KEY),
    OPENAI_BASE_URL: normalizeEnvValue(process.env.OPENAI_BASE_URL),
    OPENAI_TEXT_MODEL: normalizeEnvValue(process.env.OPENAI_TEXT_MODEL),
    SPARK_PROVIDER: normalizeEnvValue(process.env.SPARK_PROVIDER),
    LMSTUDIO_BASE_URL: normalizeEnvValue(process.env.LMSTUDIO_BASE_URL),
    LMSTUDIO_MODEL: normalizeEnvValue(process.env.LMSTUDIO_MODEL),
    INSTAGRAM_CLIENT_ID: normalizeEnvValue(process.env.INSTAGRAM_CLIENT_ID),
    INSTAGRAM_CLIENT_SECRET: normalizeEnvValue(process.env.INSTAGRAM_CLIENT_SECRET),
    INSTAGRAM_ACCESS_TOKEN: normalizeEnvValue(process.env.INSTAGRAM_ACCESS_TOKEN),
    INSTAGRAM_USER_ID: normalizeEnvValue(process.env.INSTAGRAM_USER_ID),
    INSTAGRAM_API_BASE_URL: normalizeEnvValue(process.env.INSTAGRAM_API_BASE_URL),
    INSTAGRAM_GRAPH_API_VERSION: normalizeEnvValue(process.env.INSTAGRAM_GRAPH_API_VERSION),
    TIKTOK_CLIENT_KEY: normalizeEnvValue(process.env.TIKTOK_CLIENT_KEY),
    TIKTOK_CLIENT_SECRET: normalizeEnvValue(process.env.TIKTOK_CLIENT_SECRET),
    SUPABASE_URL: normalizeEnvValue(process.env.SUPABASE_URL),
    SUPABASE_SERVICE_ROLE_KEY: normalizeEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY),
    SKIP_AI_ANALYSIS_CONNECTIONS: normalizeEnvValue(process.env.SKIP_AI_ANALYSIS_CONNECTIONS),
  });
}

export const env = new Proxy({} as ReturnType<typeof getEnv>, {
  get(_target, property) {
    const current = getEnv();
    return current[property as keyof typeof current];
  },
});

export function getMissingEnvKeys() {
  const current = getEnv();
  const hasLegacyInstagram = Boolean(current.INSTAGRAM_ACCESS_TOKEN && current.INSTAGRAM_USER_ID);

  return [
    !current.SUPABASE_URL && "SUPABASE_URL",
    !current.SUPABASE_SERVICE_ROLE_KEY && "SUPABASE_SERVICE_ROLE_KEY",
    !(current.CONNECTION_ENCRYPTION_SECRET || current.AUTH_SECRET || hasLegacyInstagram) &&
      "CONNECTION_ENCRYPTION_SECRET",
    !current.GEMINI_API_KEY && "GEMINI_API_KEY",
  ].filter(Boolean) as string[];
}

export function hasSupabaseConfig() {
  const current = getEnv();
  return Boolean(current.SUPABASE_URL && current.SUPABASE_SERVICE_ROLE_KEY);
}

export function hasAuthConfig() {
  const current = getEnv();
  return Boolean(current.AUTH_USERNAME && current.AUTH_PASSWORD && current.AUTH_SECRET);
}

export function hasInstagramOAuthConfig() {
  const current = getEnv();
  return Boolean(current.INSTAGRAM_CLIENT_ID && current.INSTAGRAM_CLIENT_SECRET);
}

export function hasInstagramLegacyConfig() {
  const current = getEnv();
  return Boolean(current.INSTAGRAM_ACCESS_TOKEN && current.INSTAGRAM_USER_ID);
}

export function hasTikTokOAuthConfig() {
  const current = getEnv();
  return Boolean(current.TIKTOK_CLIENT_KEY && current.TIKTOK_CLIENT_SECRET);
}

export function hasGeminiConfig() {
  return Boolean(getEnv().GEMINI_API_KEY);
}

export function isAIAnalysisSkippedForConnection(connectionId: string) {
  const raw = getEnv().SKIP_AI_ANALYSIS_CONNECTIONS;
  if (!raw) return false;
  return raw.split(",").map((id) => id.trim()).includes(connectionId);
}

export function hasOpenAIConfig() {
  return Boolean(getEnv().OPENAI_API_KEY);
}

export function hasLmStudioConfig() {
  return Boolean(getEnv().LMSTUDIO_BASE_URL);
}

export function hasConnectionCryptoConfig() {
  const current = getEnv();
  return Boolean(current.CONNECTION_ENCRYPTION_SECRET || current.AUTH_SECRET);
}

export function getPlatformOAuthMissingKeys(platform: Platform) {
  const current = getEnv();

  switch (platform) {
    case "instagram":
      return [
        !current.INSTAGRAM_CLIENT_ID && "INSTAGRAM_CLIENT_ID",
        !current.INSTAGRAM_CLIENT_SECRET && "INSTAGRAM_CLIENT_SECRET",
        !(current.CONNECTION_ENCRYPTION_SECRET || current.AUTH_SECRET) &&
          "CONNECTION_ENCRYPTION_SECRET",
      ].filter(Boolean) as string[];
    case "tiktok":
      return [
        !current.TIKTOK_CLIENT_KEY && "TIKTOK_CLIENT_KEY",
        !current.TIKTOK_CLIENT_SECRET && "TIKTOK_CLIENT_SECRET",
        !(current.CONNECTION_ENCRYPTION_SECRET || current.AUTH_SECRET) &&
          "CONNECTION_ENCRYPTION_SECRET",
      ].filter(Boolean) as string[];
    default:
      return [];
  }
}

export function requireEnvValue<Key extends keyof typeof env>(key: Key) {
  const current = getEnv();
  const value = current[key];

  if (!value) {
    throw new Error(`Missing environment variable: ${key}`);
  }

  return value;
}
