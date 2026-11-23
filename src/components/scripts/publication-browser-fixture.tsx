import { createFixtureState, type FixtureState } from "./scripts-list-browser-app";
import type { PlatformConnection } from "@/lib/types";

// Estado local de la fixture del panel «Publicar». Reutiliza la app y los guiones de la fixture del listado
// (`scripts-list-browser-app.tsx`) y solo reemplaza las cuentas por otras con los scopes que interesan probar.
const stamp = "2026-11-01T10:00:00.000Z";

export const IG_PUBLISH_SCOPES = ["instagram_business_basic", "instagram_business_manage_insights", "instagram_business_content_publish"];
export const IG_READ_SCOPES = ["instagram_business_basic", "instagram_business_manage_insights"];
export const TT_UPLOAD_SCOPES = ["user.info.basic", "user.info.profile", "user.info.stats", "video.list", "video.upload"];
export const TT_READ_SCOPES = ["user.info.basic", "user.info.profile", "user.info.stats", "video.list"];

function connection(id: string, platform: PlatformConnection["platform"], accountUsername: string, scopes: string[]): PlatformConnection {
  return {
    id, platform, accountExternalId: id, accountUsername, displayName: accountUsername, tokenExpiresAt: null,
    refreshTokenExpiresAt: null, scopes, status: "active", rawProfile: {}, createdAt: stamp, updatedAt: stamp,
  };
}

/** Cuentas: Instagram con y sin permiso de publicar, TikTok con y sin `video.upload`, y YouTube (nunca ofrecida). */
export function createPublicationFixtureState(): FixtureState {
  const state = createFixtureState("default");
  return {
    ...state,
    connections: [
      connection("ig-pub", "instagram", "marca_ig", IG_PUBLISH_SCOPES),
      connection("ig-read", "instagram", "solo_lectura_ig", IG_READ_SCOPES),
      connection("tt-up", "tiktok", "marca_tt", TT_UPLOAD_SCOPES),
      connection("tt-read", "tiktok", "solo_lectura_tt", TT_READ_SCOPES),
      connection("yt-1", "youtube", "marca_yt", ["https://www.googleapis.com/auth/youtube.readonly"]),
    ],
    scripts: state.scripts.map((script) => script.id === "ig-reel"
      ? { ...script, targetConnectionIds: ["ig-pub"] }
      : script.id === "multi" ? { ...script, targetConnectionIds: ["ig-pub", "tt-up"] }
      : script.id === "tt-solo" ? { ...script, targetConnectionIds: ["tt-up"] }
      : script),
  };
}
