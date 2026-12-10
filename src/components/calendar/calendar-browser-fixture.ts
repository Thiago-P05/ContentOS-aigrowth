import { createPublicationFixtureState } from "../scripts/publication-browser-fixture";
import type { ContentListItem } from "@/lib/types";

const state = createPublicationFixtureState();
const stamp = "2026-11-15T12:00:00.000Z";

export const datedScript = {
  ...state.scripts[1],
  scheduledAt: stamp,
  sourceContentItemId: "synced",
  sourceContentItemIds: ["synced"],
};
export const getActivePlatformConnections = () => state.connections;
export const listScriptWorkflowColumns = () => state.columns;
export const listContentScripts = () => location.search === "?empty" ? [] : [
  ...state.scripts.map((script) => script.id === datedScript.id ? datedScript : script),
  ...Array.from({ length: 180 }, (_, index) => ({
    ...datedScript,
    id: `extra-${index + 1}`,
    title: `Extra ${index + 1} · ${"Título muy largo para probar el ancho ".repeat(8).trim()}`,
    scheduledAt: null,
    sourceContentItemId: null,
    sourceContentItemIds: [],
  })),
];

export const listContentCatalog = (): ContentListItem[] => [{
  id: "synced", platform: "instagram", connectionId: "ig-pub", externalId: "synced",
  caption: "Publicación sincronizada", permalink: "https://example.invalid/synced", publishedAt: stamp,
  title: null, description: null, durationSeconds: null, thumbnailUrl: null, mediaUrl: null,
  status: "published", analysisStatus: "ready", analysisInputText: null, transcriptionStatus: "ready",
  transcriptionModel: null, transcriptionError: null, transcriptionUpdatedAt: null,
  rawPayload: {}, latestMetrics: {}, latestInsight: null, createdAt: stamp, updatedAt: stamp,
}];
