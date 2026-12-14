import "server-only";

import { getContentDetail, listContentCatalog } from "@/lib/supabase/repository";
import { listMcpConnections, toSafeContent } from "@/lib/mcp/content";
import { getContentKind, getContentPreviewImageUrls } from "@/lib/content-media";
import type { ContentDetail, ContentListItem, Platform } from "@/lib/types";

const MAX_RELATED_LIMIT = 20;
const MAX_COMPARISON_ITEMS = 6;
const CANDIDATE_SCAN_LIMIT = 50;
const PLATFORMS: Platform[] = ["instagram", "tiktok", "youtube"];

const COMPARED_VARIABLES = [
  {
    key: "publishedAt",
    label: "Fecha y hora",
    fields: ["publishedAt", "publishedDate", "publishedTimeUtc"],
  },
  {
    key: "durationSeconds",
    label: "Duracion",
    fields: ["durationSeconds"],
  },
  {
    key: "text",
    label: "Texto y titulo",
    fields: ["title", "caption"],
  },
  {
    key: "visual",
    label: "Evidencia visual",
    fields: ["hasThumbnail", "visualEvidence"],
  },
] as const;

const VISUAL_EVIDENCE = {
  thumbnailTool: "get_content_thumbnail",
  framesTool: "get_video_frames",
  transcriptTool: "get_content_transcript",
  howTo: "Llama la herramienta con { contentId } de cada pieza.",
  note: "Una miniatura no prueba igualdad de audio. Los fotogramas reales solo se devuelven si el archivo es accesible; si falta evidencia, no la inventes.",
} as const;

const INSTRUCTIONS = [
  "Compara las cuatro variables con los datos devueltos; no confirmes equivalencia solo por fecha ni duracion.",
  "Para la senal visual, llama get_content_thumbnail y get_video_frames con el contentId de cada pieza.",
  "Contrasta el audio con get_content_transcript cuando la transcripcion este disponible.",
  "Si falta una senal, dilo explicitamente y no inventes evidencia.",
].join(" ");

type ComparisonItem = {
  id: string;
  platform: Platform;
  title: string | null;
  caption: string | null;
  permalink: string | null;
  publishedAt: string;
  publishedDate: string | null;
  publishedTimeUtc: string | null;
  durationSeconds: number | null;
  hasThumbnail: boolean;
  status: string;
  analysisStatus: ContentListItem["analysisStatus"];
  transcriptionStatus: ContentListItem["transcriptionStatus"];
  hasAnalysis: boolean;
  metrics: ReturnType<typeof toSafeContent>["metrics"];
  visualEvidence: {
    thumbnailTool: typeof VISUAL_EVIDENCE.thumbnailTool;
    framesTool: typeof VISUAL_EVIDENCE.framesTool;
    contentId: string;
    thumbnailAvailable: boolean;
  };
};

function clampLimit(value: number, fallback: number) {
  const normalized = Number.isFinite(value) ? Math.trunc(value) : fallback;
  return Math.min(MAX_RELATED_LIMIT, Math.max(1, normalized));
}

function safePermalink(value: string | null | undefined) {
  if (!value) return null;

  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function publishedParts(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return { publishedDate: null, publishedTimeUtc: null };
  }

  const iso = date.toISOString();
  return {
    publishedDate: iso.slice(0, 10),
    publishedTimeUtc: iso.slice(11, 16),
  };
}

function hasThumbnail(item: ContentListItem) {
  if (item.thumbnailUrl) return true;

  try {
    return getContentPreviewImageUrls(item).length > 0;
  } catch {
    return false;
  }
}

function isVideoCandidate(item: ContentListItem) {
  if (item.platform === "youtube") return true;

  const kind = getContentKind(item.platform, item.rawPayload);

  if (kind === "Video" || kind === "Reel") return true;
  if (kind === "Carrusel" || kind === "Publicacion") return false;

  // Unknown classifications are still accepted when the platform reported a duration.
  return typeof item.durationSeconds === "number";
}

function toComparisonItem(item: ContentListItem): ComparisonItem {
  const safe = toSafeContent(item);
  const thumbnailAvailable = hasThumbnail(item);
  const parts = publishedParts(item.publishedAt);

  return {
    id: safe.id,
    platform: safe.platform,
    title: safe.title,
    caption: safe.caption,
    permalink: safePermalink(safe.permalink),
    publishedAt: item.publishedAt,
    publishedDate: parts.publishedDate,
    publishedTimeUtc: parts.publishedTimeUtc,
    durationSeconds: item.durationSeconds,
    hasThumbnail: thumbnailAvailable,
    status: item.status,
    analysisStatus: safe.analysisStatus,
    transcriptionStatus: safe.transcriptionStatus,
    hasAnalysis: Boolean(item.latestInsight),
    metrics: safe.metrics,
    visualEvidence: {
      thumbnailTool: VISUAL_EVIDENCE.thumbnailTool,
      framesTool: VISUAL_EVIDENCE.framesTool,
      contentId: item.id,
      thumbnailAvailable,
    },
  };
}

function toListItem(detail: ContentDetail): ContentListItem {
  return {
    ...detail.item,
    latestMetrics: detail.snapshots[0]?.metrics ?? {},
    latestInsight: detail.insight,
  };
}

async function activeConnectionIds() {
  const connections = await listMcpConnections();
  return new Set(connections.map((connection) => connection.id));
}

function assertActiveConnection(connectionId: string | null, active: Set<string>) {
  if (connectionId && !active.has(connectionId)) {
    throw new Error("La cuenta solicitada no existe o no esta activa.");
  }
}

function comparisonMetadata() {
  return {
    comparedVariables: COMPARED_VARIABLES.map((variable) => ({
      ...variable,
      fields: [...variable.fields],
    })),
    visualEvidence: VISUAL_EVIDENCE,
    instructions: INSTRUCTIONS,
  };
}

function comparisonEnvelope(items: ComparisonItem[]) {
  return {
    items,
    ...comparisonMetadata(),
  };
}

export async function findRelatedContent(input: { contentId: string; limit: number }) {
  const detail = await getContentDetail(input.contentId);

  if (!detail) {
    throw new Error("No se encontro el contenido solicitado.");
  }

  const limit = clampLimit(input.limit, 8);
  const active = await activeConnectionIds();
  assertActiveConnection(detail.item.connectionId, active);

  const anchor = toListItem(detail);
  const catalogByPlatform = await Promise.all(
    PLATFORMS.map((platform) => listContentCatalog({ platform, limit: CANDIDATE_SCAN_LIMIT })),
  );
  const candidatesByPlatform = new Map<Platform, ContentListItem[]>(
    PLATFORMS.map((platform, index) => [platform, [...(catalogByPlatform[index] ?? [])]]),
  );
  const platformOrder: Platform[] = [
    ...PLATFORMS.filter((platform) => platform !== anchor.platform),
    anchor.platform,
  ];
  const seen = new Set([anchor.id]);
  const candidates: ContentListItem[] = [];

  // Round-robin across platforms so one platform cannot fill the whole answer.
  // Date and duration are deliberately not used to rank or pick candidates.
  while (candidates.length < limit) {
    let added = false;

    for (const platform of platformOrder) {
      const queue = candidatesByPlatform.get(platform);

      if (!queue) continue;

      while (queue.length > 0) {
        const item = queue.shift();

        if (!item || seen.has(item.id)) continue;
        if (item.connectionId && !active.has(item.connectionId)) continue;
        if (!isVideoCandidate(item)) continue;

        seen.add(item.id);
        candidates.push(item);
        added = true;
        break;
      }

      if (candidates.length >= limit) break;
    }

    if (!added) break;
  }

  return {
    anchor: toComparisonItem(anchor),
    candidates: candidates.map((item) => toComparisonItem(item)),
    requestedLimit: limit,
    returned: candidates.length,
    ordering: "Sin ranking de equivalencia; orden de catalogo por plataforma.",
    ...comparisonMetadata(),
  };
}

export async function getContentComparison(input: { contentIds: string[] }) {
  const contentIds = [...new Set(input.contentIds.map((contentId) => contentId.trim()).filter(Boolean))];

  if (contentIds.length < 2 || contentIds.length > MAX_COMPARISON_ITEMS) {
    throw new Error("La comparacion requiere entre 2 y 6 piezas distintas.");
  }

  const details = await Promise.all(contentIds.map((contentId) => getContentDetail(contentId)));

  if (details.some((detail) => !detail)) {
    throw new Error("No se encontro el contenido solicitado.");
  }

  const active = await activeConnectionIds();

  for (const detail of details) {
    assertActiveConnection(detail?.item.connectionId ?? null, active);
  }

  const items = details.map((detail) => toComparisonItem(toListItem(detail as ContentDetail)));

  return comparisonEnvelope(items);
}
