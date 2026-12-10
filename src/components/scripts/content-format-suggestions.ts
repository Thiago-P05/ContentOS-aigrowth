import type { ContentScriptAssociationOption } from "@/lib/types";

export const CONTENT_FORMAT_MAX_LENGTH = 100;

/** Recorta y colapsa espacios sin decidir mayúsculas: el valor visible conserva su forma. */
export function sanitizeContentFormat(value: string): string {
  return value.trim().replace(/\s+/g, " ").slice(0, CONTENT_FORMAT_MAX_LENGTH);
}

/** Clave solo para deduplicar sugerencias visualmente. */
export function contentFormatKey(value: string): string {
  return sanitizeContentFormat(value).toLocaleLowerCase("es");
}

/**
 * Sugerencias reales tomadas de todos los guiones. El formato actual de la
 * pieza se conserva aunque sea legacy y no exista en ningún guion.
 */
export function collectContentFormatSuggestions(
  scripts: readonly Pick<ContentScriptAssociationOption, "format">[],
  currentFormat?: string | null,
): string[] {
  const byKey = new Map<string, string>();
  const add = (value: string | null | undefined) => {
    const display = sanitizeContentFormat(value ?? "");
    const key = contentFormatKey(display);
    if (key && !byKey.has(key)) byKey.set(key, display);
  };

  add(currentFormat);
  for (const script of scripts) add(script.format);

  return [...byKey.values()].sort((left, right) => left.localeCompare(right, "es", { sensitivity: "base" }));
}
