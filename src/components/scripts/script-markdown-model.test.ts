import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { splitBlock } from "prosemirror-commands";
import { Mark, type Node as PMNode } from "prosemirror-model";
import { splitListItem, wrapInList } from "prosemirror-schema-list";
import { EditorState, TextSelection } from "prosemirror-state";
import remarkBreaks from "remark-breaks";
import { describe, expect, it } from "vitest";
import {
  docToMarkdown,
  isEmptyDoc,
  isSafeLinkHref,
  markdownToDoc,
  markdownToSlice,
  normalizeLinkHref,
  plainTextToSlice,
  scriptSchema,
  ScriptMarkdownSerializationError,
} from "./script-markdown-model";

const { paragraph, heading, blockquote, bullet_list, ordered_list, list_item, code_block, horizontal_rule, hard_break } = scriptSchema.nodes;

function roundtrip(markdown: string) {
  return docToMarkdown(markdownToDoc(markdown));
}

/** Estructura comparable: el marcador de lista (`-`/`*`, `.`/`)`) es una elección de formato. */
function shape(doc: PMNode) {
  return JSON.stringify(doc.toJSON(), (key, value) => (key === "bullet" || key === "delimiter" ? undefined : value));
}

/** Oráculo semántico: el renderer editorial anterior (CommonMark + remark-breaks). */
function renderOracle(markdown: string) {
  return renderToStaticMarkup(createElement(Markdown, { skipHtml: true, remarkPlugins: [remarkBreaks] }, markdown));
}

describe("Markdown <-> ProseMirror: import/export semántico", () => {
  const CORPUS: Record<string, string> = {
    encabezados: "# Uno\n\n## Dos\n\n### Tres\n\n#### Cuatro\n\n##### Cinco\n\n###### Seis",
    setext: "Título\n======\n\nSubtítulo\n---",
    "saltos editoriales": "Primera línea\nSegunda línea\nTercera\n\nOtro párrafo\ncon salto",
    "salto con barra invertida": "Hola\\\nmundo",
    "énfasis y código": "Un **fuerte**, un *énfasis*, ***ambos***, `código`, __otro__ y _más_.",
    "guiones bajos en palabras": "snake_case_name y 2*3*4 y a*b y foo_bar",
    "listas anidadas": "- uno\n- dos\n  - anidado\n  - otro\n- tres\n\n1. a\n2. b\n3. c",
    "lista suelta": "- a\n\n- b\n\n- c",
    "lista numerada con inicio": "3. tres\n4. cuatro\n5. cinco",
    "marcadores alternos": "* a\n* b\n\n+ c\n+ d\n\n- e",
    "listas contiguas": "- a\n- b\n\n* c\n* d",
    cita: "> Cita\n> segunda\n>\n> otro párrafo\n\nFuera",
    "cita anidada": "> uno\n>\n> > dos\n\nfin",
    código: "```ts\nconst a = 1;\n\n  indentado\n```\n\nluego",
    "código indentado": "Antes\n\n    código\n    más",
    "código con backticks": "````\n```\ninterno\n```\n````",
    separador: "antes\n\n---\n\ndespués\n\n***\n\n___",
    enlaces: "[Seguro](https://example.com/a_b?x=1&y=2) [Interno](/guiones) <https://example.com/auto> [t](https://e.com/(paren))",
    "enlace con título": '[texto](https://example.com "Título del enlace")',
    "enlace con formato": "[**negrita** y `código`](https://example.com)",
    "referencias": "Mirá [la guía][g].\n\n[g]: https://example.com/guia",
    entidades: "&amp; &copy; &lt;b&gt; &#35;",
    literales: "5 * 3 = 15 y a_b_c y ~x~ y # no encabezado y \\* escapado y \\_ y \\`",
    "url literal": "https://example.com/a_b*c_d?q=1&r=2#frag y www.ejemplo.com/ñandú",
    unicode: "Café ñandú 日本語 🎬 — “comillas” «guillemets» ¿qué?",
    "lista con bloques": "1. Paso uno\n\n   ```sh\n   npm i\n   ```\n\n2. Paso dos\n\n   > nota",
    "énfasis anidado": "*a **b** c* y **a *b* c**",
  };

  it.each(Object.entries(CORPUS))("%s: punto fijo del documento y del texto", (_name, markdown) => {
    const doc = markdownToDoc(markdown);
    const exported = docToMarkdown(doc);
    const reparsed = markdownToDoc(exported);
    expect(shape(reparsed)).toBe(shape(doc));
    expect(docToMarkdown(reparsed)).toBe(exported);
  });

  it.each(Object.entries(CORPUS))("%s: se renderiza igual que el original (oráculo)", (_name, markdown) => {
    expect(renderOracle(roundtrip(markdown))).toBe(renderOracle(markdown));
  });

  it("mantiene los saltos simples como saltos editoriales, sin barras invertidas", () => {
    expect(roundtrip("Primera\nSegunda")).toBe("Primera\nSegunda");
    expect(roundtrip("Hola\\\nmundo")).toBe("Hola\nmundo");
    expect(roundtrip("Hola  \nmundo")).toBe("Hola\nmundo");
  });

  it("conserva saltos consecutivos dentro del párrafo sin partirlo", () => {
    const doc = paragraph.create(null, [scriptSchema.text("a"), hard_break.create(), hard_break.create(), scriptSchema.text("b")]);
    const wrapped = scriptSchema.topNodeType.create(null, [doc]);
    const markdown = docToMarkdown(wrapped);
    expect(markdown).toBe("a\n\\\nb");
    expect(shape(markdownToDoc(markdown))).toBe(shape(wrapped));
  });

  it("no pierde contenido al normalizar formato legacy", () => {
    // El marcador de lista se conserva: cambiarlo fusionaría listas contiguas.
    expect(roundtrip("* a\n* b")).toBe("* a\n* b");
    expect(roundtrip("+ a\n+ b")).toBe("+ a\n+ b");
    expect(roundtrip("Título\n======")).toBe("# Título");
    expect(renderOracle(roundtrip("__fuerte__ y _énfasis_"))).toBe(renderOracle("__fuerte__ y _énfasis_"));
    expect(renderOracle(roundtrip("*énfasis* y **fuerte**"))).toBe(renderOracle("*énfasis* y **fuerte**"));
  });

  it("usa `*` para el énfasis sólo dentro de una palabra, donde `_` no es válido", () => {
    expect(roundtrip("con*cep*to")).toBe("con*cep*to");
    expect(roundtrip("_hola_ mundo")).toBe("_hola_ mundo");
    expect(renderOracle(roundtrip("**uno**_dos_ y _tres_**cuatro**"))).toBe(renderOracle("**uno**_dos_ y _tres_**cuatro**"));
  });

  it("no fusiona dos listas contiguas del mismo tipo al reabrir", () => {
    const item = (text: string) => list_item.create(null, paragraph.create(null, scriptSchema.text(text)));
    const doc = scriptSchema.topNodeType.create(null, [
      bullet_list.create(null, [item("a")]),
      bullet_list.create(null, [item("b")]),
      ordered_list.create(null, [item("c")]),
      ordered_list.create(null, [item("d")]),
    ]);
    const reparsed = markdownToDoc(docToMarkdown(doc));
    expect(reparsed.childCount).toBe(4);
    expect(shape(reparsed)).toBe(shape(doc));
  });

  it("las listas nuevas usan `-` y se serializan compactas", () => {
    const doc = scriptSchema.topNodeType.create(null, [
      bullet_list.create(null, [
        list_item.create(null, paragraph.create(null, scriptSchema.text("uno"))),
        list_item.create(null, paragraph.create(null, scriptSchema.text("dos"))),
      ]),
    ]);
    expect(docToMarkdown(doc)).toBe("- uno\n- dos");
  });

  it("rechaza una lista compacta que se volvería suelta al exportarla", () => {
    const doc = scriptSchema.topNodeType.create(null, [
      bullet_list.create({ tight: true }, [
        list_item.create(null, [paragraph.create(null, scriptSchema.text("a")), paragraph.create(null, scriptSchema.text("b"))]),
        list_item.create(null, paragraph.create(null, scriptSchema.text("c"))),
      ]),
    ]);
    expect(() => docToMarkdown(doc)).toThrow(ScriptMarkdownSerializationError);
  });

  it("devuelve un documento vacío y serializa vacío", () => {
    for (const empty of ["", "   ", "\n\n", " \n "]) {
      const doc = markdownToDoc(empty);
      expect(isEmptyDoc(doc)).toBe(true);
      expect(docToMarkdown(doc)).toBe("");
    }
  });
});

describe("literales que no deben interpretarse como Markdown", () => {
  const LITERALS = [
    "*", "**", "_", "__", "`", "``", "~~~", "~", "\\", "\\\\", "\\*", "[a](b)", "![a](b)", "[a]", "]", "[",
    "<script>x</script>", "<b>x</b>", "<https://a.com>", "<a href=\"x\">", "&amp;", "&#35;", "&copy", "&",
    "# x", "## x", "###### x", "####### x", "#", "##", "1. x", "1) x", "2024.", "3)", "0.", "1.", "- x", "-", "+ x", "+", "* x",
    "> x", ">", "---", "***", "___", "* * *", "===", "==", "-- --", "    x", "|a|b|", "[ref]: http://x",
    "foo #", "foo ##", "a  b", "hola\\", "a_b_c", "_a_", "*a*", "**a**", "`a`", "1\\. x", "\\# x", "$x$", "{{x}}", "a\tb",
  ];

  it.each(LITERALS)("el texto %j sobrevive como un único párrafo literal", (literal) => {
    const doc = scriptSchema.topNodeType.create(null, [paragraph.create(null, scriptSchema.text(literal))]);
    const exported = docToMarkdown(doc);
    const reparsed = markdownToDoc(exported);
    expect(reparsed.childCount).toBe(1);
    expect(reparsed.firstChild!.type).toBe(paragraph);
    expect(reparsed.textContent).toBe(literal);
    expect(reparsed.firstChild!.childCount).toBe(1);
    expect(reparsed.firstChild!.firstChild!.marks).toHaveLength(0);
  });

  it.each(LITERALS)("el texto %j sobrevive al inicio de una línea tras un salto", (literal) => {
    const doc = scriptSchema.topNodeType.create(null, [
      paragraph.create(null, [scriptSchema.text("antes"), hard_break.create(), scriptSchema.text(literal)]),
    ]);
    const reparsed = markdownToDoc(docToMarkdown(doc));
    expect(reparsed.childCount).toBe(1);
    expect(reparsed.firstChild!.type).toBe(paragraph);
    expect(reparsed.firstChild!.textContent).toBe(`antes${literal}`);
  });

  it.each(LITERALS)("el texto %j sobrevive dentro de una lista y de una cita", (literal) => {
    const inList = scriptSchema.topNodeType.create(null, [
      bullet_list.create(null, [list_item.create(null, paragraph.create(null, scriptSchema.text(literal)))]),
    ]);
    const inQuote = scriptSchema.topNodeType.create(null, [
      blockquote.create(null, paragraph.create(null, scriptSchema.text(literal))),
    ]);
    for (const doc of [inList, inQuote]) {
      const reparsed = markdownToDoc(docToMarkdown(doc));
      expect(reparsed.textContent).toBe(literal);
    }
  });

  it("un # final en un encabezado no se interpreta como cierre", () => {
    const doc = scriptSchema.topNodeType.create(null, [heading.create({ level: 2 }, scriptSchema.text("C #"))]);
    expect(markdownToDoc(docToMarkdown(doc)).textContent).toBe("C #");
  });

  it("conserva un enlace cuyo texto es su URL (autolink) sin escapar la URL", () => {
    const href = "https://example.com/a_b*c";
    const link = scriptSchema.marks.link.create({ href });
    const doc = scriptSchema.topNodeType.create(null, [paragraph.create(null, scriptSchema.text(href, [link]))]);
    const markdown = docToMarkdown(doc);
    expect(markdown).toBe(`<${href.replace(/\*/g, "%2A")}>`.replace("%2A", "*"));
    const reparsed = markdownToDoc(markdown);
    expect(reparsed.firstChild!.firstChild!.marks[0].attrs.href).toBe("https://example.com/a_b*c");
  });
});

describe("seguridad de serialización tras editar", () => {
  it.each([" ", "  ", "    ", "\t", " \t "])(
    "conserva sangría %j en párrafo, salto, cita y lista",
    (indent) => {
      for (const source of ["texto", "antes\ntexto", "> texto", "- texto"]) {
        const original = markdownToDoc(source);
        let textPos = -1;
        original.descendants((node, pos) => {
          if (node.isText && node.text === "texto") textPos = pos;
        });
        expect(textPos).toBeGreaterThanOrEqual(0);
        const state = EditorState.create({ doc: original });
        const edited = state.apply(state.tr.insertText(indent, textPos)).doc;
        const exported = docToMarkdown(edited);
        expect(shape(markdownToDoc(exported))).toBe(shape(edited));
      }
    },
  );

  it("conserva espacios finales escritos y entidades literales", () => {
    const original = markdownToDoc("texto");
    const state = EditorState.create({ doc: original });
    const edited = state.apply(state.tr.insertText("  \t&amp;", 6)).doc;
    expect(shape(markdownToDoc(docToMarkdown(edited)))).toBe(shape(edited));
  });

  it("conserva contenido legacy inerte al editar otro texto", () => {
    const original = markdownToDoc('<script>texto</script>\n\n[app](obsidian://open?vault=x)');
    const state = EditorState.create({ doc: original });
    const edited = state.apply(state.tr.insertText("  ", 1)).doc;
    const exported = docToMarkdown(edited);
    expect(shape(markdownToDoc(exported))).toBe(shape(edited));
    expect(exported).toContain("\\<script>");
    const link = markdownToDoc(exported).lastChild!.firstChild!.marks[0];
    expect(isSafeLinkHref(link.attrs.href)).toBe(false);
  });

});

describe("snapshot de estados transitorios de edición", () => {
  function at(markdown: string, pos: number): EditorState {
    const doc = markdownToDoc(markdown);
    return EditorState.create({ doc, selection: TextSelection.create(doc, pos) });
  }
  function enter(state: EditorState): EditorState {
    let next = state;
    expect(splitBlock(state, (tr) => { next = state.apply(tr); })).toBe(true);
    return next;
  }
  function shiftEnter(state: EditorState): EditorState {
    return state.apply(state.tr.replaceSelectionWith(hard_break.create()).scrollIntoView());
  }

  it("Enter al final y repetido omite sólo los párrafos transitorios del snapshot", () => {
    const initial = at("texto", 6);
    const edited = enter(enter(initial));
    expect(edited.doc.childCount).toBe(3);
    expect(docToMarkdown(edited.doc)).toBe("texto");
    expect(shape(markdownToDoc(docToMarkdown(edited.doc)))).toBe(shape(initial.doc));
    expect(edited.doc.childCount).toBe(3); // el estado vivo no se modifica
  });

  it("Enter crea un párrafo separador vacío que no fusiona texto ni formato", () => {
    const original = at("uno\n\ndos", 4);
    const edited = enter(original);
    expect(edited.doc.childCount).toBe(3);
    expect(shape(markdownToDoc(docToMarkdown(edited.doc)))).toBe(shape(original.doc));
  });

  it("Shift+Enter final y repetido se omite, pero pasa a ser significativo al escribir", () => {
    const original = at("uno", 4);
    let edited = shiftEnter(shiftEnter(original));
    expect(edited.doc.firstChild!.childCount).toBe(3);
    expect(docToMarkdown(edited.doc)).toBe("uno");
    edited = edited.apply(edited.tr.insertText("dos"));
    expect(shape(markdownToDoc(docToMarkdown(edited.doc)))).toBe(shape(edited.doc));
    expect(docToMarkdown(edited.doc)).toBe("uno\n\\\ndos");
  });

  it("conserva títulos vacíos y con texto, y la escritura posterior", () => {
    let state = at("", 1);
    state = state.apply(state.tr.setBlockType(1, 1, heading, { level: 2 }));
    expect(shape(markdownToDoc(docToMarkdown(state.doc)))).toBe(shape(state.doc));
    state = state.apply(state.tr.insertText("Título"));
    expect(docToMarkdown(state.doc)).toBe("## Título");
  });

  it("lista nueva vacía se puede guardar y escribir sin cambiar el estado vivo", () => {
    let state = at("", 1);
    let next = state;
    expect(wrapInList(bullet_list)(state, (tr) => { next = state.apply(tr); })).toBe(true);
    state = next;
    const snapshot = markdownToDoc(docToMarkdown(state.doc));
    expect(snapshot.textContent).toBe("");
    expect(state.doc.firstChild!.type).toBe(bullet_list);
    state = state.apply(state.tr.insertText("uno"));
    expect(shape(markdownToDoc(docToMarkdown(state.doc)))).toBe(shape(state.doc));
  });

  it("Enter desde un título con contenido no pierde el título ni su nivel", () => {
    const original = at("## Título", 7);
    const edited = enter(original);
    const reopened = markdownToDoc(docToMarkdown(edited.doc));
    expect(shape(reopened)).toBe(shape(original.doc));
  });

  it("Enter en ítem anidado conserva el contenido y la lista nueva", () => {
    let state = at("- padre\n  - hijo", 16);
    let next = state;
    expect(splitListItem(list_item)(state, (tr) => { next = state.apply(tr); })).toBe(true);
    state = next;
    const snapshot = markdownToDoc(docToMarkdown(state.doc));
    expect(snapshot.textContent).toBe("padrehijo");
    state = state.apply(state.tr.insertText("nuevo"));
    expect(shape(markdownToDoc(docToMarkdown(state.doc)))).toBe(shape(state.doc));
    expect(state.doc.textContent).toBe("padrehijonuevo");
  });

  it("no omite espacios reales, marcas de saltos ni referencias de imagen", () => {
    const strong = scriptSchema.marks.strong.create();
    const docs = [
      scriptSchema.topNodeType.create(null, [paragraph.create(null, scriptSchema.text(" ")), paragraph.create()]),
      scriptSchema.topNodeType.create(null, paragraph.create(null, [scriptSchema.text("x"), hard_break.create(null, null, [strong])])),
      scriptSchema.topNodeType.create(null, [paragraph.create(null, scriptSchema.nodes.remote_image.create({ src: "https://example.com/x", alt: "", title: null })), paragraph.create()]),
    ];
    expect(markdownToDoc(docToMarkdown(docs[0])).textContent).toBe(" ");
    expect(() => docToMarkdown(docs[1])).toThrow(ScriptMarkdownSerializationError);
    expect(markdownToDoc(docToMarkdown(docs[2])).firstChild!.firstChild!.type.name).toBe("remote_image");
  });

  it("no elimina un ítem vacío anterior a texto numerado ni altera su posición", () => {
    const doc = scriptSchema.topNodeType.create(null, ordered_list.create({ order: 3, tight: true }, [
      list_item.create(null, paragraph.create()),
      list_item.create(null, paragraph.create(null, scriptSchema.text("cuatro"))),
    ]));
    try {
      const reopened = markdownToDoc(docToMarkdown(doc));
      expect(shape(reopened)).toBe(shape(doc));
    } catch (error) {
      expect(error).toBeInstanceOf(ScriptMarkdownSerializationError);
    }
  });
});

describe("seguridad del documento", () => {
  it("no interpreta HTML crudo: queda como texto visible, no se borra", () => {
    const doc = markdownToDoc('<script>bad()</script>\n\n<a href="https://example.com">raw</a>\n\n<img src="https://example.com/raw.png">');
    expect(doc.textContent).toContain("<script>bad()</script>");
    expect(doc.textContent).toContain('<a href="https://example.com">raw</a>');
    expect(doc.textContent).toContain('<img src="https://example.com/raw.png">');
    let links = 0;
    let images = 0;
    doc.descendants((node) => {
      if (node.type.name === "remote_image") images += 1;
      if (node.marks.some((mark) => mark.type.name === "link")) links += 1;
    });
    expect(links).toBe(0);
    expect(images).toBe(0);
    // Al exportar, el HTML queda escapado: ningún consumidor Markdown lo interpretará.
    expect(roundtrip('<script>bad()</script>')).toBe("\\<script>bad()\\</script>");
  });

  it("convierte imágenes Markdown en una referencia que nunca se carga y la conserva al exportar", () => {
    const markdown = '![Descripción](https://example.com/image.png "Título")';
    const doc = markdownToDoc(markdown);
    const image = doc.firstChild!.firstChild!;
    expect(image.type.name).toBe("remote_image");
    expect(image.attrs).toMatchObject({ src: "https://example.com/image.png", alt: "Descripción", title: "Título" });
    expect(docToMarkdown(doc)).toBe(markdown);
    // Se renderiza como <span>: ni elemento <img> ni atributo `src` que pida la URL remota.
    const dom = image.type.spec.toDOM!(image) as [string, Record<string, string>, string];
    expect(dom[0]).toBe("span");
    expect(Object.keys(dom[1])).not.toContain("src");
    expect(JSON.stringify(dom)).not.toContain('"img"]');
    expect(dom[1].role).toBe("img");
    expect(dom[2]).toBe("Imagen: Descripción");
  });

  it("deja como texto literal los enlaces javascript:, vbscript:, data: y file:", () => {
    for (const href of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "vbscript:x", "data:text/html,x", "file:///etc/passwd"]) {
      const doc = markdownToDoc(`[malo](${href})`);
      expect(doc.textContent).toContain(href);
      expect(doc.textContent).toContain("malo");
      doc.descendants((node) => expect(node.marks.some((mark) => mark.type.name === "link")).toBe(false));
    }
  });

  it("conserva pero deja inerte un enlace con protocolo no permitido", () => {
    const doc = markdownToDoc("[app](obsidian://open?vault=x) [ok](https://example.com)");
    const marks = new Map<string, Mark>();
    doc.descendants((node) => node.marks.forEach((mark) => marks.set(node.text ?? "", mark)));
    const inert = scriptSchema.marks.link.spec.toDOM!(marks.get("app")!, true) as [string, Record<string, unknown>, number];
    const active = scriptSchema.marks.link.spec.toDOM!(marks.get("ok")!, true) as [string, Record<string, unknown>, number];
    expect(inert[1]).not.toHaveProperty("href");
    expect(inert[1]).toHaveProperty("data-inert-link");
    expect(active[1]).toMatchObject({ href: "https://example.com", rel: "noopener noreferrer nofollow" });
    // Sigue en el documento: no se pierde al exportar.
    expect(docToMarkdown(doc)).toContain("](obsidian://open?vault=x)");
  });

  it.each([
    ["https://example.com/a b", "https://example.com/a%20b"],
    ["  https://example.com  ", "https://example.com"],
    ["mailto:a@b.co", "mailto:a@b.co"],
    ["tel:+5491100000000", "tel:+5491100000000"],
    ["/guiones", "/guiones"],
    ["#ancla", "#ancla"],
    ["../x", "../x"],
    ["javascript:alert(1)", null],
    ["JAVASCRIPT:alert(1)", null],
    ["java\tscript:alert(1)", null],
    ["data:text/html;base64,AAAA", null],
    ["vbscript:x", null],
    ["file:///c:/x", null],
    ["ftp://example.com", null],
    ["https://example.com/\n# inyectado", null],
    ["", null],
  ])("normalizeLinkHref(%j) -> %j", (input, expected) => {
    expect(normalizeLinkHref(input)).toBe(expected);
    expect(isSafeLinkHref(input)).toBe(expected !== null);
  });

  it("el slice pegado como Markdown conserva formato y como texto plano no interpreta nada", () => {
    const markdown = markdownToSlice("## Título\n\n- uno\n- dos\n\n**fuerte**");
    expect(markdown.content.childCount).toBe(3);
    expect(markdown.content.child(0).type).toBe(heading);
    expect(markdown.content.child(1).type).toBe(bullet_list);
    const plain = plainTextToSlice("## Título\n- uno\n\n**fuerte**");
    expect(plain.content.childCount).toBe(2);
    expect(plain.content.textBetween(0, plain.content.size, "|", "|")).toContain("## Título");
    plain.content.descendants((node) => expect(node.marks).toHaveLength(0));
    expect(markdownToSlice("   ").size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Fuzz determinista: cualquier documento construible en el editor debe sobrevivir
// a guardar (PM -> Markdown) y volver a abrir (Markdown -> PM).
// ---------------------------------------------------------------------------

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Texto cuyos bordes son letras o dígitos: es lo único sobre lo que CommonMark permite abrir/cerrar
// énfasis con garantías (reglas de "flanking": `a**"x"**` NO es negrita en ningún renderer).
const FUZZ_WORDS = ["hola", "a b", "mundo cruel", "snake_case", "é", "日本", "x1", "a|b", "foo bar_baz"];
// Texto hostil: puede ir plano, en código o dentro de un enlace, pero no como borde de un énfasis.
const FUZZ_TEXTS = [
  ...FUZZ_WORDS, "*", "**", "_", "`", "``", "#", "# x", "1.", "1) y", "- x", "+ x", "> q", "[x]", "(y)",
  "[a](b)", "![i](u)", "<b>", "</p>", "&amp;", "&", "~", "~~", "\\", "\\*", "—", "https://a.com/b_c?d=1&e=2", "foo#", "===", "---", "***", "$5",
];
const FUZZ_HREFS = ["https://example.com", "https://example.com/a_b?x=1&y=2", "/guiones", "mailto:a@b.co", "https://e.com/(p)"];

function fuzzDoc(seed: number): PMNode {
  const random = mulberry32(seed);
  const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  const chance = (p: number) => random() < p;

  function inline(allowBreaks: boolean): PMNode[] {
    const nodes: PMNode[] = [];
    const segments = 1 + Math.floor(random() * 4);
    for (let i = 0; i < segments; i += 1) {
      if (i > 0) {
        // Separador sin marca: nunca un espacio dentro de un énfasis (se expulsaría fuera de la marca).
        const separator = random();
        if (allowBreaks && separator < 0.2) nodes.push(hard_break.create());
        else if (separator < 0.7) nodes.push(scriptSchema.text(" "));
      }
      const marks: Mark[] = [];
      const kind = random();
      let text: string;
      if (kind < 0.4) {
        text = pick(FUZZ_TEXTS);
      } else if (kind < 0.8) {
        // Énfasis: sólo sobre texto con letras en los bordes.
        text = pick(FUZZ_WORDS);
        if (chance(0.6)) marks.push(scriptSchema.marks.em.create());
        if (chance(0.6) || marks.length === 0) marks.push(scriptSchema.marks.strong.create());
      } else {
        text = pick(FUZZ_TEXTS);
        marks.push(scriptSchema.marks.code.create());
      }
      // Limitación de CommonMark: una negrita/énfasis que termina en `)` pegada a una letra no cierra,
      // así que los enlaces sólo se combinan con texto plano o código.
      if (marks.every((mark) => mark.type.name === "code") && chance(0.25)) marks.push(scriptSchema.marks.link.create({ href: pick(FUZZ_HREFS) }));
      nodes.push(scriptSchema.text(text, Mark.setFrom(marks)));
    }
    // Sin espacios ni saltos en los extremos del bloque: no son representables en CommonMark.
    const isSpace = (node: PMNode) => (node.isText && node.text === " ") || node.type === hard_break;
    while (nodes.length && isSpace(nodes[0])) nodes.shift();
    while (nodes.length && isSpace(nodes[nodes.length - 1])) nodes.pop();
    return nodes.length ? nodes : [scriptSchema.text("vacío")];
  }

  function block(depth: number): PMNode {
    const kind = Math.floor(random() * (depth > 1 ? 4 : 8));
    switch (kind) {
      case 0:
      case 1:
        return paragraph.create(null, inline(true));
      case 2:
        return heading.create({ level: 1 + Math.floor(random() * 6) }, inline(false).filter((node) => node.type !== hard_break));
      case 3:
        return chance(0.5) ? horizontal_rule.create() : code_block.create({ params: pick(["", "ts", "sh"]) }, chance(0.2) ? undefined : scriptSchema.text(pick(["x = 1", "a\n\nb", "```\ninterno\n```", "  sangría", "# no es título"])));
      case 4:
        return blockquote.create(null, blocks(depth + 1, 1 + Math.floor(random() * 2)));
      case 5:
      case 6: {
        const items = Array.from({ length: 1 + Math.floor(random() * 3) }, () => list_item.create(null, [paragraph.create(null, inline(true)), ...(chance(0.25) ? blocks(depth + 1, 1) : [])]));
        // "Suelta" sólo existe con varios ítems (o bloques): una lista de un ítem no tiene línea en blanco entre ítems.
        const multi = items.some((item) => item.childCount > 1);
        const tight = items.length === 1 && !multi ? true : !multi && chance(0.7);
        return kind === 5
          ? bullet_list.create({ tight, bullet: pick(["-", "*", "+"]) }, items)
          : ordered_list.create({ tight, order: pick([1, 1, 3]), delimiter: pick([".", ")"]) }, items);
      }
      default:
        return paragraph.create(null, inline(true));
    }
  }

  function blocks(depth: number, count: number): PMNode[] {
    return Array.from({ length: count }, () => block(depth));
  }

  return scriptSchema.topNodeType.create(null, blocks(0, 1 + Math.floor(random() * 5)));
}

describe("fuzz: PM -> Markdown -> PM", () => {
  it("2500 documentos aleatorios sobreviven a guardar y reabrir", () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 2500; seed += 1) {
      const doc = fuzzDoc(seed);
      try {
        doc.check();
        const markdown = docToMarkdown(doc);
        const reparsed = markdownToDoc(markdown);
        const expected = shape(doc);
        if (shape(reparsed) !== expected) {
          failures.push(`seed ${seed}\n--- md ---\n${markdown}\n--- esperado ---\n${expected}\n--- obtenido ---\n${shape(reparsed)}`);
        } else if (docToMarkdown(reparsed) !== markdown) {
          failures.push(`seed ${seed}: el texto exportado no es idempotente`);
        }
      } catch (error) {
        failures.push(`seed ${seed}: ${(error as Error).message}`);
      }
      if (failures.length >= 3) break;
    }
    expect(failures.join("\n\n")).toBe("");
  }, 30_000);
});
