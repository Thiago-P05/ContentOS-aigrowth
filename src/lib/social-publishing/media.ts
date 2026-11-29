import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { PUBLICATION_MAX_VIDEO_BYTES, type PublicationScope } from "./types";

export { PUBLICATION_MAX_VIDEO_BYTES } from "./types";
export const PUBLICATION_VIDEO_BUCKET = "publication-videos";
export const PUBLICATION_MEDIA_URL_TTL_SECONDS = 90 * 60;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const mime = "video/mp4";

export class PublicationMediaError extends Error {
  constructor(readonly code: "invalid_id" | "media_missing" | "media_invalid" | "storage_unavailable") {
    super(code);
    this.name = "PublicationMediaError";
  }
}

function canonicalUuid(value: string): string {
  if (typeof value !== "string" || value.length !== 36 || !uuid.test(value)) throw new PublicationMediaError("invalid_id");
  return value.toLowerCase();
}

export function publicationObjectPath({ ownerId, scriptId }: PublicationScope, uploadId: string): string {
  const owner = canonicalUuid(ownerId);
  const prefix = scriptId === null ? `standalone/${owner}` : canonicalUuid(scriptId);
  return `${prefix}/${canonicalUuid(uploadId)}.mp4`;
}

// Internal service-role helpers. The caller must authorize the exact publication scope
// before minting either capability; a UUID is not an authorization credential.
export async function createPublicationUpload(scope: PublicationScope, uploadId: string) {
  const path = publicationObjectPath(scope, uploadId);
  const { data, error } = await getSupabaseAdmin().storage.from(PUBLICATION_VIDEO_BUCKET)
    .createSignedUploadUrl(path, { upsert: false });
  if (error || !data?.token || !data.signedUrl) throw new PublicationMediaError("storage_unavailable");
  return { path, token: data.token, signedUrl: data.signedUrl };
}

function validSize(size: unknown): boolean {
  return typeof size === "number" && Number.isSafeInteger(size)
    && size > 0 && size <= PUBLICATION_MAX_VIDEO_BYTES;
}

export async function getPublicationMediaUrl(scope: PublicationScope, uploadId: string): Promise<string> {
  const path = publicationObjectPath(scope, uploadId);
  const bucket = getSupabaseAdmin().storage.from(PUBLICATION_VIDEO_BUCKET);
  const { data, error } = await bucket.info(path);
  if (error) {
    const missing = error.status === 404 || error.statusCode === "404" || error.statusCode === "NoSuchKey";
    throw new PublicationMediaError(missing ? "media_missing" : "storage_unavailable");
  }
  if (!data) throw new PublicationMediaError("media_missing");

  let { size, contentType } = data;
  if (size == null || contentType == null) {
    const split = path.lastIndexOf("/");
    const prefix = path.slice(0, split);
    const filename = path.slice(split + 1);
    // info().metadata is USER metadata on current Storage. The v1 list endpoint
    // separates system metadata; only accept the exact file, never a fuzzy match.
    const result = await bucket.list(prefix, { search: filename, limit: 2 });
    if (result.error) throw new PublicationMediaError("storage_unavailable");
    const object = result.data?.find((entry) => entry.id && entry.name === filename);
    size ??= object?.metadata?.size;
    contentType ??= object?.metadata?.mimetype;
  }
  if (contentType !== mime || !validSize(size)) throw new PublicationMediaError("media_invalid");

  const signed = await bucket.createSignedUrl(path, PUBLICATION_MEDIA_URL_TTL_SECONDS);
  if (signed.error || !signed.data?.signedUrl) throw new PublicationMediaError("storage_unavailable");
  return signed.data.signedUrl;
}
