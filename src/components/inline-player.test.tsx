import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { getPlayback, getTikTokLink } from "@/lib/video-player";
import { InlinePlayer, LibraryPlayButton } from "./inline-player";

const tiktok = { platform: "tiktok" as const, externalId: "6718335390845095173", mediaUrl: null, rawPayload: {} };
it("offers a clean TikTok URL or a validated player link without trusting unrelated URLs", () => {
  const link = "https://www.tiktok.com/@creator/video/" + tiktok.externalId;
  expect(getTikTokLink({ ...tiktok, permalink: link + "?tracking=1" })).toBe(link);
  expect(getTikTokLink({ ...tiktok, permalink: "https://evil.example/" })).toBe("https://www.tiktok.com/player/v1/" + tiktok.externalId);
  expect(getTikTokLink({ ...tiktok, externalId: "../bad" })).toBeNull();
});
it("embeds TikTok in detail and defers the library iframe until requested", () => {
  const source = getPlayback(tiktok)!;
  const html = renderToStaticMarkup(<InlinePlayer source={source} title="Prueba" />);
  expect(html).toContain('<iframe');
  expect(html).toContain("https://www.tiktok.com/player/v1/6718335390845095173?controls=1&amp;autoplay=0");
  const card = renderToStaticMarkup(<LibraryPlayButton source={getPlayback(tiktok, true)!} title="Prueba" />);
  expect(card).toContain("Reproducir Prueba");
  expect(card).not.toContain("<iframe");
  expect(getPlayback(tiktok, true)?.url).toContain("autoplay=1");
});
it("keeps YouTube private embeds, native Instagram video and picture carousels distinct", () => {
  expect(getPlayback({ ...tiktok, platform: "youtube", externalId: "cE1WIO-R5RY" })?.url)
    .toContain("https://www.youtube-nocookie.com/embed/cE1WIO-R5RY?autoplay=0");
  const source = getPlayback({ ...tiktok, platform: "instagram", mediaUrl: "https://example.com/video.mp4",
    rawPayload: { media_product_type: "REELS" } })!;
  expect(renderToStaticMarkup(<InlinePlayer source={source} title="Reel" />)).toContain("<video");
  expect(getPlayback({ ...tiktok, rawPayload: { media_type: 2 } })).toBeNull();
  expect(getPlayback({ ...tiktok, externalId: "123/../other" })).toBeNull();
});
