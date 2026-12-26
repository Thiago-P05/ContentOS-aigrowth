import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContentKindLabel } from "@/components/content-kind-label";

describe("ContentKindLabel", () => {
  it("expone el criterio a teclado y lector de pantalla, no solo al pasar el mouse", () => {
    const html = renderToStaticMarkup(<ContentKindLabel kind="Short" criterion="Hasta 5 min es Short." />);
    const id = /aria-describedby="([^"]+)"/.exec(html)?.[1];

    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Short<\/button>/);
    expect(id).toBeDefined();
    expect(html).toContain(`<span id="${id}" class="sr-only">Hasta 5 min es Short.</span>`);
  });

  it("sin criterio es solo texto", () => {
    expect(renderToStaticMarkup(<ContentKindLabel kind="Reel" criterion={null} />)).toBe("Reel");
  });
});
