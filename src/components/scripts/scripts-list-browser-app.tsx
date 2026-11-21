import { useState } from "react";
import { ScriptsLinearPreview } from "./scripts-linear-preview";
import type { ContentScript, PlatformConnection, ScriptWorkflowColumn } from "@/lib/types";

// Datos locales de la fixture del listado de guiones; no hay servidor de aplicación ni credenciales.
const stamp = "2026-11-01T10:00:00.000Z";

function column(id: string, name: string, position: number, legacyStatus: ScriptWorkflowColumn["legacyStatus"], isDefault = false): ScriptWorkflowColumn {
  return { id, name, position, lifecycle: "active", isDefault, legacyStatus, createdAt: stamp, updatedAt: stamp };
}

function connection(id: string, platform: PlatformConnection["platform"], accountUsername: string): PlatformConnection {
  return {
    id, platform, accountExternalId: id, accountUsername, displayName: accountUsername, tokenExpiresAt: null,
    refreshTokenExpiresAt: null, scopes: [], status: "active", rawProfile: {}, createdAt: stamp, updatedAt: stamp,
  };
}

function script(
  id: string,
  title: string,
  workflowColumnId: string,
  format: string,
  targetPlatforms: ContentScript["targetPlatforms"],
  targetConnectionIds: string[],
  updatedAt: string,
  creatorName: string | null = null,
): ContentScript {
  return {
    id, title, status: "idea", workflowColumnId, format, scheduledAt: null, sourceContentItemId: null, targetPlatforms,
    targetConnectionIds, creatorKind: "manual", creatorName, creatorAgentId: null, createdAt: stamp, updatedAt,
    document: { blocks: [{ id: `${id}-block`, type: "paragraph", content: "" }], images: [] },
  };
}

export const fixtureColumns = [
  column("ideas", "Ideas", 0, "idea", true),
  column("ready", "Listo", 1, "ready"),
  column("done", "Publicado", 2, "uploaded"),
];

export const fixtureConnections = [
  connection("ig-1", "instagram", "marca_ig"),
  connection("tt-1", "tiktok", "marca_tt"),
  connection("yt-1", "youtube", "marca_yt"),
];

// Orden por "Actualizados" (más reciente primero): ig-reel, multi, tt-solo, yt, li, loose.
export const fixtureScripts = [
  script("ig-reel", "Reel de lanzamiento", "ready", "Reel", ["instagram"], ["ig-1"], "2026-11-20T10:00:00.000Z"),
  script("multi", "Idea multired", "ready", "Reel", ["instagram", "tiktok", "linkedin"], ["ig-1", "tt-1"], "2026-11-19T10:00:00.000Z", "Ana"),
  script("tt-solo", "Baile corto", "ideas", "Reel", ["tiktok"], ["tt-1"], "2026-11-18T10:00:00.000Z"),
  script("yt", "Tutorial largo", "ideas", "Entrevista", ["youtube"], ["yt-1"], "2026-11-17T10:00:00.000Z"),
  script("li", "Post de LinkedIn", "ideas", "Texto", ["linkedin"], [], "2026-11-16T10:00:00.000Z"),
  script("loose", "Sin destino", "ideas", "Reel", [], [], "2026-11-15T10:00:00.000Z"),
];

/** Simula navegar fuera de Guiones y volver (el componente se desmonta y se vuelve a montar). */
export function FixtureApp() {
  const [showScripts, setShowScripts] = useState(true);
  return (
    <>
      <nav className="flex gap-2 border-b border-line p-2 text-xs">
        <button type="button" onClick={() => setShowScripts(false)}>Ir al Dashboard</button>
        <button type="button" onClick={() => setShowScripts(true)}>Volver a Guiones</button>
      </nav>
      {/* Mismo padding que el shell de la app: el componente lo compensa con márgenes negativos. */}
      <main className="px-4 py-5 sm:px-6 sm:py-6 xl:px-8 xl:py-8">
        {showScripts
          ? <ScriptsLinearPreview initialScripts={fixtureScripts} connections={fixtureConnections} contentItems={[]} workflowColumns={fixtureColumns} />
          : <p>Dashboard</p>}
      </main>
    </>
  );
}
