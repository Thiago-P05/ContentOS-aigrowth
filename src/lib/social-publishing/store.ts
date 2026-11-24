import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  PUBLISH_JOB_ERROR_CODES,
  type PublicationScope,
  type PublishJob,
  type PublishJobPatch,
  type ReservePublishJobInput,
} from "./types";

const JOB_COLUMNS =
  "id,owner_id,script_id,connection_id,upload_id,platform,caption,status,provider_id,remote_post_id,error_code,version,created_at,updated_at";
const errorCodes = new Set<string>(PUBLISH_JOB_ERROR_CODES);

type JobRow = Pick<PublishJob, "id" | "platform" | "caption" | "status" | "version"> & {
  owner_id: string;
  script_id: PublicationScope["scriptId"];
  connection_id: string;
  upload_id: string;
  provider_id: string | null;
  remote_post_id: string | null;
  error_code: PublishJob["errorCode"];
  created_at: string;
  updated_at: string;
};

function toJob(row: JobRow): PublishJob {
  return {
    id: row.id, ownerId: row.owner_id, scriptId: row.script_id, connectionId: row.connection_id,
    uploadId: row.upload_id, platform: row.platform, caption: row.caption, status: row.status,
    providerId: row.provider_id, remotePostId: row.remote_post_id, errorCode: row.error_code,
    version: row.version, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function jobsTable() {
  return (getSupabaseAdmin() as unknown as SupabaseClient).from("script_publish_jobs");
}

// These are service-role operations. Callers authorize the historical tenant and any
// linked script/connection first. NULL is an exact standalone scope, not a wildcard.
export async function listPublishJobs(ownerId: string, scriptId: PublicationScope["scriptId"]): Promise<PublishJob[]> {
  const owned = jobsTable().select(JOB_COLUMNS).eq("owner_id", ownerId);
  const scoped = scriptId === null ? owned.is("script_id", null) : owned.eq("script_id", scriptId);
  const { data, error } = await scoped
    .order("created_at", { ascending: false }).order("id", { ascending: false })
    .returns<JobRow[]>();
  if (error) throw new Error("Unable to list publication jobs");
  return (data ?? []).map(toJob);
}

export async function getPublishJob(ownerId: string, scriptId: PublicationScope["scriptId"], jobId: string): Promise<PublishJob | null> {
  const owned = jobsTable().select(JOB_COLUMNS).eq("owner_id", ownerId);
  const scoped = scriptId === null ? owned.is("script_id", null) : owned.eq("script_id", scriptId);
  const { data, error } = await scoped.eq("id", jobId)
    .maybeSingle<JobRow>();
  if (error) throw new Error("Unable to read publication job");
  return data ? toJob(data) : null;
}

export async function findPublishJobForUpload(
  ownerId: string, scriptId: PublicationScope["scriptId"], connectionId: string, uploadId: string,
): Promise<PublishJob | null> {
  const owned = jobsTable().select(JOB_COLUMNS).eq("owner_id", ownerId);
  const scoped = scriptId === null ? owned.is("script_id", null) : owned.eq("script_id", scriptId);
  const { data, error } = await scoped
    .eq("connection_id", connectionId).eq("upload_id", uploadId)
    .maybeSingle<JobRow>();
  if (error) throw new Error("Unable to read publication reservation");
  return data ? toJob(data) : null;
}

export async function reservePublishJob(input: ReservePublishJobInput): Promise<{ job: PublishJob; created: boolean }> {
  // NULLS NOT DISTINCT deduplicates standalone reservations on the same triple too.
  // INSERT ... ON CONFLICT DO NOTHING: a replay must not overwrite the first reservation.
  const { data, error } = await jobsTable().upsert({
    owner_id: input.ownerId,
    script_id: input.scriptId,
    connection_id: input.connectionId,
    upload_id: input.uploadId,
    platform: input.platform,
    caption: input.caption,
  }, { onConflict: "script_id,connection_id,upload_id", ignoreDuplicates: true })
    .select(JOB_COLUMNS).maybeSingle<JobRow>();
  if (error) throw new Error("Unable to reserve publication job");
  if (data) return { job: toJob(data), created: true };

  // A separate statement sees the winning transaction after the unique check waits.
  const job = await findPublishJobForUpload(input.ownerId, input.scriptId, input.connectionId, input.uploadId);
  if (!job) throw new Error("Unable to resolve publication reservation");
  return { job, created: false };
}

function providerIdentifier(value: string | null): string | null {
  if (value === null || (typeof value === "string" && /^[A-Za-z0-9_~.-]{1,256}$/.test(value))) return value;
  throw new Error("Invalid publication provider identifier");
}

export type MutationReceipt =
  | { kind: "init"; providerId: string }
  | { kind: "publish"; containerId: string; remotePostId: string };

export async function completePublishReceipt(job: PublishJob, receipt: MutationReceipt): Promise<PublishJob | null> {
  const db = getSupabaseAdmin() as unknown as SupabaseClient;
  const { data, error } = await db.rpc("complete_script_publish_receipt", {
    p_job_id: job.id,
    p_owner_id: job.ownerId,
    p_script_id: job.scriptId,
    p_connection_id: job.connectionId,
    p_upload_id: job.uploadId,
    p_platform: job.platform,
    p_kind: receipt.kind,
    p_container_id: receipt.kind === "publish" ? providerIdentifier(receipt.containerId) : null,
    p_receipt_id: providerIdentifier(receipt.kind === "init" ? receipt.providerId : receipt.remotePostId),
  }).maybeSingle<JobRow>();
  if (error) throw new Error("Unable to complete publication receipt");
  return data ? toJob(data) : null;
}

export async function updatePublishJob(job: PublishJob, patch: PublishJobPatch): Promise<PublishJob | null> {
  const owned = jobsTable().update({
    version: job.version + 1,
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.providerId !== undefined ? { provider_id: providerIdentifier(patch.providerId) } : {}),
    ...(patch.remotePostId !== undefined ? { remote_post_id: providerIdentifier(patch.remotePostId) } : {}),
    ...(patch.errorCode !== undefined ? {
      error_code: patch.errorCode === null || errorCodes.has(patch.errorCode) ? patch.errorCode : "publication_failed",
    } : {}),
  }).eq("owner_id", job.ownerId);
  const scoped = job.scriptId === null ? owned.is("script_id", null) : owned.eq("script_id", job.scriptId);
  const { data, error } = await scoped.eq("id", job.id).eq("version", job.version)
    .select(JOB_COLUMNS).maybeSingle<JobRow>();
  if (error) throw new Error("Unable to update publication job");
  return data ? toJob(data) : null;
}
