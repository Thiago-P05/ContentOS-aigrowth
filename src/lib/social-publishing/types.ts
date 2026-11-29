export type PublicationPlatform = "instagram" | "tiktok";

export type PublishJobStatus =
  | "starting"
  | "processing"
  | "publishing"
  | "sent_to_tiktok"
  | "published"
  | "failed"
  | "uncertain";

export const PUBLICATION_MAX_CAPTION_CHARACTERS = 2200;
export const PUBLICATION_MAX_VIDEO_BYTES = 50 * 1024 * 1024;

export const PUBLISH_JOB_ERROR_CODES = [
  "publication_failed",
  "media_missing",
  "media_invalid",
  "connection_unavailable",
  "provider_rejected",
  "provider_unavailable",
  "provider_rate_limited",
  "provider_timeout",
  "provider_result_unknown",
] as const;

export type PublishJobErrorCode = (typeof PUBLISH_JOB_ERROR_CODES)[number];

export type PublicationScope = {
  ownerId: string;
  scriptId: string | null;
};

export type ReservePublishJobInput = PublicationScope & {
  connectionId: string;
  uploadId: string;
  platform: PublicationPlatform;
  caption: string;
};

export type PublishJob = ReservePublishJobInput & {
  id: string;
  status: PublishJobStatus;
  providerId: string | null;
  remotePostId: string | null;
  errorCode: PublishJobErrorCode | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type PublishJobPatch = Partial<Pick<
  PublishJob, "status" | "providerId" | "remotePostId" | "errorCode"
>>;
