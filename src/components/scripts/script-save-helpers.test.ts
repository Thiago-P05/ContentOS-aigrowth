import { describe, expect, it, vi } from "vitest";
import { fingerprintWithSavedAssociations, flushAfterPendingSave } from "./script-save-helpers";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("script save coordination", () => {
  it("waits for the newer attachment snapshot and reports its failure", async () => {
    const oldSave = deferred<boolean>();
    const attachmentSave = deferred<boolean>();
    const flushLatest = vi.fn(() => attachmentSave.promise);
    const closeResult = flushAfterPendingSave(oldSave.promise, flushLatest);
    let settled = false;
    void closeResult.then(() => { settled = true; });

    expect(flushLatest).not.toHaveBeenCalled();
    oldSave.resolve(true);
    await Promise.resolve();
    expect(flushLatest).toHaveBeenCalledOnce();
    expect(settled).toBe(false);
    attachmentSave.resolve(false);
    expect(await closeResult).toBe(false);
  });

  it("does not proceed when the previous save fails", async () => {
    const oldSave = deferred<boolean>();
    const flushLatest = vi.fn(async () => true);
    const result = flushAfterPendingSave(oldSave.promise, flushLatest);
    oldSave.resolve(false);
    expect(await result).toBe(false);
    expect(flushLatest).not.toHaveBeenCalled();
  });

  it("records only the associations, leaving an unsaved attachment dirty", () => {
    const saved = { sourceContentItemId: null, sourceContentItemIds: [], document: { blocks: ["texto"], images: [] } };
    const current = {
      ...saved,
      sourceContentItemId: null,
      sourceContentItemIds: ["content-1", "content-2"],
      document: { ...saved.document, images: ["new-image"] },
    };
    const fingerprint = fingerprintWithSavedAssociations(JSON.stringify(saved), current.sourceContentItemIds);
    expect(JSON.parse(fingerprint)).toEqual({ ...saved, sourceContentItemIds: ["content-1", "content-2"] });
    expect(fingerprint).not.toBe(JSON.stringify(current));
  });

  it("keeps the singular compatibility alias when exactly one piece is linked", () => {
    const saved = { sourceContentItemId: null, document: { blocks: ["texto"], images: [] } };
    const fingerprint = fingerprintWithSavedAssociations(JSON.stringify(saved), ["content-1"]);
    expect(JSON.parse(fingerprint)).toEqual({ ...saved, sourceContentItemId: "content-1", sourceContentItemIds: ["content-1"] });
  });
});
