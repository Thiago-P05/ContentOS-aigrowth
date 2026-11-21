import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ScriptMarkdownPreview } from "./script-markdown-preview";

function render(content: string) {
  return renderToStaticMarkup(<ScriptMarkdownPreview content={content} />);
}

describe("ScriptMarkdownPreview", () => {
  it("renders headings, paragraphs, emphasis and lists semantically", () => {
    const html = render("## HOLA\n\nUn **texto**.\n\n- Uno\n- Dos");
    expect(html).toContain("<h2>HOLA</h2>");
    expect(html).toContain("<p>Un <strong>texto</strong>.</p>");
    expect(html).toContain("<ul>");
    expect(html).toContain("<li>Uno</li>");
    expect(html).toContain("<li>Dos</li>");
  });

  it("preserves soft line breaks", () => {
    expect(render("Primera\nSegunda")).toContain("<p>Primera<br/>\nSegunda</p>");
  });

  it("does not load Markdown or raw HTML images", () => {
    const html = render("![Descripción](https://example.com/image.png)\n\n<img src=\"https://example.com/raw.png\">");
    expect(html).toContain("Descripción");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("example.com");
  });

  it("skips raw HTML and neutralizes unsafe links while retaining accessible normal links", () => {
    const html = render(
      '<script>bad()</script>\n\n<a href="https://example.com">raw</a>\n\n[Seguro](https://example.com/path) [Interno](/guiones) [Inseguro](javascript:alert%281%29) [Dato](data:text/html,example)',
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain('href="data:');
    expect(html).toContain('<a href="https://example.com/path">Seguro</a>');
    expect(html).toContain('<a href="/guiones">Interno</a>');
    expect(html).toContain("<span>Inseguro</span>");
    expect(html).toContain("<span>Dato</span>");
  });
});
