import type { ScriptTargetPlatform } from "@/lib/scripts";
import type { ContentScriptSummary } from "@/lib/types";

/** Valor del filtro "Red social": todas, guiones sin red explícita o una red concreta. */
export type ScriptPlatformFilter = "all" | "none" | ScriptTargetPlatform;

export const SCRIPT_PLATFORM_FILTER_ALL = "all";
export const SCRIPT_PLATFORM_FILTER_NONE = "none";

/** Etiquetas canónicas de las redes que un guion puede apuntar (mismo orden que el selector del guion). */
export const SCRIPT_PLATFORM_LABELS: Record<ScriptTargetPlatform, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  linkedin: "LinkedIn",
};

export const SCRIPT_PLATFORMS = Object.keys(SCRIPT_PLATFORM_LABELS) as ScriptTargetPlatform[];

export const SCRIPT_PLATFORM_FILTER_OPTIONS: Array<{ value: ScriptPlatformFilter; label: string; platform?: ScriptTargetPlatform }> = [
  { value: SCRIPT_PLATFORM_FILTER_ALL, label: "Todas" },
  ...SCRIPT_PLATFORMS.map((platform) => ({ value: platform, label: SCRIPT_PLATFORM_LABELS[platform], platform })),
  { value: SCRIPT_PLATFORM_FILTER_NONE, label: "Sin red" },
];

export type ScriptListFilters = {
  /** Texto de búsqueda ya normalizado (trim + minúsculas "es"). */
  query: string;
  workflowColumnId: string;
  format: string;
  platform: string;
  connectionId: string;
};

type FilterableScript = Pick<
  ContentScriptSummary,
  "title" | "creatorName" | "workflowColumnId" | "format" | "targetPlatforms" | "targetConnectionIds"
>;

/**
 * Filtra por las redes explícitas del guion (`targetPlatforms`), no por las plataformas de las cuentas asignadas.
 * Un guion multired coincide con cualquiera de sus redes; "Sin red" solo coincide con guiones sin redes.
 */
export function scriptMatchesPlatformFilter(script: Pick<FilterableScript, "targetPlatforms">, platform: string) {
  if (platform === SCRIPT_PLATFORM_FILTER_ALL) return true;
  if (platform === SCRIPT_PLATFORM_FILTER_NONE) return script.targetPlatforms.length === 0;
  return script.targetPlatforms.some((item) => item === platform);
}

export function filterScripts<T extends FilterableScript>(scripts: readonly T[], filters: ScriptListFilters): T[] {
  return scripts.filter((script) => (
    (filters.workflowColumnId === "all" || script.workflowColumnId === filters.workflowColumnId) &&
    (filters.format === "all" || script.format === filters.format) &&
    scriptMatchesPlatformFilter(script, filters.platform) &&
    (filters.connectionId === "all" || script.targetConnectionIds.includes(filters.connectionId)) &&
    (!filters.query || `${script.title} ${script.creatorName ?? ""}`.toLocaleLowerCase("es").includes(filters.query))
  ));
}
