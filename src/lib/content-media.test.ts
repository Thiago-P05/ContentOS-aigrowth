import { describe, expect, it } from "vitest";
import {
  getContentKind,
  getContentKindCriterion,
  getContentKindLabel,
  getContentPreviewImageUrls,
  getTranscriptionMediaUrl,
  getYouTubeDurationCategory,
  getYouTubeDurationCategoryLabel,
  isContentEligibleForAIBackfill,
  isContentItemHiddenFromCatalog,
  isAutomaticTranscriptionEligible,
  isInstagramReelEligibleForTranscript,
  isVideoEligibleForTranscript,
  YOUTUBE_CHANNEL_TOTALS_NOTE,
  YOUTUBE_DURATION_CRITERION,
} from "@/lib/content-media";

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

describe("YouTube visibility and operational duration", () => {
  const youtube = (overrides: {
    rawPayload?: Record<string, unknown>;
    durationSeconds?: number | null;
    status?: string;
    mediaUrl?: string | null;
  } = {}) => ({
    platform: "youtube" as const,
    mediaUrl: overrides.mediaUrl === undefined ? "https://media.example/vid-1.mp4" : overrides.mediaUrl,
    rawPayload: overrides.rawPayload ?? { status: { privacyStatus: "public" } },
    durationSeconds: overrides.durationSeconds === undefined ? 300 : overrides.durationSeconds,
    permalink: "https://www.youtube.com/watch?v=vid-1",
    externalId: "vid-1",
    status: overrides.status ?? "published",
  });

  it("mantiene elegibilidad manual con permalink publico y auto-transcribe solo YouTube publico de hasta 5 minutos", () => {
    expect(isVideoEligibleForTranscript(youtube())).toBe(true);
    expect(isVideoEligibleForTranscript(youtube({ mediaUrl: null }))).toBe(true);
    expect(isVideoEligibleForTranscript(youtube({ status: "excluded" }))).toBe(false);

    expect(isAutomaticTranscriptionEligible(youtube())).toBe(true);
    expect(isAutomaticTranscriptionEligible(youtube({ durationSeconds: 300 }))).toBe(true);
    expect(isAutomaticTranscriptionEligible(youtube({ durationSeconds: 301 }))).toBe(false);
    // La transcripcion manual de videos largos no cambia.
    expect(isVideoEligibleForTranscript(youtube({ durationSeconds: 3600, mediaUrl: null }))).toBe(true);
    expect(isAutomaticTranscriptionEligible(youtube({ durationSeconds: null }))).toBe(false);
    expect(isAutomaticTranscriptionEligible(youtube({ durationSeconds: 0 }))).toBe(false);
    expect(isAutomaticTranscriptionEligible(youtube({ mediaUrl: null }))).toBe(true);

    expect(isAutomaticTranscriptionEligible(youtube({ rawPayload: { status: { privacyStatus: "private" } } }))).toBe(false);
    expect(isAutomaticTranscriptionEligible(youtube({ rawPayload: { status: { privacyStatus: "unlisted" } } }))).toBe(false);
    expect(isAutomaticTranscriptionEligible(youtube({ rawPayload: {} }))).toBe(false);
    expect(isAutomaticTranscriptionEligible(youtube({ status: "excluded" }))).toBe(false);
  });

  it("lee duracion ISO del raw payload si falta durationSeconds", () => {
    expect(isAutomaticTranscriptionEligible(youtube({
      durationSeconds: null,
      rawPayload: { status: { privacyStatus: "public" }, contentDetails: { duration: "PT4M59S" } },
    }))).toBe(true);
    expect(isAutomaticTranscriptionEligible(youtube({
      durationSeconds: null,
      rawPayload: { status: { privacyStatus: "public" }, contentDetails: { duration: "PT5M1S" } },
    }))).toBe(false);
    expect(isAutomaticTranscriptionEligible(youtube({
      durationSeconds: null,
      rawPayload: { status: { privacyStatus: "public" } },
    }))).toBe(false);
  });

  it("clasifica Short/Video por duracion como criterio operativo, no oficial", () => {
    expect(getYouTubeDurationCategory(300)).toBe("short");
    expect(getYouTubeDurationCategory(300.1)).toBe("video");
    expect(getYouTubeDurationCategory(null)).toBe("unknown");
    expect(getYouTubeDurationCategory(Number.NaN)).toBe("unknown");
    expect(getYouTubeDurationCategoryLabel("short")).toBe("Short");
    expect(getYouTubeDurationCategoryLabel("video")).toBe("Video");
    expect(getYouTubeDurationCategoryLabel("unknown")).toBe("Video");
    expect(getContentKindLabel(youtube({ durationSeconds: 300 }))).toBe("Short");
    expect(getContentKindLabel(youtube({ durationSeconds: 301 }))).toBe("Video");
    expect(getContentKindLabel({
      platform: "youtube",
      rawPayload: { contentDetails: { duration: "PT1H2M3S" } },
    })).toBe("Video");
    expect(getContentKindCriterion(youtube({ durationSeconds: 300 }))).toBe(YOUTUBE_DURATION_CRITERION);
    expect(getContentKindCriterion(youtube({ durationSeconds: 301 }))).toBe(YOUTUBE_DURATION_CRITERION);
    expect(getContentKindCriterion(youtube({ durationSeconds: null, rawPayload: {} }))).toMatch(/^Falta la duración/);
    expect(getContentKindCriterion(youtube({ durationSeconds: null, rawPayload: {} }))).toContain(YOUTUBE_DURATION_CRITERION);
    expect(YOUTUBE_DURATION_CRITERION).toContain("5 min");
    expect(YOUTUBE_DURATION_CRITERION).toContain("No es la clasificación oficial de YouTube");
    expect(YOUTUBE_CHANNEL_TOTALS_NOTE).toContain("totales diarios son solo de videos públicos");
    expect(YOUTUBE_CHANNEL_TOTALS_NOTE).toContain("suscriptores, incluidos los ganados y perdidos, son de todo el canal");
    expect(getContentKindCriterion({ platform: "instagram", rawPayload: {} })).toBeNull();
  });

  it("oculta privados, no listados y excluidos del catalogo sin afectar otras plataformas", () => {
    expect(isContentItemHiddenFromCatalog(youtube())).toBe(false);
    expect(isContentItemHiddenFromCatalog(youtube({ rawPayload: { status: { privacyStatus: "private" } } }))).toBe(true);
    expect(isContentItemHiddenFromCatalog(youtube({ rawPayload: { status: { privacyStatus: "unlisted" } } }))).toBe(true);
    expect(isContentItemHiddenFromCatalog(youtube({ rawPayload: {} }))).toBe(true);
    expect(isContentItemHiddenFromCatalog(youtube({ status: "excluded" }))).toBe(true);
    expect(isContentItemHiddenFromCatalog({
      platform: "instagram",
      rawPayload: { status: { privacyStatus: "private" } },
      status: "excluded",
    })).toBe(false);
  });

  it("mantiene elegibilidad IG/TikTok y excluye YouTube oculto del backfill IA", () => {
    expect(isVideoEligibleForTranscript({
      platform: "instagram",
      mediaUrl: "https://cdn.test/reel.mp4",
      rawPayload: { media_product_type: "REELS" },
    })).toBe(true);
    expect(isVideoEligibleForTranscript({
      platform: "tiktok",
      mediaUrl: "https://cdn.test/tt.mp4",
      rawPayload: {},
    })).toBe(true);
    expect(isVideoEligibleForTranscript({
      platform: "tiktok",
      mediaUrl: null,
      rawPayload: {},
    })).toBe(false);
    expect(getTranscriptionMediaUrl(youtube())).toBe("https://media.example/vid-1.mp4");
    expect(getTranscriptionMediaUrl(youtube({ mediaUrl: null }))).toBeNull();
    expect(isContentEligibleForAIBackfill(youtube({ rawPayload: { status: { privacyStatus: "private" } } }))).toBe(false);
    expect(isContentEligibleForAIBackfill(youtube({ durationSeconds: 900 }))).toBe(true);
  });
});
