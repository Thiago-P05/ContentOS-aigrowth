import { describe, expect, it } from "vitest";
import { hasPublishingScope } from "@/lib/oauth";
import { PUBLISH_JOB_ERROR_CODES } from "@/lib/social-publishing/types";
import {
  PUBLICATION_MAX_CAPTION_CHARACTERS,
  PUBLICATION_MAX_VIDEO_BYTES,
  PUBLICATION_SCOPES,
  accountBlockMessage,
  accountLabel,
  blockingJob,
  canManualRefresh,
  checkCaption,
  checkVideoFile,
  countCaptionCharacters,
  deliveredJob,
  describeJob,
  formatVideoSize,
  hasMp4Signature,
  hasPublicationScope,
  isSafeSignedUploadUrl,
  jobErrorMessage,
  listPublicationAccounts,
  parsePublicationJob,
  parsePublicationJobResponse,
  parsePublicationJobs,
  parseUploadResponse,
  shouldAutoRefresh,
  type PublicationAccountSource,
  type PublicationJob,
} from "./script-publication-model";

const UPLOAD_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const stamp = "2026-11-23T10:00:00.000Z";

function job(overrides: Partial<PublicationJob> = {}): PublicationJob {
  return {
    id: "job-1", connectionId: "ig-pub", platform: "instagram", caption: "Hola", status: "processing",
    remotePostId: null, errorCode: null, updatedAt: stamp, createdAt: stamp, version: 2, ...overrides,
  };
}

function account(overrides: Partial<PublicationAccountSource> = {}): PublicationAccountSource {
  return { id: "ig-pub", platform: "instagram", accountUsername: "marca_ig", displayName: "Marca", status: "active", scopes: [PUBLICATION_SCOPES.instagram], ...overrides };
}

describe("publishing scopes (browser-safe copy of the OAuth contract)", () => {
  it("matches hasPublishingScope exactly for every platform and near-miss scope", () => {
    const candidates = [
      [], ["instagram_business_basic", "instagram_business_manage_insights"], ["instagram_business_content_publish"],
      ["video.upload"], ["video.publish"], ["video.list", "user.info.basic"], ["video.upload", "video.list"],
      ["instagram_business_content_publish_extra"], ["VIDEO.UPLOAD"],
    ];
    for (const platform of ["instagram", "tiktok", "youtube"] as const) {
      for (const scopes of candidates) {
        expect(hasPublicationScope(platform, scopes), `${platform} ${scopes.join()}`).toBe(hasPublishingScope(platform, scopes));
      }
    }
  });

  it("uses the literal scopes of the contract", () => {
    expect(PUBLICATION_SCOPES).toEqual({ instagram: "instagram_business_content_publish", tiktok: "video.upload" });
    expect(hasPublicationScope("tiktok", ["video.publish"])).toBe(false);
  });
});

describe("video validation", () => {
  const mp4 = { name: "clip.mp4", type: "video/mp4" };

  it("accepts up to exactly 50 MiB and rejects one byte more, empty files and non-MP4", () => {
    expect(PUBLICATION_MAX_VIDEO_BYTES).toBe(50 * 1024 * 1024);
    expect(checkVideoFile({ ...mp4, size: PUBLICATION_MAX_VIDEO_BYTES })).toBeNull();
    expect(checkVideoFile({ ...mp4, size: PUBLICATION_MAX_VIDEO_BYTES + 1 })).toBe("too_large");
    expect(checkVideoFile({ ...mp4, size: 0 })).toBe("empty");
    expect(checkVideoFile({ name: "clip.mov", type: "video/quicktime", size: 10 })).toBe("not_mp4");
    expect(checkVideoFile({ name: "clip.mp4", type: "video/webm", size: 10 })).toBe("not_mp4");
  });

  it("tolerates an unknown MIME type only when the extension is .mp4", () => {
    expect(checkVideoFile({ name: "CLIP.MP4", type: "", size: 10 })).toBeNull();
    expect(checkVideoFile({ name: "clip.avi", type: "", size: 10 })).toBe("not_mp4");
  });

  it("recognises the ftyp box of an MP4", () => {
    expect(hasMp4Signature(Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]))).toBe(true);
    expect(hasMp4Signature(Uint8Array.from([0, 0, 0, 24, 0x6d, 0x6f, 0x6f, 0x76]))).toBe(false);
    expect(hasMp4Signature(new Uint8Array(3))).toBe(false);
  });

  it("formats sizes in Spanish", () => {
    expect(formatVideoSize(512)).toBe("1 KB");
    expect(formatVideoSize(1.5 * 1024 * 1024)).toBe("1,5 MB");
  });
});

describe("caption validation", () => {
  it("counts code points like the server, so an emoji is one character", () => {
    expect(countCaptionCharacters("a😀b")).toBe(3);
    expect(checkCaption("😀".repeat(PUBLICATION_MAX_CAPTION_CHARACTERS))).toBeNull();
    expect(checkCaption("😀".repeat(PUBLICATION_MAX_CAPTION_CHARACTERS + 1))).toBe("too_long");
  });

  it("allows exactly 2200 characters, an empty text, and rejects NUL and lone surrogates", () => {
    expect(PUBLICATION_MAX_CAPTION_CHARACTERS).toBe(2200);
    expect(checkCaption("a".repeat(2200))).toBeNull();
    expect(checkCaption("a".repeat(2201))).toBe("too_long");
    expect(checkCaption("")).toBeNull();
    expect(checkCaption("a\0b")).toBe("invalid_characters");
    expect(checkCaption("a\uD800b")).toBe("invalid_characters");
  });
});

describe("server payload parsing fails closed", () => {
  it("accepts a well-formed job and rejects any malformed field", () => {
    expect(parsePublicationJob(job())).toEqual(job());
    for (const bad of [
      null, [], "x", { ...job(), id: "" }, { ...job(), platform: "youtube" }, { ...job(), status: "done" }, { ...job(), caption: 1 },
      { ...job(), updatedAt: "ayer" }, { ...job(), errorCode: 3 }, { ...job(), remotePostId: 3 }, { ...job(), connectionId: undefined },
    ]) {
      expect(parsePublicationJob(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("requires a nonnegative safe integer version on every job snapshot", () => {
    expect(parsePublicationJob(job({ version: 0 }))?.version).toBe(0);
    expect(parsePublicationJob(job({ version: Number.MAX_SAFE_INTEGER }))?.version).toBe(Number.MAX_SAFE_INTEGER);
    for (const version of [undefined, null, "2", -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      const invalid = { ...job(), version };
      expect(parsePublicationJobResponse({ job: invalid })).toBeNull();
      expect(parsePublicationJobs({ jobs: [job(), invalid], tiktokTransferEnabled: true })).toBeNull();
    }
  });

  it("requires a boolean tiktokTransferEnabled and drops the whole list if one job is invalid", () => {
    const older = job({ id: "old", createdAt: "2026-11-01T10:00:00.000Z" });
    const newer = job({ id: "new", createdAt: "2026-11-20T10:00:00.000Z" });
    expect(parsePublicationJobs({ jobs: [older, newer], tiktokTransferEnabled: false })?.jobs.map((item) => item.id)).toEqual(["new", "old"]);
    expect(parsePublicationJobs({ jobs: [], tiktokTransferEnabled: true })).toEqual({ jobs: [], tiktokTransferEnabled: true });
    expect(parsePublicationJobs({ jobs: [] })).toBeNull();
    expect(parsePublicationJobs({ jobs: [older, { id: "x" }], tiktokTransferEnabled: true })).toBeNull();
    expect(parsePublicationJobs({ tiktokTransferEnabled: true })).toBeNull();
  });

  it("unwraps `{ job }` and rejects anything else", () => {
    expect(parsePublicationJobResponse({ job: job() })?.id).toBe("job-1");
    expect(parsePublicationJobResponse({ job: { id: "x" } })).toBeNull();
    expect(parsePublicationJobResponse(job())).toBeNull();
  });

  it("only trusts https signed URLs (or loopback http for development) without credentials", () => {
    expect(isSafeSignedUploadUrl("https://project.supabase.co/storage/v1/object/upload/sign/b/p?token=t")).toBe(true);
    expect(isSafeSignedUploadUrl("http://127.0.0.1:54321/storage/x?token=t")).toBe(true);
    expect(isSafeSignedUploadUrl("http://localhost:3000/x")).toBe(true);
    expect(isSafeSignedUploadUrl("http://project.supabase.co/x")).toBe(false);
    expect(isSafeSignedUploadUrl("https://user:pw@project.supabase.co/x")).toBe(false);
    expect(isSafeSignedUploadUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeSignedUploadUrl("/relative")).toBe(false);
    expect(isSafeSignedUploadUrl(undefined)).toBe(false);
  });

  it("requires a UUID uploadId and a safe URL in the upload response", () => {
    const url = "https://project.supabase.co/storage/v1/object/upload/sign/b/p?token=t";
    expect(parseUploadResponse({ uploadId: UPLOAD_ID, signedUrl: url })).toEqual({ uploadId: UPLOAD_ID, signedUrl: url });
    expect(parseUploadResponse({ uploadId: "no-uuid", signedUrl: url })).toBeNull();
    expect(parseUploadResponse({ uploadId: UPLOAD_ID, signedUrl: "http://evil.example/x" })).toBeNull();
    expect(parseUploadResponse({ uploadId: UPLOAD_ID })).toBeNull();
  });
});

describe("accounts", () => {
  it("labels with @username, falling back to the display name", () => {
    expect(accountLabel({ platform: "instagram", accountUsername: "@@marca", displayName: null })).toBe("@marca");
    expect(accountLabel({ platform: "tiktok", accountUsername: null, displayName: "Marca TT" })).toBe("Marca TT");
    expect(accountLabel({ platform: "tiktok", accountUsername: " ", displayName: null })).toBe("Cuenta de TikTok");
  });

  it("lists only active Instagram/TikTok accounts and never preselects anything", () => {
    const accounts = listPublicationAccounts([
      account({ id: "ig-pub" }),
      account({ id: "yt", platform: "youtube", scopes: ["x"] }),
      account({ id: "off", status: "disconnected" }),
      account({ id: "tt-up", platform: "tiktok", accountUsername: "marca_tt", scopes: [PUBLICATION_SCOPES.tiktok] }),
    ], { tiktokTransferEnabled: true });
    expect(accounts.map((item) => item.id).sort()).toEqual(["ig-pub", "tt-up"]);
    expect(accounts.every((item) => item.block === null)).toBe(true);
  });

  it("separates a missing permission (the account) from missing configuration (the server)", () => {
    const sources = [
      account({ id: "ig-read", scopes: ["instagram_business_basic"] }),
      account({ id: "tt-read", platform: "tiktok", scopes: ["video.list"] }),
      account({ id: "tt-up", platform: "tiktok", scopes: ["video.upload"] }),
    ];
    const blocks = (tiktokTransferEnabled: boolean | null) =>
      Object.fromEntries(listPublicationAccounts(sources, { tiktokTransferEnabled }).map((item) => [item.id, item.block]));
    expect(blocks(true)).toEqual({ "ig-read": "missing_scope", "tt-read": "missing_scope", "tt-up": null });
    expect(blocks(false)).toEqual({ "ig-read": "missing_scope", "tt-read": "missing_scope", "tt-up": "transfer_disabled" });
    expect(blocks(null)["tt-up"]).toBe("transfer_unknown");
  });

  it("does not block Instagram because of the TikTok transfer flag", () => {
    const [ig] = listPublicationAccounts([account()], { tiktokTransferEnabled: false });
    expect(ig.block).toBeNull();
  });

  it("puts the accounts targeted by the script first", () => {
    const accounts = listPublicationAccounts(
      [account({ id: "a", accountUsername: "a" }), account({ id: "b", accountUsername: "b" })],
      { tiktokTransferEnabled: true, targetConnectionIds: ["b"] },
    );
    expect(accounts.map((item) => item.id)).toEqual(["b", "a"]);
  });

  it("explains each block in plain Spanish", () => {
    expect(accountBlockMessage({ platform: "instagram", block: "missing_scope" })).toMatch(/no autorizó la publicación de Reels/);
    expect(accountBlockMessage({ platform: "tiktok", block: "missing_scope" })).toMatch(/no autorizó el envío de videos a TikTok/);
    expect(accountBlockMessage({ platform: "tiktok", block: "transfer_disabled" })).toMatch(/no está habilitado en este entorno/);
    expect(accountBlockMessage({ platform: "tiktok", block: "transfer_unknown" })).toMatch(/Verificando/);
    expect(accountBlockMessage({ platform: "tiktok", block: "transfer_unknown" }, true)).toMatch(/No pudimos verificar/);
    expect(accountBlockMessage({ platform: "tiktok", block: null })).toBeNull();
  });
});

describe("jobs", () => {
  it("auto-refreshes only while the provider still advances on its own", () => {
    expect((["starting", "processing", "publishing"] as const).every((status) => shouldAutoRefresh({ status }))).toBe(true);
    expect((["sent_to_tiktok", "published", "failed", "uncertain"] as const).some((status) => shouldAutoRefresh({ status }))).toBe(false);
    expect(canManualRefresh({ status: "published" })).toBe(false);
    expect(canManualRefresh({ status: "failed" })).toBe(false);
    expect(canManualRefresh({ status: "uncertain" })).toBe(true);
    expect(canManualRefresh({ status: "sent_to_tiktok" })).toBe(true);
  });

  it("blocks a new publication on an account that is in flight or unconfirmed, but not on finished ones", () => {
    for (const status of ["starting", "processing", "publishing", "uncertain"] as const) {
      expect(blockingJob([job({ status })], "ig-pub")?.status, status).toBe(status);
    }
    for (const status of ["published", "failed", "sent_to_tiktok"] as const) expect(blockingJob([job({ status })], "ig-pub"), status).toBeNull();
    expect(blockingJob([job({ status: "processing" })], "other")).toBeNull();
    expect(deliveredJob([job({ status: "published" })], "ig-pub")?.status).toBe("published");
    expect(deliveredJob([job({ status: "sent_to_tiktok", platform: "tiktok" })], "ig-pub")?.status).toBe("sent_to_tiktok");
    expect(deliveredJob([job({ status: "failed" })], "ig-pub")).toBeNull();
  });

  it("calls a TikTok inbox delivery «Enviado a TikTok», never «Publicado»", () => {
    const sent = describeJob({ platform: "tiktok", status: "sent_to_tiktok", errorCode: null });
    expect(sent.label).toBe("Enviado a TikTok");
    expect(sent.label).not.toMatch(/Publicado/);
    expect(sent.description).toMatch(/app de TikTok/);
    expect(sent.description).toMatch(/no publica en TikTok/);
    expect(describeJob({ platform: "instagram", status: "published", errorCode: null }).label).toBe("Publicado");
  });

  it("keeps the label of every status specific and marks the in-flight ones as busy", () => {
    const statuses = ["starting", "processing", "publishing", "sent_to_tiktok", "published", "failed", "uncertain"] as const;
    const labels = statuses.map((status) => describeJob({ platform: "instagram", status, errorCode: null }).label);
    expect(new Set(labels).size).toBe(statuses.length);
    expect(statuses.filter((status) => describeJob({ platform: "instagram", status, errorCode: null }).busy)).toEqual(["starting", "processing", "publishing"]);
  });

  it("warns that Instagram needs the panel (a status refresh) to finish processing", () => {
    expect(describeJob({ platform: "instagram", status: "processing", errorCode: null }).description).toMatch(/mantené esta ventana abierta|volvé a abrirla/);
  });

  it("never tells the person to upload again after an uncertain result, but allows it after a definitive failure", () => {
    for (const platform of ["instagram", "tiktok"] as const) {
      const uncertain = describeJob({ platform, status: "uncertain", errorCode: "provider_result_unknown" });
      expect(uncertain.description).not.toMatch(/cargando el video|cargá|subí/i);
      expect(uncertain.description).toMatch(/revis/i);
    }
    expect(describeJob({ platform: "instagram", status: "failed", errorCode: "provider_rejected" }).description).toMatch(/cargando el video de nuevo/);
  });

  it("has a specific message for every error code the server can return", () => {
    const messages = PUBLISH_JOB_ERROR_CODES.map((code) => jobErrorMessage(code, "instagram"));
    expect(messages.every((message) => message && message !== "Ocurrió un error inesperado.")).toBe(true);
    expect(new Set(messages).size).toBe(PUBLISH_JOB_ERROR_CODES.length);
    expect(jobErrorMessage(null, "tiktok")).toBeNull();
    expect(jobErrorMessage("algo_nuevo", "tiktok")).toBe("Ocurrió un error inesperado.");
    expect(jobErrorMessage("provider_rejected", "tiktok")).toMatch(/TikTok/);
  });

  it("surfaces a transient provider problem on a job that is still in progress", () => {
    const presentation = describeJob({ platform: "instagram", status: "processing", errorCode: "provider_unavailable" });
    expect(presentation.problem).toMatch(/Instagram no respondió/);
    expect(describeJob({ platform: "instagram", status: "failed", errorCode: "provider_rejected" }).problem).toBeNull();
  });
});
