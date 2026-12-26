import { getContentKind, isContentItemHiddenFromCatalog } from "@/lib/content-media";
import type { Platform, PlatformFilter } from "@/lib/types";

export const CONTENT_LIBRARY_PAGE_SIZE = 48;
export const CONTENT_LIBRARY_SCAN_CHUNK_SIZE = 96;
export const CONTENT_LIBRARY_SCAN_MAX_CHUNKS = 5;

export type ContentLibraryRange = "all" | "last30" | "last60" | "last90";
export type ContentLibrarySection = "all" | "reels" | "videos" | "stories" | "carousel";

export type ContentLibraryPageUrlFilters = {
  range: ContentLibraryRange;
  section: ContentLibrarySection;
  platform: PlatformFilter;
  connectionId: string;
  query: string;
};

export type ContentLibraryCursor = {
  v: 1;
  fingerprint: string;
  publishedAt: string;
  id: string;
};

export type ContentLibraryCursorCandidate = Pick<ContentLibraryCursor, "publishedAt" | "id">;

type ContentLibraryFilterNavigation = ContentLibraryPageUrlFilters & {
  cursor?: string | null;
};

function encodeBase64Url(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(value: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) {
    return null;
  }

  try {
    const padded = `${value}${"=".repeat((4 - (value.length % 4)) % 4)}`;
    const binary = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);

    return encodeBase64Url(decoded) === value ? decoded : null;
  } catch {
    return null;
  }
}

function hasExactlyCursorKeys(value: Record<string, unknown>) {
  const keys = Object.keys(value);
  return (
    keys.length === 4 &&
    keys.every((key) => key === "v" || key === "fingerprint" || key === "publishedAt" || key === "id")
  );
}

function isCursorTimestamp(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) {
    return false;
  }

  const [, year, month, day, hour, minute, second] = match;
  const numericYear = Number(year);
  const numericMonth = Number(month);
  const numericDay = Number(day);
  const numericHour = Number(hour);
  const numericMinute = Number(minute);
  const numericSecond = Number(second);
  const daysInMonth = new Date(Date.UTC(numericYear, numericMonth, 0)).getUTCDate();

  return (
    Number.isFinite(new Date(value).getTime()) &&
    numericMonth >= 1 &&
    numericMonth <= 12 &&
    numericDay >= 1 &&
    numericDay <= daysInMonth &&
    numericHour >= 0 &&
    numericHour <= 23 &&
    numericMinute >= 0 &&
    numericMinute <= 59 &&
    numericSecond >= 0 &&
    numericSecond <= 59
  );
}

function isCursorId(value: string) {
  return /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function createContentLibraryFingerprint(filters: ContentLibraryPageUrlFilters) {
  return encodeBase64Url(
    JSON.stringify({
      platform: filters.platform,
      connection: filters.connectionId,
      range: filters.range,
      section: filters.section,
      q: filters.query,
      sort: "recent",
    }),
  );
}

export function encodeContentLibraryCursor(cursor: ContentLibraryCursor) {
  return encodeBase64Url(
    JSON.stringify({
      v: cursor.v,
      fingerprint: cursor.fingerprint,
      publishedAt: cursor.publishedAt,
      id: cursor.id,
    }),
  );
}

export function decodeContentLibraryCursor(value: string, expectedFingerprint: string) {
  const decoded = decodeBase64Url(value);
  if (!decoded) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(decoded);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }

    const cursor = parsed as Record<string, unknown>;
    if (
      !hasExactlyCursorKeys(cursor) ||
      cursor.v !== 1 ||
      cursor.fingerprint !== expectedFingerprint ||
      typeof cursor.publishedAt !== "string" ||
      typeof cursor.id !== "string" ||
      !isCursorTimestamp(cursor.publishedAt) ||
      !isCursorId(cursor.id)
    ) {
      return null;
    }

    return cursor as ContentLibraryCursor;
  } catch {
    return null;
  }
}

export function buildContentLibraryPageUrl(
  filters: ContentLibraryPageUrlFilters,
  offset = 0,
) {
  const params = new URLSearchParams();

  if (filters.range !== "all") params.set("range", filters.range);
  if (filters.section !== "all") params.set("section", filters.section);
  if (filters.platform !== "all") params.set("platform", filters.platform);
  if (filters.connectionId !== "all") params.set("connection", filters.connectionId);
  if (filters.query) params.set("q", filters.query);
  if (offset > 0) params.set("offset", String(offset));

  const search = params.toString();
  return search ? `/content?${search}` : "/content";
}

export function buildContentLibraryFilterUrl(
  current: ContentLibraryFilterNavigation,
  patch: Partial<ContentLibraryPageUrlFilters>,
) {
  return buildContentLibraryPageUrl({
    range: patch.range ?? current.range,
    section: patch.section ?? current.section,
    platform: patch.platform ?? current.platform,
    connectionId: patch.connectionId ?? current.connectionId,
    query: patch.query ?? current.query,
  });
}

export function getCanonicalContentLibrarySortRedirect(
  sort: string | undefined,
  filters: ContentLibraryPageUrlFilters,
) {
  return sort === "top" ? buildContentLibraryPageUrl(filters) : null;
}

export function matchesContentLibrarySection(
  section: ContentLibrarySection,
  item: Pick<{ platform: Platform; rawPayload: Record<string, unknown>; status?: string | null }, "platform" | "rawPayload"> & {
    status?: string | null;
  },
) {
  if (
    isContentItemHiddenFromCatalog({
      platform: item.platform,
      rawPayload: item.rawPayload,
      status: item.status,
    })
  ) {
    return false;
  }

  if (section === "all") {
    return true;
  }

  const kind = getContentKind(item.platform, item.rawPayload);
  if (section === "reels") {
    return kind === "Reel";
  }
  if (section === "videos") {
    return kind === "Video" || item.platform === "youtube";
  }
  if (section === "stories") {
    return item.rawPayload.media_product_type === "STORY";
  }
  return kind === "Carrusel";
}

export function isContentLibraryCandidateAfter(
  candidate: ContentLibraryCursorCandidate,
  cursor: ContentLibraryCursorCandidate,
) {
  const candidateTimestamp = new Date(candidate.publishedAt).getTime();
  const cursorTimestamp = new Date(cursor.publishedAt).getTime();

  if (candidateTimestamp !== cursorTimestamp) {
    return candidateTimestamp < cursorTimestamp;
  }

  return candidate.id < cursor.id;
}

export function scanContentLibraryCandidates<T extends ContentLibraryCursorCandidate>(
  candidates: T[],
  matches: (candidate: T) => boolean,
  options: { exhausted: boolean; scanBudgetReached: boolean },
) {
  const items: T[] = [];
  let matchedCount = 0;

  for (const candidate of candidates) {
    if (!matches(candidate)) {
      continue;
    }

    matchedCount += 1;
    if (items.length < CONTENT_LIBRARY_PAGE_SIZE) {
      items.push(candidate);
    }

    if (matchedCount > CONTENT_LIBRARY_PAGE_SIZE) {
      return {
        items,
        nextCandidate: items.at(-1) ?? null,
        shouldContinueScanning: false,
      };
    }
  }

  if (options.exhausted) {
    return { items, nextCandidate: null, shouldContinueScanning: false };
  }

  if (options.scanBudgetReached) {
    return {
      items,
      nextCandidate: candidates.at(-1) ?? null,
      shouldContinueScanning: false,
    };
  }

  return { items, nextCandidate: null, shouldContinueScanning: true };
}
