/** Wait for an in-flight snapshot before checking whether newer edits need saving. */
export async function flushAfterPendingSave(
  pending: Promise<boolean>,
  flushLatest: () => Promise<boolean>,
): Promise<boolean> {
  return (await pending) ? flushLatest() : false;
}

/** An association request persists only this field, not the current local draft. */
export function fingerprintWithSavedAssociation(fingerprint: string, sourceContentItemId: string | null): string {
  const saved = JSON.parse(fingerprint) as Record<string, unknown>;
  return JSON.stringify({ ...saved, sourceContentItemId });
}
