import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ScriptBlockEditor } from "./script-block-editor";

function render(content: string, allowImageUploads = true) {
  return renderToStaticMarkup(
    <ScriptBlockEditor
      scriptId="test"
      value={{ blocks: [{ id: "block", type: "paragraph", content }], images: [] }}
      onChange={() => {}}
      allowImageUploads={allowImageUploads}
    />,
  );
}

describe("ScriptBlockEditor loading shell", () => {
  it("prepares one editor without a Markdown/preview toggle", () => {
    const html = render("## HOLA\n\n**Texto**");
    expect(html).toContain("Preparando editor");
    expect(html).not.toContain("Editar Markdown");
    expect(html).not.toContain("Vista previa");
    expect(html).not.toContain("<textarea");
  });

  it.each(["", " \n "])("prepares empty content in the same surface", (content) => {
    const html = render(content);
    expect(html).toContain("Preparando editor");
    expect(html).not.toContain("<textarea");
  });

  it("renders no formatting help text nor references to it", () => {
    const html = render("## Título");
    expect(html).not.toContain("Escribí # o ##");
    expect(html).not.toContain("sin formato HTML externo");
    expect(html).not.toContain("script-editor-help");
  });

  it("respects image upload permissions in either initial mode", () => {
    expect(render("## Título", false)).not.toContain("Agregar imagen");
    expect(render("", false)).not.toContain("Agregar imagen");
    expect(render("## Título")).toContain("Agregar imagen");
  });
});
