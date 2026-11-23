import "server-only";

import type { PublishingConnection } from "./authorization";
import { readBoundedText } from "./http-body";
import type { PublishJobErrorCode } from "./types";

const INSTAGRAM = "https://graph.instagram.com/v27.0";
const TIKTOK_INBOX = "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/";
const TIKTOK_STATUS = "https://open.tiktokapis.com/v2/post/publish/status/fetch/";
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_PROVIDER_RESPONSE = 32 * 1024;

export class PublicationProviderError extends Error {
  constructor(readonly code: PublishJobErrorCode, readonly ambiguous: boolean) {
    super(code);
  }
}

const unknownResult = () => new PublicationProviderError("provider_result_unknown", true);
const igId = /^[1-9][0-9]{0,31}$/;
const tkId = /^[A-Za-z0-9_~.-]{1,64}$/;

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function validateId(value: unknown, pattern: RegExp, error = unknownResult): string {
  if (typeof value !== "string" || !pattern.test(value)) throw error();
  return value;
}

// TikTok documents the public IDs as int64. Protect long integer literals before
// JSON.parse can round them. A token inside a JSON string is consumed unchanged.
function parseTikTokJson(text: string): unknown {
  return JSON.parse(text.replace(
    /"(?:[^"\\]|\\[\s\S])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    (token) => /^\d{16,}$/.test(token) ? `"${token}"` : token,
  ));
}

function refusal(status: number, code: unknown, transient: unknown) {
  if (status === 408 || status === 504) return new PublicationProviderError("provider_timeout", true);
  if (status >= 500 || code === "internal_error" || transient === true) {
    return new PublicationProviderError("provider_unavailable", true);
  }
  if (status === 409 || status === 425 || (status >= 300 && status < 400)) return unknownResult();
  // 9007 can be returned by media_publish without a usable receipt.
  if (code === 9007) return unknownResult();
  if (status === 429 || code === "rate_limit_exceeded" || code === "spam_risk_too_many_pending_share" ||
      code === 4 || code === 17 || code === 32 || code === 613) {
    return new PublicationProviderError("provider_rate_limited", false);
  }
  if (status === 401 || code === 190 || code === 10 || code === 200 ||
      code === "access_token_invalid" || code === "scope_not_authorized" ||
      code === "token_not_authorized_for_specified_publish_id") {
    return new PublicationProviderError("connection_unavailable", false);
  }
  return new PublicationProviderError("provider_rejected", false);
}

async function requestProvider(
  url: string, connection: PublishingConnection, body?: Record<string, unknown>,
) {
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${connection.accessToken}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json; charset=UTF-8" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
      redirect: "error",
      signal,
    });
  } catch (error) {
    throw new PublicationProviderError(signal.aborted || (error instanceof Error && error.name === "TimeoutError")
      ? "provider_timeout" : "provider_unavailable", true);
  }

  let payload: Record<string, unknown>;
  try {
    const text = await readBoundedText(response, MAX_PROVIDER_RESPONSE);
    payload = record(connection.platform === "tiktok" ? parseTikTokJson(text) : JSON.parse(text));
  } catch {
    if (!response.ok) throw refusal(response.status, null, null);
    if (signal.aborted) throw new PublicationProviderError("provider_timeout", true);
    throw unknownResult();
  }
  const error = record(payload.error);
  if (!response.ok ||
      (connection.platform === "tiktok" ? error.code !== "ok" : payload.error !== undefined)) {
    if (response.ok && !error.code) throw unknownResult();
    throw refusal(response.status, error.code, error.is_transient);
  }
  return payload;
}

function instagramAccount(connection: PublishingConnection) {
  if (connection.platform !== "instagram") throw new PublicationProviderError("connection_unavailable", false);
  return validateId(connection.accountExternalId, igId, () => new PublicationProviderError("connection_unavailable", false));
}

export async function startInstagram(connection: PublishingConnection, videoUrl: string, caption: string) {
  const result = await requestProvider(`${INSTAGRAM}/${instagramAccount(connection)}/media`, connection, {
    media_type: "REELS", video_url: videoUrl, caption,
  });
  return validateId(result.id, igId);
}

export async function getInstagramStatus(connection: PublishingConnection, providerId: string) {
  instagramAccount(connection);
  const result = await requestProvider(`${INSTAGRAM}/${validateId(providerId, igId)}?fields=status_code`, connection);
  switch (result.status_code) {
    case "IN_PROGRESS": case "FINISHED": case "EXPIRED": case "ERROR": case "PUBLISHED":
      return result.status_code;
    default:
      throw unknownResult();
  }
}

export async function publishInstagram(connection: PublishingConnection, providerId: string) {
  try {
    const result = await requestProvider(`${INSTAGRAM}/${instagramAccount(connection)}/media_publish`, connection, {
      creation_id: validateId(providerId, igId),
    });
    return validateId(result.id, igId);
  } catch (error) {
    // A generic Meta refusal can mean the container was already published.
    // Reconcile by reading PUBLISHED rather than retrying the mutation.
    if (error instanceof PublicationProviderError && error.code === "provider_rejected") throw unknownResult();
    throw error;
  }
}

export async function startTikTokInbox(connection: PublishingConnection, videoUrl: string) {
  if (connection.platform !== "tiktok") throw new PublicationProviderError("connection_unavailable", false);
  const result = await requestProvider(TIKTOK_INBOX, connection, {
    source_info: { source: "PULL_FROM_URL", video_url: videoUrl },
  });
  return validateId(record(result.data).publish_id, tkId);
}

export async function getTikTokInboxStatus(connection: PublishingConnection, providerId: string) {
  if (connection.platform !== "tiktok") throw new PublicationProviderError("connection_unavailable", false);
  const data = record((await requestProvider(TIKTOK_STATUS, connection, {
    publish_id: validateId(providerId, tkId),
  })).data);
  switch (data.status) {
    case "PROCESSING_DOWNLOAD": case "PROCESSING_UPLOAD":
      return { status: "processing" } as const;
    case "SEND_TO_USER_INBOX":
      return { status: "sent_to_tiktok" } as const;
    case "PUBLISH_COMPLETE": {
      const ids = data.publicaly_available_post_id;
      const id = (Array.isArray(ids) ? ids : []).find((value: unknown) =>
        (typeof value === "string" && /^[1-9]\d{0,18}$/.test(value)) ||
        (typeof value === "number" && Number.isSafeInteger(value) && value > 0));
      return { status: "published", remotePostId: id === undefined ? null : String(id) } as const;
    }
    case "FAILED":
      return { status: "failed", errorCode: data.fail_reason === "auth_removed" ? "connection_unavailable"
        : data.fail_reason === "spam_risk_too_many_posts" ? "provider_rate_limited" : "provider_rejected" } as const;
    default:
      throw unknownResult();
  }
}
