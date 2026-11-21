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
      rawPayload: { media_type: "IMAGE" },
    })).toEqual(["https://example.com/thumb.jpg", "https://example.com/post.jpg"]);

    expect(getContentPreviewImageUrls({
      id: "video-post",
      platform: "instagram",
      mediaUrl: "https://example.com/reel.mp4",
      thumbnailUrl: "https://example.com/thumb.jpg",
      rawPayload: { media_type: "VIDEO" },
    })).toEqual(["https://example.com/thumb.jpg"]);
  });

  it("conserva la portada de un carrusel y las alternativas de sus hijos", () => {
    expect(getContentPreviewImageUrls({
      id: "carousel",
      platform: "instagram",
      mediaUrl: "https://example.com/cover.jpg",
      thumbnailUrl: "https://example.com/cover.jpg",
      rawPayload: {
        media_type: "CAROUSEL_ALBUM",
        thumbnail_url: "https://example.com/parent.jpg",
        permalink: "https://www.instagram.com/p/carousel/",
        children: { data: [
          { id: "missing", media_type: "IMAGE" },
          { id: "video", media_type: "VIDEO", media_url: "https://example.com/opaque-video" },
          { id: "image", media_type: "IMAGE", media_url: "https://example.com/child.jpg" },
        ] },
      },
    })).toEqual([
      "https://example.com/cover.jpg",
      "https://example.com/parent.jpg",
      "https://example.com/child.jpg",
    ]);
  });

  it("prueba el thumbnail nativo del reel si el normalizado falla y nunca usa el video como imagen", () => {
    const reel = {
      id: "reel",
      platform: "instagram" as const,
      mediaUrl: "https://example.com/opaque-video",
      rawPayload: {
        media_product_type: "REELS",
        media_url: "https://example.com/another-opaque-video",
        thumbnail_url: "https://example.com/raw-cover.jpg?sig=a%2Bb",
      },
    };

    expect(getContentPreviewImageUrls({
      ...reel,
      thumbnailUrl: "https://example.com/normalized-cover.jpg",
    })).toEqual([
      "https://example.com/normalized-cover.jpg",
      "https://example.com/raw-cover.jpg?sig=a%2Bb",
    ]);
    expect(getContentPreviewImageUrls({
      ...reel,
      thumbnailUrl: reel.mediaUrl,
    })).toEqual(["https://example.com/raw-cover.jpg?sig=a%2Bb"]);
  });

  it("evita que el video de un hijo seleccionado como portada se intente cargar como imagen", () => {
    const videoUrl = "https://example.com/opaque-video";
    expect(getContentPreviewImageUrls({
      id: "carousel-video",
      platform: "instagram",
      mediaUrl: videoUrl,
      thumbnailUrl: videoUrl,
      rawPayload: {
        media_type: "CAROUSEL_ALBUM",
        children: { data: [
          { media_type: "VIDEO", media_url: videoUrl, thumbnail_url: "https://example.com/child.jpg" },
        ] },
      },
    })).toEqual(["https://example.com/child.jpg"]);
  });

  it("omite fuentes inválidas, previews de video y duplicados al buscar imágenes de Instagram", () => {
    expect(getContentPreviewImageUrls({
      id: "unusable",
      platform: "instagram",
      mediaUrl: "https://example.com/video.MP4#t=0",
      thumbnailUrl: "   ",
      rawPayload: {
        media_type: "CAROUSEL_ALBUM",
        permalink: "https://www.instagram.com/p/unusable/",
        thumbnail_url: "data:image/svg+xml,not-an-upstream-image",
        media_url: "not-a-url",
        children: { data: [
          { thumbnail_url: "https://example.com/ok.jpg" },
          { media_url: " https://example.com/ok.jpg " },
        ] },
      },
    })).toEqual(["https://example.com/ok.jpg"]);
  });
});
