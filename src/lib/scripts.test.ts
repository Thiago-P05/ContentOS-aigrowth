import { describe, expect, it } from "vitest";
import { emptyScriptDocument, normalizeScriptDocument } from "@/lib/scripts";

describe("normalizeScriptDocument", () => {
  it("preserva bloques validos", () => {
    expect(normalizeScriptDocument({
      blocks: [
        { id: "heading-1", type: "heading", content: "Hook" },
        { id: "body-1", type: "paragraph", content: "Desarrollo" },
      ],
    })).toEqual({
      blocks: [
        { id: "heading-1", type: "heading", content: "Hook" },
        { id: "body-1", type: "paragraph", content: "Desarrollo" },
      ],
    });
  });

  it("recupera un documento vacio cuando el payload no tiene bloques compatibles", () => {
    expect(normalizeScriptDocument({ blocks: [{ type: "video", content: 123 }] })).toEqual(emptyScriptDocument());
    expect(normalizeScriptDocument(null)).toEqual(emptyScriptDocument());
  });
});
