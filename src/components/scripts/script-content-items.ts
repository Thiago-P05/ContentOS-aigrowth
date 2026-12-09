import type { ContentScriptSummary } from "@/lib/types";

type ScriptWithContentItems = Pick<ContentScriptSummary, "sourceContentItemId"> & {
  id?: string;
  sourceContentItemIds?: string[];
};

/**
 * Los IDs canónicos viven en `sourceContentItemIds`; el alias singular solo se usa
 * para fixtures o respuestas transitorias que todavía no traen el arreglo.
 */
export function scriptContentItemIds(script: ScriptWithContentItems): string[] {
  const ids = Array.isArray(script.sourceContentItemIds)
    ? script.sourceContentItemIds
    : script.sourceContentItemId
      ? [script.sourceContentItemId]
      : [];

  return [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))];
}

/** Piezas que pertenecen a otros guiones y no deben ofrecerse desde el editor. */
export function contentItemIdsOwnedByOtherScripts(
  scripts: readonly ScriptWithContentItems[],
  excludedScriptId: string | null,
): string[] {
  return [...new Set(
    scripts
      .filter((script) => script.id !== excludedScriptId)
      .flatMap((script) => scriptContentItemIds(script)),
  )];
}
