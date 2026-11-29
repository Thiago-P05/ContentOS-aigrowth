import "server-only";

import { SecurityError } from "@/lib/security-error";
import { hasPublishingScope } from "@/lib/oauth";
import { getActivePlatformConnections } from "@/lib/supabase/repository";
import { getPublishingConnection } from "./authorization";
import { getPublicationMediaUrl } from "./media";
import { createTikTokMediaUrl, isTikTokTransferEnabled, requirePublicationStorageUrl } from "./provider-media";
import {
  getInstagramStatus, getTikTokInboxStatus, PublicationProviderError,
  publishInstagram, startInstagram, startTikTokInbox,
} from "./providers";
import { completePublishReceipt, findPublishJobForUpload, getPublishJob, reservePublishJob, updatePublishJob, type MutationReceipt } from "./store";
import type { PublicationPlatform, PublicationScope, PublishJob, PublishJobPatch, ReservePublishJobInput } from "./types";

export const PUBLICATION_REFRESH_INTERVAL_MS = 60_000;
type StartInput = Omit<ReservePublishJobInput, "platform"> & { confirmed: true };
type PublicJob = Pick<PublishJob,
  "id" | "connectionId" | "platform" | "caption" | "status" | "remotePostId" | "errorCode" | "updatedAt" | "createdAt" | "version"
>;

const notFound = () => new SecurityError(404, "Publicación no encontrada.");
const reconnect = () => new SecurityError(409, "Reconecta la cuenta para publicar o consultar el estado.");

function leaseIsFresh(job: PublishJob) {
  return Date.now() - Date.parse(job.updatedAt) < PUBLICATION_REFRESH_INTERVAL_MS;
}

export function toPublicJob(job: PublishJob): PublicJob {
  const { id, connectionId, platform, caption, status, remotePostId, errorCode, updatedAt, createdAt, version } = job;
  return { id, connectionId, platform, caption, status, remotePostId, errorCode, updatedAt, createdAt, version };
}

async function getScopedJob(ownerId: string, scriptId: PublicationScope["scriptId"], jobId: string) {
  const job = await getPublishJob(ownerId, scriptId, jobId);
  if (!job) throw notFound();
  return job;
}

async function latest(job: PublishJob) {
  return getScopedJob(job.ownerId, job.scriptId, job.id);
}

async function applyPatch(job: PublishJob, patch: PublishJobPatch) {
  return await updatePublishJob(job, patch) ?? latest(job);
}

async function saveMutationReceipt(original: PublishJob, receipt: MutationReceipt) {
  return await completePublishReceipt(original, receipt) ?? latest(original);
}

function mutationFailure(error: unknown): PublishJobPatch {
  if (error instanceof PublicationProviderError) {
    return { status: error.ambiguous ? "uncertain" : "failed", errorCode: error.code };
  }
  return { status: "uncertain", errorCode: "provider_result_unknown" };
}

async function connectionFor(job: PublishJob) {
  const connection = await getPublishingConnection(job.connectionId);
  if (connection.id !== job.connectionId || connection.platform !== job.platform) throw reconnect();
  return connection;
}

async function checkConnection(connectionId: string): Promise<PublicationPlatform> {
  // This read cannot refresh OAuth. Only the winning reservation requests credentials.
  const accounts = await getActivePlatformConnections({ connectionId });
  const account = accounts.find((item) => item.id === connectionId);
  if (!account || account.status !== "active" || !account.accountExternalId ||
      (account.platform !== "instagram" && account.platform !== "tiktok") ||
      !hasPublishingScope(account.platform, account.scopes)) throw reconnect();
  return account.platform;
}

export async function startPublication({ confirmed, ...input }: StartInput) {
  if (confirmed !== true) throw new SecurityError(400, "Se requiere confirmación para publicar.");
  const { ownerId, scriptId, connectionId, uploadId } = input;
  const existing = await findPublishJobForUpload(ownerId, scriptId, connectionId, uploadId);
  if (existing) return { job: existing, created: false };

  const platform = await checkConnection(connectionId);
  if (platform === "tiktok" && !isTikTokTransferEnabled()) {
    throw new SecurityError(503, "La transferencia a TikTok no está disponible.");
  }
  const scope = { ownerId, scriptId };
  const storageUrl = requirePublicationStorageUrl(await getPublicationMediaUrl(scope, uploadId), scope, uploadId);
  // Every reservation comes through the confirmed path. Existence is persisted
  // consent for this exact caption, account and upload; replay cannot change it.
  const { job, created } = await reservePublishJob({ ...input, platform });
  if (!created) return { job, created };

  let connection;
  let videoUrl: string;
  try {
    connection = await connectionFor(job);
    videoUrl = platform === "instagram" ? storageUrl : createTikTokMediaUrl(job);
  } catch (error) {
    await applyPatch(job, { status: "failed", errorCode: "connection_unavailable" });
    throw error;
  }
  // If credential refresh ran long and a stale job was closed in the meantime,
  // do not start a transfer for an already-decided reservation.
  const claimed = await updatePublishJob(job, {});
  if (!claimed) return { job: await latest(job), created };
  let providerId: string;
  try {
    providerId = platform === "instagram"
      ? await startInstagram(connection, videoUrl, claimed.caption)
      : await startTikTokInbox(connection, videoUrl);
  } catch (error) {
    return { job: await applyPatch(claimed, mutationFailure(error)), created };
  }
  return { job: await saveMutationReceipt(claimed, { kind: "init", providerId }), created };
}

export async function refreshPublication(ownerId: string, scriptId: PublicationScope["scriptId"], jobId: string) {
  const job = await getScopedJob(ownerId, scriptId, jobId);
  if (job.status === "published" || job.status === "failed" ||
      (job.status === "uncertain" && !job.providerId)) return job;
  const updatedAt = Date.parse(job.updatedAt);
  if (!Number.isFinite(updatedAt) || Date.now() - updatedAt < PUBLICATION_REFRESH_INTERVAL_MS) return job;

  if (job.status === "starting" || !job.providerId) {
    // A lost init receipt is not evidence that transfer failed; no re-init.
    return applyPatch(job, { status: "uncertain", errorCode: "provider_result_unknown" });
  }
  const providerId = job.providerId;
  const lease = await updatePublishJob(job, job.status === "publishing"
    ? { status: "uncertain", errorCode: "provider_result_unknown" } : {});
  if (!lease) return latest(job);
  const connection = await connectionFor(lease);
  if (!leaseIsFresh(lease)) return latest(lease);

  let status;
  try {
    status = connection.platform === "instagram"
      ? await getInstagramStatus(connection, providerId)
      : await getTikTokInboxStatus(connection, providerId);
  } catch (error) {
    const code = error instanceof PublicationProviderError ? error.code : "provider_unavailable";
    // A failed status read never changes the known status or retries a mutation.
    return applyPatch(lease, { errorCode: code });
  }
  if (typeof status !== "string") {
    // Never regress a confirmed inbox delivery to processing on inconsistent reads.
    if (lease.status === "sent_to_tiktok" && status.status === "processing") {
      return lease.errorCode ? applyPatch(lease, { errorCode: null }) : lease;
    }
    return applyPatch(lease, { errorCode: null, ...status });
  }
  if (status === "PUBLISHED") return applyPatch(lease, { status: "published", errorCode: null });
  if (lease.status !== "processing") return lease; // Ambiguous publish: only PUBLISHED can confirm success.
  if (status === "ERROR" || status === "EXPIRED") {
    return applyPatch(lease, { status: "failed", errorCode: "provider_rejected" });
  }
  if (status === "IN_PROGRESS") return lease.errorCode ? applyPatch(lease, { errorCode: null }) : lease;

  // The account can be disconnected while we wait for the status response.
  const publishingConnection = await connectionFor(lease);
  if (!leaseIsFresh(lease)) return latest(lease);
  // FINISHED after a confirmed reservation. Only this CAS winner gets to publish.
  const publishing = await updatePublishJob(lease, { status: "publishing", errorCode: null });
  if (!publishing) return latest(lease);
  let remotePostId: string;
  try {
    remotePostId = await publishInstagram(publishingConnection, providerId);
  } catch (error) {
    return applyPatch(publishing, mutationFailure(error));
  }
  return saveMutationReceipt(publishing, { kind: "publish", containerId: providerId, remotePostId });
}
