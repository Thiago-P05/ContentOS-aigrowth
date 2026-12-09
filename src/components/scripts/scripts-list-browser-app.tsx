import { useState } from "react";
import { ScriptsLinearPreview } from "./scripts-linear-preview";
import type { ContentLibraryItem, ContentScript, PlatformConnection, ScriptWorkflowColumn } from "@/lib/types";

// Datos locales de la fixture del listado de guiones; no hay servidor de aplicación ni credenciales.
// El estado es serializable: el harness lo guarda en memoria (el "backend" efímero), lo renderiza en el servidor y lo hidrata en Chromium.
const stamp = "2026-11-01T10:00:00.000Z";

export type FixtureScenario = "default" | "workflow" | "empty";

export type FixtureState = {
  scenario: FixtureScenario;
  columns: ScriptWorkflowColumn[];
  scripts: ContentScript[];
  connections: PlatformConnection[];
  contentItems: ContentLibraryItem[];
};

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
  workflowColumnId: string | null,
  format: string,
  targetPlatforms: ContentScript["targetPlatforms"],
  targetConnectionIds: string[],
  updatedAt: string,
  creatorName: string | null = null,
  extra: Partial<ContentScript> = {},
): ContentScript {
  return {
    id, title, status: "idea", workflowColumnId, format, scheduledAt: null, sourceContentItemId: null, targetPlatforms,
    targetConnectionIds, creatorKind: "manual", creatorName, creatorAgentId: null, createdAt: stamp, updatedAt,
    document: { blocks: [{ id: `${id}-block`, type: "paragraph", content: "" }], images: [] },
    ...extra,
  };
}

const connections = [
  connection("ig-1", "instagram", "marca_ig"),
  connection("tt-1", "tiktok", "marca_tt"),
  connection("yt-1", "youtube", "marca_yt"),
];

function defaultState(): FixtureState {
  return {
    scenario: "default",
    columns: [
      column("ideas", "Ideas", 0, "idea", true),
      column("ready", "Listo", 1, "ready"),
      column("done", "Publicado", 2, "uploaded"),
    ],
    connections,
    contentItems: [],
    // Orden por "Actualizados" (más reciente primero): ig-reel, multi, tt-solo, yt, loose.
    scripts: [
      script("ig-reel", "Reel de lanzamiento", "ready", "Reel", ["instagram"], ["ig-1"], "2026-11-20T10:00:00.000Z"),
      script("multi", "Idea multired", "ready", "Reel", ["instagram", "tiktok"], ["ig-1", "tt-1"], "2026-11-19T10:00:00.000Z", "Ana"),
      script("tt-solo", "Baile corto", "ideas", "Reel", ["tiktok"], ["tt-1"], "2026-11-18T10:00:00.000Z"),
      script("yt", "Tutorial largo", "ideas", "Entrevista", ["youtube"], ["yt-1"], "2026-11-17T10:00:00.000Z"),
      script("loose", "Sin destino", "ideas", "Reel", [], [], "2026-11-15T10:00:00.000Z"),
    ],
  };
}

/**
 * 10 guiones simulados, todos en el mismo estado («Ideas»), con texto, redes, cuentas, fechas y pieza asociada distintos
 * para comprobar que borrar el estado no toca nada salvo `workflowColumnId`.
 */
function workflowState(): FixtureState {
  const scripts = Array.from({ length: 10 }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");
    return script(
      `g${number}`,
      `Guion ${number}`,
      "wf-ideas",
      index % 2 === 0 ? "Reel" : "Texto",
      index % 3 === 0 ? ["instagram", "tiktok"] : ["youtube"],
      index % 3 === 0 ? ["ig-1"] : ["yt-1"],
      `2026-11-${String(20 - index).padStart(2, "0")}T10:00:00.000Z`,
      index === 1 ? "Ana" : null,
      {
        scheduledAt: index % 4 === 0 ? `2026-12-${String(index + 1).padStart(2, "0")}T12:00:00.000Z` : null,
        sourceContentItemId: index === 3 ? "post-3" : null,
        sourceContentItemIds: index === 2 ? ["post-1", "post-missing"] : index === 3 ? ["post-3"] : [],
        document: { blocks: [{ id: `g${number}-block`, type: "paragraph", content: `Texto original del guion ${number}` }], images: [] },
      },
    );
  });
  return {
    scenario: "workflow",
    columns: [
      column("wf-ideas", "Ideas", 0, "idea", true),
      column("wf-ready", "Listo", 1, "ready"),
      column("wf-done", "Publicado", 2, "uploaded"),
    ],
    connections,
    scripts,
    contentItems: [
      {
        id: "post-1", platform: "instagram", connectionId: "ig-1", publishedAt: "2026-11-10T10:00:00.000Z", title: "Pieza publicada de prueba", caption: null,
        mediaUrl: null, thumbnailUrl: null, analysisStatus: "ready", analysisProcessingStartedAt: null, rawPayload: {}, latestMetrics: {}, hasInsight: false,
      },
      {
        id: "post-2", platform: "tiktok", connectionId: "tt-1", publishedAt: "2026-11-12T10:00:00.000Z", title: "Pieza libre", caption: null,
        mediaUrl: null, thumbnailUrl: null, analysisStatus: "ready", analysisProcessingStartedAt: null, rawPayload: {}, latestMetrics: {}, hasInsight: false,
      },
      {
        id: "post-3", platform: "youtube", connectionId: "yt-1", publishedAt: "2026-11-14T10:00:00.000Z", title: "Pieza de otro guion", caption: null,
        mediaUrl: null, thumbnailUrl: null, analysisStatus: "ready", analysisProcessingStartedAt: null, rawPayload: {}, latestMetrics: {}, hasInsight: false,
      },
    ],
  };
}

/** Sin columnas configuradas: «Nuevo guion» debe seguir funcionando con `workflowColumnId: null`. */
function emptyState(): FixtureState {
  return {
    scenario: "empty",
    columns: [],
    connections,
    contentItems: [],
    scripts: [
      script("free-a", "Guion libre A", null, "Reel", [], [], "2026-11-20T10:00:00.000Z"),
      script("free-b", "Guion libre B", null, "Texto", [], [], "2026-11-19T10:00:00.000Z"),
    ],
  };
}

export function createFixtureState(scenario: FixtureScenario): FixtureState {
  return scenario === "workflow" ? workflowState() : scenario === "empty" ? emptyState() : defaultState();
}

/** Simula navegar fuera de Guiones y volver (el componente se desmonta y se vuelve a montar). */
export function FixtureApp({ state }: { state: FixtureState }) {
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
          ? <ScriptsLinearPreview initialScripts={state.scripts} connections={state.connections} contentItems={state.contentItems} workflowColumns={state.columns} />
          : <p>Dashboard</p>}
      </main>
    </>
  );
}
