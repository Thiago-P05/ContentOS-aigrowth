/** Wait for an in-flight snapshot before checking whether newer edits need saving. */
export async function flushAfterPendingSave(
  pending: Promise<boolean>,
  flushLatest: () => Promise<boolean>,
): Promise<boolean> {
  return (await pending) ? flushLatest() : false;
}

/**
 * An association request persists only the content-item links, not the current
 * local draft. The saved fingerprint gets exactly those links, so pending text
 * or image edits remain dirty and are saved by the normal autosave.
 */
export function fingerprintWithSavedAssociations(
  fingerprint: string,
  sourceContentItemIds: readonly string[],
): string {
  const saved = JSON.parse(fingerprint) as Record<string, unknown>;
  const ids = [...new Set(sourceContentItemIds)];
  return JSON.stringify({
    ...saved,
    sourceContentItemId: ids.length === 1 ? ids[0] : null,
    sourceContentItemIds: ids,
  });
}
