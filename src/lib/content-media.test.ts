import { describe, expect, it } from "vitest";
import { getContentKind, getContentPreviewImageUrls, isInstagramReelEligibleForTranscript } from "@/lib/content-media";

describe("content media helpers", () => {
  it("detecta reels de instagram con media", () => {
    expect(
      isInstagramReelEligibleForTranscript({
        platform: "instagram",
        mediaUrl: "https://example.com/reel.mp4",
        rawPayload: { media_product_type: "REELS", media_type: "VIDEO" },
      }),
    ).toBe(true);
  });

  it("excluye carruseles, stories, tiktok y reels sin media", () => {
    expect(
      isInstagramReelEligibleForTranscript({
        platform: "instagram",
        mediaUrl: null,
        rawPayload: { media_product_type: "REELS", media_type: "VIDEO" },
      }),
    ).toBe(false);
    expect(
      isInstagramReelEligibleForTranscript({
        platform: "instagram",
        mediaUrl: "https://example.com/story.mp4",
        rawPayload: { media_product_type: "STORY", media_type: "VIDEO" },
      }),
    ).toBe(false);
    expect(
      isInstagramReelEligibleForTranscript({
        platform: "instagram",
        mediaUrl: "https://example.com/carousel.mp4",
        rawPayload: { media_type: "CAROUSEL_ALBUM" },
      }),
    ).toBe(false);
    expect(
      isInstagramReelEligibleForTranscript({
        platform: "tiktok",
        mediaUrl: "https://example.com/tiktok.mp4",
        rawPayload: {},
      }),
    ).toBe(false);
  });

  it("clasifica los photo posts de TikTok como carruseles", () => {
    expect(getContentKind("tiktok", { media_type: 2 })).toBe("Carrusel");
    expect(getContentKind("tiktok", { media_type: "IMAGE_POST" })).toBe("Carrusel");
    expect(getContentKind("tiktok", { media_type: 1 })).toBe("Video");
  });

  it("prefiere thumbnails y solo usa media URLs que pueden ser imágenes", () => {
    expect(getContentPreviewImageUrls({
      id: "image-post",
      platform: "instagram",
      mediaUrl: "https://example.com/post.jpg",
      thumbnailUrl: "https://example.com/thumb.jpg",
      permalink: null,
      rawPayload: { media_type: "IMAGE" },
    })).toEqual(["https://example.com/thumb.jpg", "https://example.com/post.jpg"]);

    expect(getContentPreviewImageUrls({
      id: "video-post",
      platform: "instagram",
      mediaUrl: "https://example.com/reel.mp4",
      thumbnailUrl: "https://example.com/thumb.jpg",
      permalink: null,
      rawPayload: { media_type: "VIDEO" },
    })).toEqual(["https://example.com/thumb.jpg"]);
  });

  it("conserva portada y variantes del padre antes de los hijos sin duplicados ni videos", () => {
    expect(getContentPreviewImageUrls({
      id: "carousel",
      platform: "instagram",
      mediaUrl: "https://example.com/parent.jpg?sig=1",
      thumbnailUrl: "https://example.com/cover.jpg",
      permalink: null,
      rawPayload: {
        media_type: "CAROUSEL_ALBUM",
        thumbnail_url: "https://example.com/native-cover.jpg",
        media_url: "https://example.com/native-parent.jpg",
        children: { data: [
          { media_type: "IMAGE", thumbnail_url: "https://example.com/cover.jpg", media_url: "https://example.com/child.jpg" },
          { media_type: "VIDEO", thumbnail_url: "https://example.com/child-video.jpg", media_url: "https://example.com/child-video.mp4" },
        ] },
      },
    })).toEqual([
      "https://example.com/cover.jpg",
      "https://example.com/native-cover.jpg",
      "https://example.com/parent.jpg?sig=1",
      "https://example.com/native-parent.jpg",
      "https://example.com/child.jpg",
      "https://example.com/child-video.jpg",
    ]);
  });

  it("usa portadas persistidas de TikTok y variantes de YouTube en orden canónico", () => {
    expect(getContentPreviewImageUrls({
      id: "tiktok", platform: "tiktok", mediaUrl: "https://example.com/video.mp4",
      thumbnailUrl: "https://example.com/normal.jpg", permalink: null,
      rawPayload: { cover_image_url: "https://example.com/native.jpg" },
    })).toEqual(["https://example.com/normal.jpg", "https://example.com/native.jpg"]);
    expect(getContentPreviewImageUrls({
      id: "youtube", platform: "youtube", mediaUrl: null,
      thumbnailUrl: "https://example.com/high.jpg", permalink: null,
      rawPayload: { snippet: { thumbnails: {
        default: { url: "https://example.com/default.jpg" },
        high: { url: "https://example.com/high.jpg" },
        maxres: { url: "https://example.com/max.jpg" },
        medium: { url: "https://example.com/medium.jpg" },
      } } },
    })).toEqual([
      "https://example.com/high.jpg", "https://example.com/max.jpg",
      "https://example.com/medium.jpg", "https://example.com/default.jpg",
    ]);
  });

  it("descarta URLs de video incluso en thumbnails y mantiene alternativas nativas", () => {
    expect(getContentPreviewImageUrls({
      id: "video", platform: "instagram", mediaUrl: "https://example.com/video.mp4",
      thumbnailUrl: "https://example.com/not-image.mp4?token=x", permalink: null,
      rawPayload: { media_type: "VIDEO", thumbnail_url: "https://example.com/native.jpg", media_url: "https://example.com/video" },
    })).toEqual(["https://example.com/native.jpg"]);
    expect(getContentPreviewImageUrls({
      id: "image", platform: "instagram", mediaUrl: "https://example.com/image.jpg",
      thumbnailUrl: null, permalink: null,
      rawPayload: { media_url: "https://example.com/not-image.mp4" },
    })).toEqual(["https://example.com/image.jpg"]);
  });

  it("excluye el video opaco de un hijo cuando se normalizó como portada", () => {
    const video = "https://cdn.example.com/opaque?signature=a%2Fb";
    const image = "https://cdn.example.com/image?signature=c%2Fd";
    expect(getContentPreviewImageUrls({
      id: "carousel", platform: "instagram", mediaUrl: video,
      thumbnailUrl: video, permalink: null,
      rawPayload: {
        media_type: "CAROUSEL_ALBUM",
        children: { data: [
          { media_type: "VIDEO", media_url: video, thumbnail_url: image },
        ] },
      },
    })).toEqual([image]);
  });
});
