import { YOUTUBE_CAPTIONS_SCOPE, refreshPlatformConnectionTokens } from "@/lib/oauth";
import {
  getPlatformConnectionCredentials,
  updatePlatformConnectionTokens,
} from "@/lib/supabase/repository";
import type { ContentItem, PlatformConnectionCredentials } from "@/lib/types";

const CAPTIONS_LIST_URL = "https://www.googleapis.com/youtube/v3/captions";
const REQUEST_TIMEOUT_MS = 15_000;
const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** The list is metadata only; anything larger is not a caption list. */
export const YOUTUBE_CAPTIONS_MAX_BYTES = 512 * 1024;
/** Bounds a single SRT track while leaving room for long videos. */
export const YOUTUBE_CAPTION_TRACK_MAX_BYTES = 2 * 1024 * 1024;

type Data = Record<string, unknown>;

type CaptionTrack = {
  id: string;
  language: string | null;
  kind: "standard" | "ASR";
  autoSynced: boolean;
};

export type YouTubeCaptions = {
  text: string;
  language: string | null;
};

function asObject(value: unknown): Data {
  return typeof value === "object" && value !== null ? (value as Data) : {};
}

function asString(value: unknown) {
  return typeof value === "string" ? value : null;
}

function isCaptionTrackId(value: string) {
  return (
    value.length > 0 &&
    value.length <= 200 &&
    value !== "." &&
    value !== ".." &&
    !/[\u0000-\u001f\u007f/?#]/.test(value)
  );
}

// Only original, servable tracks: never drafts or forced-narration tracks.
// Translations are excluded by never sending tlang on download.
function toCaptionTrack(value: unknown, videoId: string): CaptionTrack | null {
  const item = asObject(value);
  const snippet = asObject(item.snippet);
  const id = asString(item.id);
  const kind = snippet.trackKind;

  if (!id || !isCaptionTrackId(id)) return null;
  // The API scopes list by videoId, but verify the association before download.
  if (snippet.videoId !== videoId) return null;
  if (snippet.isDraft === true) return null;
  if (kind === "forced") return null;
  if (typeof snippet.status === "string" && snippet.status !== "serving") return null;
  if (kind !== "standard" && kind !== "ASR") return null;

  return {
    id,
    language: asString(snippet.language)?.trim() || null,
    kind,
    autoSynced: snippet.isAutoSynced === true,
  };
}

function trackRank(track: CaptionTrack) {
  if (track.kind === "standard") return track.autoSynced ? 1 : 0;
  return track.autoSynced ? 3 : 2;
}

export function selectYouTubeCaptionTrack(items: unknown, videoId: string): CaptionTrack | null {
  if (!Array.isArray(items)) return null;

  const tracks = items
    .map((item) => toCaptionTrack(item, videoId))
    .filter((track): track is CaptionTrack => track !== null)
    .sort((left, right) => trackRank(left) - trackRank(right) ||
      Number(/^es(?:-|$)/i.test(right.language ?? "")) - Number(/^es(?:-|$)/i.test(left.language ?? "")));

  return tracks[0] ?? null;
}

const SRT_INDEX_LINE = /^\s*\d+\s*$/;
const SRT_TIMING_LINE =
  /^\s*(?:\d{1,3}:)?\d{1,3}:\d{2}[,.]\d{1,3}\s*-->\s*(?:\d{1,3}:)?\d{1,3}:\d{2}[,.]\d{1,3}(?:\s+.*)?$/;
const SRT_METADATA_LINE = /^\s*(?:WEBVTT|NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$))/i;
const SRT_KARAOKE_TAG = /<(?:\d{1,3}:)?\d{1,3}:\d{2}(?:[.,]\d{1,3})?>/g;
const SRT_ASS_TAG = /\{\\[^}]*\}/g;
const SRT_HTML_TAG = /<\/?(?:i|b|u|s|em|strong|font|c|v|lang|ruby|rt|span)\b[^>]*>/gi;
const SRT_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(value: string) {
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
    (_match, entity: string) => {
      if (entity.startsWith("#")) {
        const code =
          entity[1]?.toLowerCase() === "x"
            ? Number.parseInt(entity.slice(2), 16)
            : Number.parseInt(entity.slice(1), 10);

        return Number.isInteger(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : "";
      }

      return SRT_ENTITIES[entity.toLowerCase()] ?? "";
    },
  );
}

function hasSrtCue(value: string) {
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .some((line) => SRT_TIMING_LINE.test(line));
}

function cueText(lines: string[]) {
  return decodeEntities(
    lines
      .join(" ")
      .replace(SRT_KARAOKE_TAG, " ")
      .replace(SRT_ASS_TAG, " ")
      .replace(SRT_HTML_TAG, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

/** Converts an SRT track to plain text, dropping cues, timings, markup and duplicates. */
export function cleanSrt(value: string): string {
  if (!value) return "";

  const lines = value.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  const cues: string[] = [];
  let current: string[] = [];
  const flush = () => {
    const text = cueText(current);
    current = [];

    if (text && text !== cues[cues.length - 1]) {
      cues.push(text);
    }
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;

    if (!line.trim()) {
      flush();
      continue;
    }
    if (SRT_TIMING_LINE.test(line)) {
      flush();
      continue;
    }
    // A cue number only counts when it directly precedes its timing line.
    if (SRT_INDEX_LINE.test(line) && SRT_TIMING_LINE.test(lines[index + 1] ?? "")) {
      continue;
    }
    if (SRT_METADATA_LINE.test(line)) {
      continue;
    }

    current.push(line);
  }

  flush();
  return cues.join(" ").replace(/\s+/g, " ").trim();
}

export type CaptionFailure = "connection" | "scope" | "list" | "download" | "noTrack" | "empty" | "timeout";
export type CaptionDiagnostic = { stage: CaptionFailure; status?: number };

class CaptionHttpError extends Error {
  constructor(readonly status: number) { super("YouTube captions request failed"); }
}

async function readLimited(response: Response, limit: number) {
  if (!response.ok || !response.body) {
    throw new CaptionHttpError(response.status);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) break;

      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error("YouTube captions response too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return new TextDecoder().decode(Buffer.concat(chunks, size));
}

function fetchOptions(accessToken: string, signal: AbortSignal, accept: string) {
  return {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: accept,
    },
    redirect: "error" as const,
    cache: "no-store" as const,
    credentials: "omit" as const,
    referrerPolicy: "no-referrer" as const,
    signal,
  };
}

async function fetchCaptionList(videoId: string, accessToken: string, signal: AbortSignal) {
  const url = new URL(CAPTIONS_LIST_URL);

  url.searchParams.set("part", "id,snippet");
  url.searchParams.set("videoId", videoId);

  const response = await fetch(url, fetchOptions(accessToken, signal, "application/json"));
  const payload = JSON.parse(await readLimited(response, YOUTUBE_CAPTIONS_MAX_BYTES));
  return asObject(payload).items;
}

async function fetchCaptionTrack(captionId: string, accessToken: string, signal: AbortSignal) {
  const url = new URL(`${CAPTIONS_LIST_URL}/${encodeURIComponent(captionId)}`);

  // No tlang: the track must be downloaded in its original language.
  url.searchParams.set("tfmt", "srt");
  url.searchParams.set("alt", "media");

  const response = await fetch(
    url,
    fetchOptions(accessToken, signal, "*/*"),
  );

  return readLimited(response, YOUTUBE_CAPTION_TRACK_MAX_BYTES);
}

async function getFreshConnection(connectionId: string, signal: AbortSignal, diagnostic: CaptionDiagnostic): Promise<PlatformConnectionCredentials | null> {
  const connection = await getPlatformConnectionCredentials(connectionId);

  if (
    !connection ||
    connection.id !== connectionId ||
    connection.platform !== "youtube" ||
    connection.status !== "active"
  ) return null;
  if (!connection.scopes.includes(YOUTUBE_CAPTIONS_SCOPE)) {
    diagnostic.stage = "scope";
    return null;
  }

  const refreshedTokens = await refreshPlatformConnectionTokens(connection, signal);

  if (!refreshedTokens) {
    return connection;
  }

  // Same CAS contract as run-full-sync: never consume tokens after a disconnect
  // or a concurrent reconnect changed the row.
  const persisted = await updatePlatformConnectionTokens(
    { id: connection.id, updatedAt: connection.updatedAt },
    refreshedTokens,
  );

  if (!persisted) {
    return null;
  }

  return {
    ...connection,
    ...refreshedTokens,
  };
}

export async function getYouTubeCaptions(
  item: Pick<ContentItem, "connectionId" | "externalId">,
  diagnostic: CaptionDiagnostic = { stage: "connection" },
): Promise<YouTubeCaptions | null> {
  if (!item.connectionId || !YOUTUBE_VIDEO_ID.test(item.externalId)) {
    return null;
  }

  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);

  try {
    const connection = await getFreshConnection(item.connectionId, signal, diagnostic);

    if (!connection) {
      return null;
    }

    diagnostic.stage = "list";
    const items = await fetchCaptionList(item.externalId, connection.accessToken, signal);
    const track = selectYouTubeCaptionTrack(items, item.externalId);

    if (!track) {
      diagnostic.stage = "noTrack";
      return null;
    }

    diagnostic.stage = "download";
    const srt = await fetchCaptionTrack(track.id, connection.accessToken, signal);

    diagnostic.stage = "empty";
    if (!hasSrtCue(srt)) {
      return null;
    }

    const text = cleanSrt(srt);
    return text ? { text, language: track.language } : null;
  } catch (error) {
    if (signal.aborted) diagnostic.stage = "timeout";
    else if (error instanceof CaptionHttpError && error.status >= 400) diagnostic.status = error.status;
    // Provider errors, redirects and oversized responses stay opaque: no
    // tokens, URLs or response bodies are logged or returned.
    return null;
  }
}
