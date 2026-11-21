import { EditorState, Selection, TextSelection, type Plugin, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { describe, expect, it, vi } from "vitest";
import {
  createClipboardProps,
  createScriptPlugins,
  htmlHasStructure,
  imageFromClipboard,
  shouldPasteAsMarkdown,
  type ClipboardLike,
} from "./script-editor-plugins";
import { docToMarkdown, markdownToDoc, scriptSchema } from "./script-markdown-model";

const isMac = typeof navigator !== "undefined" && /Mac|iP(hone|[oa]d)/.test(navigator.platform);

class FakeView {
  state: EditorState;
  composing = false;

  constructor(markdown = "") {
    this.state = EditorState.create({
      doc: markdownToDoc(markdown),
      plugins: createScriptPlugins({ placeholder: "Escribí" }),
    });
    this.state = this.state.apply(this.state.tr.setSelection(Selection.atEnd(this.state.doc)));
  }

  dispatch = (tr: Transaction) => {
    this.state = this.state.apply(tr);
  };

  get asView() {
    return this as unknown as EditorView;
  }

  get markdown() {
    return docToMarkdown(this.state.doc);
  }

  /** Escribe como el navegador: primero las reglas de entrada, si no inserta el carácter. */
  type(text: string) {
    for (const char of text) {
      const { from, to } = this.state.selection;
      const handled = this.state.plugins.some((plugin: Plugin) => plugin.props.handleTextInput?.call(plugin, this.asView, from, to, char, () => this.state.tr.insertText(char, from, to)));
      if (!handled) this.dispatch(this.state.tr.insertText(char, from, to));
    }
    return this;
  }

  key(key: string, modifiers: { shift?: boolean; mod?: boolean } = {}) {
    const event = {
      type: "keydown",
      key,
      keyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : ({ Backspace: 8, Enter: 13, Tab: 9 } as Record<string, number>)[key],
      shiftKey: Boolean(modifiers.shift),
      ctrlKey: Boolean(modifiers.mod) && !isMac,
      metaKey: Boolean(modifiers.mod) && isMac,
      altKey: false,
      preventDefault() {},
    } as unknown as KeyboardEvent;
    return this.state.plugins.some((plugin: Plugin) => plugin.props.handleKeyDown?.call(plugin, this.asView, event));
  }

  selectAll() {
    this.dispatch(this.state.tr.setSelection(TextSelection.create(this.state.doc, 1, this.state.doc.content.size - 1)));
  }
}

function blockTypes(view: FakeView) {
  const types: string[] = [];
  view.state.doc.forEach((node) => types.push(node.type.name));
  return types;
}

describe("reglas de entrada de bloque (como Notion, en el mismo lugar)", () => {
  it("`## ` convierte el bloque vacío en H2 y se sigue escribiendo ahí", () => {
    const view = new FakeView().type("## ");
    expect(blockTypes(view)).toEqual(["heading"]);
    expect(view.state.doc.firstChild!.attrs.level).toBe(2);
    view.type("Hola");
    expect(view.markdown).toBe("## Hola");
    expect(view.state.selection.$from.parent.type.name).toBe("heading");
    expect(view.state.selection.$from.parent.textContent).toBe("Hola");
  });

  it.each([
    ["# ", 1],
    ["### ", 3],
    ["###### ", 6],
  ])("`%s` crea un título de nivel %i", (typed, level) => {
    const view = new FakeView().type(typed);
    expect(view.state.doc.firstChild!.type.name).toBe("heading");
    expect(view.state.doc.firstChild!.attrs.level).toBe(level);
  });

  it("no convierte siete `#`, ni `#` sin espacio, ni a mitad de párrafo", () => {
    expect(blockTypes(new FakeView().type("####### "))).toEqual(["paragraph"]);
    expect(blockTypes(new FakeView().type("#hola"))).toEqual(["paragraph"]);
    const mid = new FakeView().type("texto ## ");
    expect(blockTypes(mid)).toEqual(["paragraph"]);
    expect(mid.state.doc.textContent).toBe("texto ## ");
  });

  it("no convierte tras un salto de línea dentro del mismo párrafo", () => {
    const view = new FakeView("uno\ndos");
    view.dispatch(view.state.tr.insertText(" ", view.state.selection.from));
    view.state = view.state.apply(view.state.tr.delete(view.state.selection.from - 1, view.state.selection.from));
    // Cursor al inicio de la línea posterior al salto
    const afterBreak = view.state.doc.firstChild!.child(0).nodeSize + 1 + 1;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, afterBreak)));
    view.type("## ");
    expect(blockTypes(view)).toEqual(["paragraph"]);
  });

  it.each(["- ", "* ", "+ "])("`%s` crea una lista con viñetas compacta", (typed) => {
    const view = new FakeView().type(typed).type("uno");
    expect(blockTypes(view)).toEqual(["bullet_list"]);
    expect(view.state.doc.firstChild!.attrs).toMatchObject({ tight: true, bullet: "-" });
    expect(view.markdown).toBe("- uno");
  });

  it("`1. ` y `3. ` crean listas numeradas con su número inicial", () => {
    expect(new FakeView().type("1. ").state.doc.firstChild!.attrs.order).toBe(1);
    const view = new FakeView().type("3. ").type("tres");
    expect(view.state.doc.firstChild!.attrs).toMatchObject({ order: 3, tight: true });
    expect(view.markdown).toBe("3. tres");
  });

  it("`> ` crea una cita", () => {
    const view = new FakeView().type("> ").type("cita");
    expect(blockTypes(view)).toEqual(["blockquote"]);
    expect(view.markdown).toBe("> cita");
  });

  it("`---` crea un separador y deja el cursor en un párrafo nuevo para seguir", () => {
    const view = new FakeView().type("---");
    expect(blockTypes(view)).toEqual(["horizontal_rule", "paragraph"]);
    expect(view.state.selection.$from.parent.type.name).toBe("paragraph");
    expect(view.state.selection.$from.index(0)).toBe(1);
    view.type("después");
    expect(view.markdown).toBe("---\n\ndespués");
  });

  it("`---` no reemplaza un párrafo con más texto ni se aplica dentro de una lista", () => {
    const withText = new FakeView("texto");
    withText.dispatch(withText.state.tr.setSelection(TextSelection.create(withText.state.doc, 1)));
    withText.type("---");
    expect(blockTypes(withText)).toEqual(["paragraph"]);
    expect(withText.state.doc.textContent).toBe("---texto");
    const inList = new FakeView().type("- ").type("---");
    expect(blockTypes(inList)).toEqual(["bullet_list"]);
    expect(inList.state.doc.textContent).toBe("---");
  });
});

describe("reglas de entrada de énfasis, código y enlaces", () => {
  it("`**negrita**` quita los asteriscos, marca el texto y lo que sigue no hereda la marca", () => {
    const view = new FakeView().type("hola **mundo**");
    expect(view.state.doc.textContent).toBe("hola mundo");
    expect(view.markdown).toBe("hola **mundo**");
    view.type(" fin");
    expect(view.markdown).toBe("hola **mundo** fin");
  });

  it("`*cursiva*`, `_cursiva_`, `__negrita__` y `` `código` `` se convierten", () => {
    expect(new FakeView().type("a *b*").markdown).toBe("a _b_");
    expect(new FakeView().type("a _b_").markdown).toBe("a _b_");
    expect(new FakeView().type("a __b__").markdown).toBe("a **b**");
    const code = new FakeView().type("usa `npm i`");
    expect(code.state.doc.textContent).toBe("usa npm i");
    expect(code.markdown).toBe("usa `npm i`");
  });

  it("escribir `**` no se confunde con cursiva mientras se tipea", () => {
    const view = new FakeView().type("**fuerte*");
    expect(view.state.doc.textContent).toBe("**fuerte*");
    view.type("*");
    expect(view.state.doc.textContent).toBe("fuerte");
    expect(view.markdown).toBe("**fuerte**");
  });

  it.each([
    "snake_case_name",
    "2 * 3 * 4",
    "a*b",
    "usa **",
    "x_ y _z",
  ])("no convierte texto que sólo parece énfasis: %j", (text) => {
    const view = new FakeView().type(text);
    expect(view.state.doc.textContent).toBe(text);
    let marked = false;
    view.state.doc.descendants((node) => {
      if (node.marks.length) marked = true;
    });
    expect(marked).toBe(false);
  });

  it("`* ` al inicio crea una lista antes de escribir el resto", () => {
    const view = new FakeView().type("* nada *");
    expect(blockTypes(view)).toEqual(["bullet_list"]);
    expect(view.state.doc.textContent).toBe("nada *");
  });

  it("al cerrar código inline se convierte inmediatamente, aunque después se escriba otro backtick", () => {
    const view = new FakeView().type("`vacío``");
    expect(view.state.doc.textContent).toBe("vacío`");
    expect(view.state.doc.firstChild!.firstChild!.marks.some((mark) => mark.type.name === "code")).toBe(true);
  });

  it("no aplica reglas de énfasis dentro de código en línea", () => {
    const view = new FakeView("`abc`");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    view.dispatch(view.state.tr.insertText("*x", view.state.selection.from));
    view.type("*");
    expect(view.state.doc.textContent).toContain("*x*");
  });

  it("`[texto](https://...)` crea un enlace seguro", () => {
    const view = new FakeView().type("ver [la guía](https://example.com/guia)");
    expect(view.state.doc.textContent).toBe("ver la guía");
    expect(view.markdown).toBe("ver [la guía](https://example.com/guia)");
  });

  it("`[texto](javascript:...)` no crea un enlace: queda como texto", () => {
    const view = new FakeView().type("[x](javascript:alert(1))");
    expect(view.state.doc.textContent).toBe("[x](javascript:alert(1))");
    view.state.doc.descendants((node) => expect(node.marks.some((mark) => mark.type.name === "link")).toBe(false));
  });
});

describe("IME y composición", () => {
  it("no dispara reglas mientras hay una composición en curso", () => {
    const view = new FakeView();
    view.composing = true;
    const { from, to } = view.state.selection;
    const handled = view.state.plugins.some((plugin: Plugin) => plugin.props.handleTextInput?.call(plugin, view.asView, from, to, "#", () => view.state.tr.insertText("#", from, to)));
    expect(handled).toBe(false);
    view.dispatch(view.state.tr.insertText("## ", from, to));
    // Texto compuesto literal "## ": al terminar la composición se evalúa la regla.
    expect(view.state.doc.textContent).toBe("## ");
    view.composing = false;
    const plugin = view.state.plugins.find((candidate: Plugin) => candidate.props.handleDOMEvents?.compositionend)!;
    vi.useFakeTimers();
    plugin.props.handleDOMEvents!.compositionend!.call(plugin, view.asView, {} as CompositionEvent);
    vi.runAllTimers();
    vi.useRealTimers();
    expect(blockTypes(view)).toEqual(["heading"]);
  });
});

describe("atajos de teclado", () => {
  it("una edición que agrega un segundo párrafo vuelve suelta la lista en una transacción explícita", () => {
    const { bullet_list: list, list_item: item, paragraph: p } = scriptSchema.nodes;
    const original = scriptSchema.topNodeType.create(null, list.create({ tight: true }, [
      item.create(null, p.create(null, scriptSchema.text("uno"))),
    ]));
    const state = EditorState.create({ doc: original, plugins: createScriptPlugins({ placeholder: "" }) });
    const result = state.applyTransaction(state.tr.insert(7, p.create(null, scriptSchema.text("dos"))));
    expect(result.transactions.length).toBe(2);
    expect(result.state.doc.firstChild!.attrs.tight).toBe(false);
    expect(() => docToMarkdown(result.state.doc)).not.toThrow();
  });
  it("Backspace justo después de una conversión la deshace y devuelve el texto literal", () => {
    const view = new FakeView().type("## ");
    expect(blockTypes(view)).toEqual(["heading"]);
    expect(view.key("Backspace")).toBe(true);
    expect(blockTypes(view)).toEqual(["paragraph"]);
    expect(view.state.doc.textContent).toBe("## ");
  });

  it("Backspace al inicio de un título lo devuelve a párrafo conservando el texto", () => {
    const view = new FakeView("## Título");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    expect(view.key("Backspace")).toBe(true);
    expect(blockTypes(view)).toEqual(["paragraph"]);
    expect(view.markdown).toBe("Título");
  });

  it("Enter después de un título crea un párrafo debajo para seguir", () => {
    const view = new FakeView().type("## Hola");
    view.key("Enter");
    view.type("texto");
    expect(blockTypes(view)).toEqual(["heading", "paragraph"]);
    expect(view.markdown).toBe("## Hola\n\ntexto");
  });

  it("Shift+Enter inserta un salto editorial; en un título parte el bloque", () => {
    const view = new FakeView().type("uno");
    view.key("Enter", { shift: true });
    view.type("dos");
    expect(view.markdown).toBe("uno\ndos");
    const heading = new FakeView().type("## Tít");
    heading.key("Enter", { shift: true });
    expect(blockTypes(heading)).toEqual(["heading", "paragraph"]);
  });

  it("```lang + Enter crea un bloque de código con su lenguaje", () => {
    const view = new FakeView().type("```ts");
    expect(blockTypes(view)).toEqual(["paragraph"]);
    expect(view.key("Enter")).toBe(true);
    expect(blockTypes(view)).toEqual(["code_block"]);
    expect(view.state.doc.firstChild!.attrs.params).toBe("ts");
    view.type("const a = 1");
    expect(view.markdown).toBe("```ts\nconst a = 1\n```");
  });

  it("Enter en una lista crea otro ítem y en uno vacío sale de la lista", () => {
    const view = new FakeView().type("- uno");
    view.key("Enter");
    view.type("dos");
    expect(view.markdown).toBe("- uno\n- dos");
    view.key("Enter");
    expect(view.key("Enter")).toBe(true);
    expect(blockTypes(view)).toEqual(["bullet_list", "paragraph"]);
  });

  it("Ctrl/Cmd+B e I alternan negrita y cursiva sobre la selección", () => {
    const view = new FakeView("hola mundo");
    view.selectAll();
    view.key("b", { mod: true });
    expect(view.markdown).toBe("**hola mundo**");
    view.key("b", { mod: true });
    expect(view.markdown).toBe("hola mundo");
    view.key("i", { mod: true });
    expect(view.markdown).toBe("_hola mundo_");
  });

  it("Ctrl/Cmd+Z deshace y Ctrl/Cmd+Y rehace lo escrito", () => {
    const view = new FakeView().type("hola");
    expect(view.markdown).toBe("hola");
    expect(view.key("z", { mod: true })).toBe(true);
    expect(view.markdown).toBe("");
    expect(view.key("y", { mod: true })).toBe(true);
    expect(view.markdown).toBe("hola");
    view.key("z", { mod: true });
    expect(view.key("z", { shift: true, mod: true })).toBe(true);
    expect(view.markdown).toBe("hola");
  });

  it("Ctrl/Cmd+Z también deshace una conversión de Markdown", () => {
    const view = new FakeView().type("## Hola");
    expect(view.markdown).toBe("## Hola");
    while (view.markdown !== "") view.key("z", { mod: true });
    expect(view.markdown).toBe("");
  });

  it("Tab no es una trampa de teclado: fuera de una lista, o en el primer ítem, deja pasar el foco", () => {
    expect(new FakeView().type("texto").key("Tab")).toBe(false);
    expect(new FakeView().type("- uno").key("Tab")).toBe(false);
    const view = new FakeView().type("- uno");
    view.key("Enter");
    view.type("dos");
    expect(view.key("Tab")).toBe(true);
    expect(view.markdown).toBe("- uno\n  - dos");
    expect(view.key("Tab", { shift: true })).toBe(true);
    expect(view.markdown).toBe("- uno\n- dos");
  });

  it("no captura Ctrl/Cmd+S: lo maneja el guardado del panel", () => {
    expect(new FakeView().type("x").key("s", { mod: true })).toBe(false);
  });
});

describe("pegado y arrastre defensivos", () => {
  function clipboard(data: Record<string, string>, extras: Partial<ClipboardLike> = {}): ClipboardLike {
    return { getData: (format) => data[format] ?? "", types: Object.keys(data), files: [], items: [], ...extras };
  }

  const image = new File(["x"], "captura.png", { type: "image/png" });

  it("intercepta HTML externo antes de que ProseMirror lo parsee o cargue recursos", () => {
    const props = createClipboardProps(() => undefined);
    const view = new FakeView();
    const event = {
      clipboardData: clipboard({ "text/plain": "## Título", "text/html": '<h2>Título</h2><img src="https://example.com/a.png">' }),
      preventDefault: vi.fn(),
    } as unknown as ClipboardEvent;
    expect(props.handleDOMEvents.paste(view.asView, event)).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(view.markdown).toBe("## Título");
  });

  it("detecta una imagen en `files` o en `items`", () => {
    expect(imageFromClipboard(clipboard({}, { files: [image] }))).toBe(image);
    expect(imageFromClipboard(clipboard({}, { items: [{ type: "image/png", getAsFile: () => image }] }))).toBe(image);
    expect(imageFromClipboard(clipboard({ "text/plain": "x" }))).toBeNull();
  });

  it("el HTML con estructura se respeta; el HTML sin estructura de editores de código se trata como Markdown", () => {
    expect(htmlHasStructure("<h2>Hola</h2><p>x</p>")).toBe(true);
    expect(htmlHasStructure("<meta charset='utf-8'><b style=\"font-weight:normal\">x</b>")).toBe(true);
    expect(htmlHasStructure('<div style="color:#fff"><span>## Hola</span><br><span>- uno</span></div>')).toBe(false);
    expect(shouldPasteAsMarkdown(clipboard({ "text/plain": "## Hola" }))).toBe(true);
    expect(shouldPasteAsMarkdown(clipboard({ "text/plain": "## Hola", "text/html": '<div><span>## Hola</span></div>' }))).toBe(true);
    expect(shouldPasteAsMarkdown(clipboard({ "text/plain": "Hola", "text/html": "<h2>Hola</h2>" }))).toBe(false);
    expect(shouldPasteAsMarkdown(clipboard({ "text/html": "<h2>Hola</h2>" }))).toBe(false);
  });

  function pasteEvent(data: ClipboardLike) {
    return { clipboardData: data, preventDefault: vi.fn() } as unknown as ClipboardEvent & { preventDefault: ReturnType<typeof vi.fn> };
  }

  it("una imagen pegada va al flujo de adjuntos y nunca se inserta en el texto", () => {
    const onImage = vi.fn();
    const props = createClipboardProps(() => onImage);
    const view = new FakeView("texto");
    const event = pasteEvent(clipboard({ "text/plain": "ignorado" }, { files: [image] }));
    expect(props.handlePaste(view.asView, event)).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(onImage).toHaveBeenCalledWith(image);
    expect(view.markdown).toBe("texto");
  });

  it("sin permiso de adjuntos la imagen se descarta sin tocar el texto", () => {
    const props = createClipboardProps(() => undefined);
    const view = new FakeView("texto");
    expect(props.handlePaste(view.asView, pasteEvent(clipboard({}, { files: [image] })))).toBe(true);
    expect(view.markdown).toBe("texto");
  });

  it("pega Markdown de un editor de código como contenido formateado y conserva el cursor al final", () => {
    const props = createClipboardProps(() => undefined);
    const view = new FakeView();
    const event = pasteEvent(clipboard({ "text/plain": "## Título\n\n- uno\n- dos\n\n**fuerte**", "text/html": '<div style="font-family:monospace"><span>## Título</span></div>' }));
    expect(props.handlePaste(view.asView, event)).toBe(true);
    expect(view.markdown).toBe("## Título\n\n- uno\n- dos\n\n**fuerte**");
    view.type(" fin");
    expect(view.markdown).toBe("## Título\n\n- uno\n- dos\n\n**fuerte** fin");
  });

  it("deja que ProseMirror resuelva el HTML con estructura y el texto sin HTML", () => {
    const props = createClipboardProps(() => undefined);
    const view = new FakeView();
    expect(props.handlePaste(view.asView, pasteEvent(clipboard({ "text/plain": "x", "text/html": "<h2>x</h2>" })))).toBe(false);
    expect(props.handlePaste(view.asView, pasteEvent(clipboard({ "text/plain": "## x" })))).toBe(false);
  });

  it("clipboardTextParser interpreta Markdown salvo en pegado como texto plano", () => {
    const props = createClipboardProps(() => undefined);
    const formatted = props.clipboardTextParser("## Hola\n\n**x**", undefined, false);
    expect(formatted.content.child(0).type.name).toBe("heading");
    const plain = props.clipboardTextParser("## Hola\n\n**x**", undefined, true);
    expect(plain.content.child(0).type.name).toBe("paragraph");
    expect(plain.content.textBetween(0, plain.content.size, "|")).toBe("## Hola|**x**");
  });

  it("Ctrl/Cmd+Shift+V pega como texto plano aunque haya HTML débil", () => {
    const props = createClipboardProps(() => undefined);
    const view = new FakeView();
    props.handleDOMEvents.keydown(view.asView, { key: "V", ctrlKey: true, metaKey: false, shiftKey: true } as KeyboardEvent);
    const event = pasteEvent(clipboard({ "text/plain": "## x", "text/html": "<div>## x</div>" }));
    expect(props.handlePaste(view.asView, event)).toBe(false);
    // El pedido se consume: el siguiente pegado normal vuelve a interpretar Markdown.
    expect(props.handlePaste(view.asView, pasteEvent(clipboard({ "text/plain": "## x", "text/html": "<div>## x</div>" })))).toBe(true);
  });

  it("soltar archivos nunca navega: se previene y la imagen se sube como adjunto", () => {
    const onImage = vi.fn();
    const props = createClipboardProps(() => onImage);
    const preventDefault = vi.fn();
    const handled = props.handleDrop(new FakeView().asView, { dataTransfer: { files: [new File(["x"], "a.pdf", { type: "application/pdf" }), image] }, preventDefault } as unknown as DragEvent);
    expect(handled).toBe(true);
    expect(preventDefault).toHaveBeenCalled();
    expect(onImage).toHaveBeenCalledWith(image);
    expect(props.handleDrop(new FakeView().asView, { dataTransfer: { files: [] }, preventDefault } as unknown as DragEvent)).toBe(false);
  });
});

describe("placeholder", () => {
  it("sólo se decora el documento vacío", () => {
    const plugin = createScriptPlugins({ placeholder: "Escribí el guion" }).filter((candidate) => candidate.props.decorations).at(-1)!;
    const empty = EditorState.create({ doc: markdownToDoc(""), plugins: [plugin] });
    const filled = EditorState.create({ doc: markdownToDoc("hola"), plugins: [plugin] });
    expect(plugin.props.decorations!.call(plugin, empty)).not.toBeNull();
    expect(plugin.props.decorations!.call(plugin, filled)).toBeNull();
    expect(scriptSchema.topNodeType.name).toBe("doc");
  });
});
