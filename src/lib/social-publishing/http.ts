import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { enforceApiRouteSecurity } from "@/lib/request-security";
import { SecurityError } from "@/lib/security-error";
import { getContentScript } from "@/lib/supabase/repository";
import { assertLegacyPublishingScope } from "./authorization";
import { readBoundedText } from "./http-body";
import { createPublicationUpload, PublicationMediaError } from "./media";
import { isTikTokTransferEnabled, requirePublicationStorageUrl } from "./provider-media";
import { refreshPublication, startPublication, toPublicJob } from "./service";
import { listPublishJobs } from "./store";
import { PUBLICATION_MAX_CAPTION_CHARACTERS, PUBLICATION_MAX_VIDEO_BYTES, type PublicationScope } from "./types";

type RouteParams = { params: Promise<{ id: string }> };
type RefreshParams = { params: Promise<{ id: string; jobId: string }> };
type StandaloneRefreshParams = { params: Promise<{ jobId: string }> };

const uuid = z.uuid().transform((value) => value.toLowerCase());
const uploadRequest = z.strictObject({
  size: z.int().positive().max(PUBLICATION_MAX_VIDEO_BYTES),
  mime: z.literal("video/mp4"),
});
const startRequest = z.strictObject({
  connectionId: uuid,
  uploadId: uuid,
  caption: z.string().refine((value) => Array.from(value).length <= PUBLICATION_MAX_CAPTION_CHARACTERS &&
    !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value)),
  confirmed: z.literal(true),
});

const invalidBody = () => new SecurityError(400, "Los datos de la publicación no son válidos.");

async function parseBody(request: Request, maxBytes: number, optional = false) {
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json" && !(optional && !request.body && !contentType)) throw invalidBody();
  try {
    const text = await readBoundedText(request, maxBytes);
    if (optional && text === "") return undefined;
    return JSON.parse(text) as unknown;
  } catch {
    throw invalidBody();
  }
}

function parseId(value: unknown, message: string) {
  const parsed = uuid.safeParse(value);
  if (!parsed.success) throw new SecurityError(400, message);
  return parsed.data;
}

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function privatePublicationRoute(
  request: Request,
  scriptParams: RouteParams["params"] | null,
  action: "list" | "upload" | "start" | "refresh",
  handler: (scope: PublicationScope) => Promise<Response>,
) {
  try {
    const { id: ownerId } = await enforceApiRouteSecurity(request, {
      bucket: `script-publications-${action}`,
      rateLimit: { limit: { list: 60, upload: 12, start: 6, refresh: 30 }[action], windowSeconds: 60 },
      // Browser same-origin GETs need not carry Origin. Never tolerate a
      // supplied foreign origin, and always require the fixed origin for writes.
      requireOrigin: action !== "list" || request.headers.has("origin"),
    });
    await assertLegacyPublishingScope(ownerId);
    let scriptId = null;
    if (scriptParams !== null) {
      scriptId = parseId((await scriptParams).id, "Guion inválido.");
      const script = await getContentScript(scriptId);
      if (!script || script.id !== scriptId) throw new SecurityError(404, "Guion no encontrado.");
    }
    return await handler({ ownerId, scriptId });
  } catch (error) {
    // Never log request/provider bodies, capabilities, signed URLs or tokens.
    if (error instanceof SecurityError) return json({ error: error.publicMessage }, error.status);
    if (error instanceof PublicationMediaError && (error.code === "media_missing" || error.code === "media_invalid")) {
      return json({ error: "Subí un video MP4 válido antes de publicar." }, 409);
    }
    return json({ error: "La publicación no está disponible en este momento." }, 503);
  }
}

function list(request: Request, params: RouteParams["params"] | null) {
  return privatePublicationRoute(request, params, "list", async ({ ownerId, scriptId }) => {
    const jobs = await listPublishJobs(ownerId, scriptId);
    return json({ jobs: jobs.map(toPublicJob), tiktokTransferEnabled: isTikTokTransferEnabled() });
  });
}

function upload(request: Request, params: RouteParams["params"] | null) {
  return privatePublicationRoute(request, params, "upload", async (scope) => {
    const body = await parseBody(request, 1024, true);
    if (body !== undefined && !uploadRequest.safeParse(body).success) throw invalidBody();
    const uploadId = randomUUID();
    const { signedUrl } = await createPublicationUpload(scope, uploadId);
    return json({ uploadId, signedUrl: requirePublicationStorageUrl(signedUrl, scope, uploadId, true) });
  });
}

function start(request: Request, params: RouteParams["params"] | null) {
  return privatePublicationRoute(request, params, "start", async (scope) => {
    const input = startRequest.safeParse(await parseBody(request, 12 * 1024));
    if (!input.success) throw invalidBody();
    const { job, created } = await startPublication({ ...scope, ...input.data });
    return json({ job: toPublicJob(job) }, created ? 202 : 200);
  });
}

function refresh(request: Request, scriptParams: RouteParams["params"] | null, params: StandaloneRefreshParams["params"]) {
  return privatePublicationRoute(request, scriptParams, "refresh", async ({ ownerId, scriptId }) => {
    const jobId = parseId((await params).jobId, "Publicación inválida.");
    return json({ job: toPublicJob(await refreshPublication(ownerId, scriptId, jobId)) });
  });
}

export function listPublications(request: Request, { params }: RouteParams) {
  return list(request, params);
}

export function signUpload(request: Request, { params }: RouteParams) {
  return upload(request, params);
}

export function postPublication(request: Request, { params }: RouteParams) {
  return start(request, params);
}

export function postPublicationRefresh(request: Request, { params }: RefreshParams) {
  return refresh(request, params, params);
}

export function listStandalonePublications(request: Request) {
  return list(request, null);
}

export function signStandaloneUpload(request: Request) {
  return upload(request, null);
}

export function postStandalonePublication(request: Request) {
  return start(request, null);
}

export function postStandalonePublicationRefresh(request: Request, { params }: StandaloneRefreshParams) {
  return refresh(request, null, params);
}
