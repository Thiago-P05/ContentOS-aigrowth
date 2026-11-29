import "server-only";

import { isIP } from "node:net";
import { z } from "zod";
import { env } from "@/lib/env";
import { createSignedPayload, verifySignedPayload } from "@/lib/secure";
import { SecurityError } from "@/lib/security-error";
import { getPublicationMediaUrl, publicationObjectPath, PUBLICATION_VIDEO_BUCKET, PublicationMediaError } from "./media";
import { publicationCapabilityPattern, publicationMediaPrefix } from "./provider-media-path";
import { getPublishJob } from "./store";
import { PUBLICATION_MAX_VIDEO_BYTES, type PublicationScope, type PublishJob } from "./types";
import { hasCanonicalHost } from "@/lib/app-origin";

const TTL_SECONDS = 90 * 60;
const mediaHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const claimsSchema = z.strictObject({
  aud: z.literal("contentos.tiktok-inbox.media"),
  v: z.literal(1),
  origin: z.string(),
  iat: z.int().nonnegative(),
  exp: z.int().positive(),
  owner: z.uuid(),
  script: z.uuid().nullable(),
  upload: z.uuid(),
  job: z.uuid(),
});

function tiktokMediaOrigin() {
  if (process.env.CONTENTOS_TIKTOK_PUBLISHING_MEDIA_VERIFIED !== "true") return null;
  try {
    const origin = new URL(env.APP_URL ?? "");
    if (origin.protocol !== "https:" || origin.port || origin.pathname !== "/" ||
        origin.username || origin.password || origin.hash || origin.search || isIP(origin.hostname) ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(origin.hostname) ||
        /\.(localhost|local|internal|test|invalid|example|lan|home|arpa|onion)$/.test(origin.hostname) ||
        !(env.CONNECTION_ENCRYPTION_SECRET || env.AUTH_SECRET)) return null;
    return origin.origin;
  } catch {
    return null;
  }
}

export function isTikTokTransferEnabled() {
  return tiktokMediaOrigin() !== null;
}

export function createTikTokMediaUrl(job: PublishJob) {
  const origin = tiktokMediaOrigin();
  if (!origin || job.platform !== "tiktok" || job.status !== "starting") {
    throw new SecurityError(503, "La transferencia a TikTok no está disponible.");
  }
  const iat = Math.floor(Date.now() / 1000);
  const claims = claimsSchema.parse({
    aud: "contentos.tiktok-inbox.media", v: 1, origin, iat, exp: iat + TTL_SECONDS,
    owner: job.ownerId, script: job.scriptId, upload: job.uploadId, job: job.id,
  });
  // No dot in the path, so the static-file bypass cannot match this endpoint.
  const capability = createSignedPayload(claims).replace(".", "~");
  return `${origin}${publicationMediaPrefix}${capability}`;
}

/** Allow exactly the configured Storage origin and operation/object; never a caller-supplied URL. */
export function requirePublicationStorageUrl(value: string, scope: PublicationScope, uploadId: string, upload = false) {
  try {
    const url = new URL(value);
    const storage = new URL(env.SUPABASE_URL ?? "");
    const expected = `/storage/v1/object/${upload ? "upload/" : ""}sign/${PUBLICATION_VIDEO_BUCKET}/${publicationObjectPath(scope, uploadId)}`;
    const token = url.searchParams.get("token");
    if (url.protocol !== "https:" || url.origin !== storage.origin || url.pathname !== expected ||
        !value.startsWith(`${url.origin}${expected}?`) ||
        url.username || url.password || url.hash || Array.from(url.searchParams).length !== 1 ||
        !token || !/^[A-Za-z0-9._-]{1,4096}$/.test(token)) throw new Error("Unexpected Storage URL");
    return url.toString();
  } catch {
    throw new PublicationMediaError("storage_unavailable");
  }
}

function errorResponse(status: number) {
  return new Response(null, { status, headers: mediaHeaders });
}

type ByteRange = { start: number; end: number | null } | { suffix: number };

function parseRange(value: string | null): ByteRange | null {
  if (value === null) return null;
  const match = /^bytes=(\d{1,9})?-(\d{1,9})?$/.exec(value);
  if (!match || !(match[1] || match[2])) throw new RangeError();
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (suffix === 0) throw new RangeError();
    return { suffix };
  }
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : null;
  if (start >= PUBLICATION_MAX_VIDEO_BYTES || (end !== null && end < start)) throw new RangeError();
  return { start, end };
}

function validContentRange(value: string | null, request: ByteRange, length: number) {
  const match = /^bytes (\d{1,9})-(\d{1,9})\/(\d{1,9})$/.exec(value ?? "");
  if (!match) return false;
  const [, first, last, size] = match;
  const total = Number(size);
  if (total < length || total > PUBLICATION_MAX_VIDEO_BYTES) return false;
  const from = "suffix" in request ? Math.max(total - request.suffix, 0) : request.start;
  const through = "suffix" in request ? total - 1 : Math.min(request.end ?? total - 1, total - 1);
  return Number(first) === from && Number(last) === through && length === through - from + 1;
}

function boundedVideo(body: ReadableStream<Uint8Array>, length: number) {
  let bytes = 0;
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > length) throw new Error("Invalid video length");
      controller.enqueue(chunk);
    },
    flush() {
      if (bytes !== length) throw new Error("Incomplete video");
    },
  }));
}

export async function serveTikTokMedia(request: Request, capability: string) {
  if (request.method !== "GET" && request.method !== "HEAD") return errorResponse(405);
  const origin = tiktokMediaOrigin();
  if (!origin || !publicationCapabilityPattern.test(capability)) return errorResponse(404);
  try {
    const incoming = new URL(request.url);
    if (!hasCanonicalHost(request, origin) || incoming.pathname !== `${publicationMediaPrefix}${capability}` || incoming.search) {
      return errorResponse(404);
    }
    const parsed = claimsSchema.safeParse(verifySignedPayload<unknown>(capability.replace("~", ".")));
    const now = Math.floor(Date.now() / 1000);
    if (!parsed.success) return errorResponse(404);
    const { origin: boundOrigin, iat, exp, owner, script, upload, job: jobId } = parsed.data;
    if (boundOrigin !== origin || iat > now || exp <= now || exp <= iat || exp - iat > TTL_SECONDS) {
      return errorResponse(404);
    }

    const job = await getPublishJob(owner, script, jobId);
    if (!job || job.id !== jobId || job.ownerId !== owner || job.scriptId !== script ||
        job.platform !== "tiktok" || job.uploadId !== upload ||
        !(job.status === "starting" || job.status === "processing" ||
          // TikTok may have accepted the init request even if we lost its receipt.
          (job.status === "uncertain" && !job.providerId))) return errorResponse(404);

    const rangeHeader = request.method === "GET" ? request.headers.get("range") : null;
    let range: ByteRange | null;
    try {
      range = parseRange(rangeHeader);
    } catch {
      return errorResponse(416);
    }
    const scope = { ownerId: owner, scriptId: script };
    const url = requirePublicationStorageUrl(await getPublicationMediaUrl(scope, upload), scope, upload);
    const upstream = await fetch(url, {
      method: request.method,
      headers: { "Accept-Encoding": "identity", ...(rangeHeader ? { Range: rangeHeader } : {}) },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]),
    });
    const length = upstream.headers.get("content-length");
    const contentRange = upstream.headers.get("content-range");
    const encoding = upstream.headers.get("content-encoding");
    const partial = upstream.status === 206;
    if (!(upstream.status === 200 || partial) || upstream.headers.get("content-type") !== "video/mp4" ||
        (encoding && encoding !== "identity") || !length || !/^[1-9]\d{0,8}$/.test(length) ||
        Number(length) > PUBLICATION_MAX_VIDEO_BYTES || (request.method === "GET" && !upstream.body) ||
        (partial ? (!range || !validContentRange(contentRange, range, Number(length))) : contentRange !== null)) {
      void upstream.body?.cancel().catch(() => {});
      return errorResponse(upstream.status === 404 ? 404 : upstream.status === 416 && range ? 416 : 503);
    }
    return new Response(request.method === "GET" && upstream.body ? boundedVideo(upstream.body, Number(length)) : null, {
      status: upstream.status,
      headers: {
        ...mediaHeaders,
        "Content-Type": "video/mp4",
        "Content-Length": length,
        ...(contentRange ? { "Content-Range": contentRange } : {}),
        ...(upstream.headers.get("accept-ranges") === "bytes" ? { "Accept-Ranges": "bytes" } : {}),
      },
    });
  } catch (error) {
    return errorResponse(error instanceof PublicationMediaError && error.code === "media_missing" ? 404 : 503);
  }
}
