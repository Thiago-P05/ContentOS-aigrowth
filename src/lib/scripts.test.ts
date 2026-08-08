import { describe, expect, it } from "vitest";
import { emptyScriptDocument, normalizeScriptDocument } from "@/lib/scripts";

describe("normalizeScriptDocument", () => {
  it("consolida bloques validos en la unica superficie de escritura", () => {
    expect(normalizeScriptDocument({
      blocks: [
        { id: "heading-1", type: "heading", content: "Hook" },
        { id: "body-1", type: "paragraph", content: "Desarrollo" },
      ],
    })).toEqual({ blocks: [{ id: "heading-1", type: "paragraph", content: "Hook\n\nDesarrollo" }], images: [] });
  });

  it("recupera un documento vacio cuando el payload no tiene bloques compatibles", () => {
    expect(normalizeScriptDocument({ blocks: [{ type: "video", content: 123 }] })).toEqual(emptyScriptDocument());
    expect(normalizeScriptDocument(null)).toEqual(emptyScriptDocument());
  });

  it("conserva adjuntos de imagen validos", () => {
    expect(normalizeScriptDocument({
      blocks: [{ id: "body-1", type: "paragraph", content: "Referencia" }],
      images: [{ id: "image-1", storagePath: "scripts/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png", alt: "Referencia visual" }],
    }).images).toEqual([
      { id: "image-1", storagePath: "scripts/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png", alt: "Referencia visual" },
    ]);
  });
});
