import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createPublicationUpload, getPublicationMediaUrl, publicationObjectPath, PUBLICATION_MAX_VIDEO_BYTES,
} from "./media";

const bucket = vi.hoisted(() => ({
  info: vi.fn(), list: vi.fn(), createSignedUrl: vi.fn(), createSignedUploadUrl: vi.fn(),
}));
const from = vi.hoisted(() => vi.fn(() => bucket));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ storage: { from } }) }));

const script = "aaaabbbb-1111-4444-9888-ccccddddeeee";
const upload = "abcd1234-2222-4444-9888-bcdeddddeeee";
const scope = { ownerId: upload, scriptId: script };
const path = `${script}/${upload}.mp4`;
const signedRead = `https://storage.example/storage/v1/object/sign/publication-videos/${path}?token=read`;
const signedUpload = `https://storage.example/storage/v1/object/upload/sign/publication-videos/${path}?token=upload`;

beforeEach(() => {
  vi.clearAllMocks();
  bucket.info.mockResolvedValue({ data: { contentType: "video/mp4", size: 42 }, error: null });
  bucket.list.mockResolvedValue({ data: [], error: null });
  bucket.createSignedUrl.mockResolvedValue({ data: { signedUrl: signedRead }, error: null });
  bucket.createSignedUploadUrl.mockResolvedValue({
    data: { path, token: "upload", signedUrl: signedUpload }, error: null,
  });
});

describe("publication media capabilities", () => {
  it("reconstructs a canonical path and requests an insert-only direct upload capability", async () => {
    expect(publicationObjectPath({ ...scope, scriptId: script.toUpperCase() }, upload.toUpperCase())).toBe(path);
    await expect(createPublicationUpload(scope, upload)).resolves.toEqual({
      path, token: "upload", signedUrl: signedUpload,
    });
    expect(from).toHaveBeenCalledWith("publication-videos");
    expect(bucket.createSignedUploadUrl).toHaveBeenCalledWith(path, { upsert: false });
  });

  it.each(["../video.mp4", "%2e%2e", "https://untrusted.test/video", `${upload}/file.mp4`, `${upload}\n`, [upload]]
    .map((badId) => ({ badId })))(
    "rejects a malicious ID before reaching Storage ($badId)", async ({ badId }) => {
      await expect(createPublicationUpload(scope, badId as string)).rejects.toMatchObject({ code: "invalid_id" });
      await expect(getPublicationMediaUrl({ ...scope, scriptId: badId as string }, upload)).rejects.toMatchObject({ code: "invalid_id" });
      await expect(getPublicationMediaUrl({ ownerId: badId as string, scriptId: null }, upload)).rejects.toMatchObject({ code: "invalid_id" });
      expect(from).not.toHaveBeenCalled();
    },
  );

  it("signs a read only after checking the actual Storage object and accepts exactly 50 MiB", async () => {
    expect(PUBLICATION_MAX_VIDEO_BYTES).toBe(52_428_800);
    bucket.info.mockResolvedValueOnce({ data: { contentType: "video/mp4", size: PUBLICATION_MAX_VIDEO_BYTES } });
    await expect(getPublicationMediaUrl(scope, upload)).resolves.toBe(signedRead);
    expect(bucket.info).toHaveBeenCalledWith(path);
    expect(bucket.createSignedUrl).toHaveBeenCalledWith(path, 5_400);
    expect(bucket.info.mock.invocationCallOrder[0]).toBeLessThan(bucket.createSignedUrl.mock.invocationCallOrder[0]!);
    expect(bucket.list).not.toHaveBeenCalled();
  });

  it.each([
    ["video/mp4", PUBLICATION_MAX_VIDEO_BYTES + 1], ["video/mp4", 0], ["video/mp4", 2.5],
    ["video/mp4", "1234"], ["application/octet-stream", 42], ["video/quicktime", 42],
  ])("does not sign wrong MIME or noncompliant size (%s, %s)", async (contentType, size) => {
    bucket.info.mockResolvedValueOnce({ data: { contentType, size } });
    await expect(getPublicationMediaUrl(scope, upload)).rejects.toMatchObject({ code: "media_invalid" });
    expect(bucket.createSignedUrl).not.toHaveBeenCalled();
  });

  it("fills missing info fields from exact system metadata, not the uploaded custom metadata", async () => {
    const metadata = { mimetype: "video/mp4", size: 54 };
    bucket.info.mockResolvedValue({ data: { metadata } });
    bucket.list.mockResolvedValueOnce({ data: [{ id: "real-id", name: `other-${upload}.mp4`, metadata }] });
    await expect(getPublicationMediaUrl(scope, upload)).rejects.toMatchObject({ code: "media_invalid" });
    expect(bucket.createSignedUrl).not.toHaveBeenCalled();

    bucket.list.mockResolvedValueOnce({ data: [{ id: "real-id", name: `${upload}.mp4`, metadata }] });
    await expect(getPublicationMediaUrl(scope, upload)).resolves.toBe(signedRead);
    expect(bucket.list).toHaveBeenCalledWith(script, { search: `${upload}.mp4`, limit: 2 });
  });

  it("uses a disjoint owner namespace and exact nested-prefix lookup for standalone media", async () => {
    const standalone = { ownerId: script, scriptId: null };
    const prefix = `standalone/${script}`;
    const filename = `${upload}.mp4`;
    const standalonePath = `${prefix}/${filename}`;
    const standaloneRead = signedRead.replace(path, standalonePath);
    const standaloneUpload = signedUpload.replace(path, standalonePath);
    expect(publicationObjectPath(standalone, upload)).toBe(standalonePath);
    expect(publicationObjectPath(standalone, upload)).not.toBe(publicationObjectPath(scope, upload));
    expect(publicationObjectPath({ ...standalone, ownerId: upload }, upload)).not.toBe(standalonePath);
    bucket.createSignedUploadUrl.mockResolvedValueOnce({ data: { token: "upload", signedUrl: standaloneUpload } });
    await expect(createPublicationUpload(standalone, upload)).resolves.toEqual({
      path: standalonePath, token: "upload", signedUrl: standaloneUpload,
    });
    expect(bucket.createSignedUploadUrl).toHaveBeenCalledExactlyOnceWith(standalonePath, { upsert: false });
    bucket.info.mockResolvedValueOnce({ data: {} });
    bucket.list.mockResolvedValueOnce({ data: [{ id: "real-id", name: filename, metadata: { size: 54, mimetype: "video/mp4" } }] });
    bucket.createSignedUrl.mockResolvedValueOnce({ data: { signedUrl: standaloneRead } });
    await expect(getPublicationMediaUrl(standalone, upload)).resolves.toBe(standaloneRead);
    expect(bucket.info).toHaveBeenCalledExactlyOnceWith(standalonePath);
    expect(bucket.list).toHaveBeenCalledExactlyOnceWith(prefix, { search: filename, limit: 2 });
    expect(bucket.createSignedUrl).toHaveBeenCalledExactlyOnceWith(standalonePath, 5400);
  });

  it("does not attempt to sign missing or inaccessible objects and does not expose Storage errors", async () => {
    bucket.info.mockResolvedValueOnce({ data: null, error: { status: 400, statusCode: "404" } })
      .mockResolvedValueOnce({ data: null, error: { status: 503, message: signedRead } });
    await expect(getPublicationMediaUrl(scope, upload)).rejects.toThrow("media_missing");
    await expect(getPublicationMediaUrl(scope, upload)).rejects.toThrow(/^storage_unavailable$/);
    expect(bucket.list).not.toHaveBeenCalled();
    expect(bucket.createSignedUrl).not.toHaveBeenCalled();
  });
});
