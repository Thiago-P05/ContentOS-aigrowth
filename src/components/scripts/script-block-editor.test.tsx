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

describe("ScriptBlockEditor initial mode", () => {
  it("opens existing content in preview without altering its Markdown", () => {
    const html = render("## HOLA\n\n**Texto**");
    expect(html).toContain("<h2>HOLA</h2>");
    expect(html).toContain("<strong>Texto</strong>");
    expect(html).toContain("Editar Markdown");
    expect(html).not.toContain("<textarea");
  });

  it.each(["", " \n "])("opens empty content in edit mode", (content) => {
    const html = render(content);
    expect(html).toContain("<textarea");
    expect(html).toContain("Vista previa");
  });

  it("respects image upload permissions in either initial mode", () => {
    expect(render("## Título", false)).not.toContain("Agregar imagen");
    expect(render("", false)).not.toContain("Agregar imagen");
    expect(render("## Título")).toContain("Agregar imagen");
  });
});
