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

/** Valores especiales del filtro "Estado": todos, guiones sin estado o el id de una columna activa. */
export const SCRIPT_WORKFLOW_FILTER_ALL = "all";
export const SCRIPT_WORKFLOW_FILTER_NONE = "none";

export type ScriptListFilters = {
  /** Texto de búsqueda ya normalizado (trim + minúsculas "es"). */
  query: string;
  workflowColumnId: string;
  format: string;
  platform: string;
  connectionId: string;
  /**
   * Ids de las columnas activas. Si se informa, un guion cuya columna ya no está entre ellas
   * (archivada o inexistente) cuenta como «Sin estado», igual que en la tabla y el Kanban.
   */
  knownWorkflowColumnIds?: ReadonlySet<string>;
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

/** «Sin estado» es `workflowColumnId === null` (o una columna que ya no está activa); no es una columna más. */
export function scriptMatchesWorkflowFilter(
  script: Pick<FilterableScript, "workflowColumnId">,
  workflowFilter: string,
  knownWorkflowColumnIds?: ReadonlySet<string>,
) {
  if (workflowFilter === SCRIPT_WORKFLOW_FILTER_ALL) return true;
  const columnId = script.workflowColumnId !== null && (!knownWorkflowColumnIds || knownWorkflowColumnIds.has(script.workflowColumnId))
    ? script.workflowColumnId
    : null;
  if (workflowFilter === SCRIPT_WORKFLOW_FILTER_NONE) return columnId === null;
  return columnId === workflowFilter;
}

export function filterScripts<T extends FilterableScript>(scripts: readonly T[], filters: ScriptListFilters): T[] {
  return scripts.filter((script) => (
    scriptMatchesWorkflowFilter(script, filters.workflowColumnId, filters.knownWorkflowColumnIds) &&
    (filters.format === "all" || script.format === filters.format) &&
    scriptMatchesPlatformFilter(script, filters.platform) &&
    (filters.connectionId === "all" || script.targetConnectionIds.includes(filters.connectionId)) &&
    (!filters.query || `${script.title} ${script.creatorName ?? ""}`.toLocaleLowerCase("es").includes(filters.query))
  ));
}
