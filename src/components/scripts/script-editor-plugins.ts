/**
 * Interacción estilo Notion del editor de guiones: reglas de entrada Markdown ("## " -> título),
 * atajos de teclado, historial, placeholder, enlaces y pegado defensivo.
 *
 * Todo lo que no necesita DOM está acá y se testea en Node (ver `script-editor-plugins.test.ts`).
 */
import { baseKeymap, chainCommands, newlineInCode, setBlockType, splitBlock, toggleMark } from "prosemirror-commands";
import { gapCursor } from "prosemirror-gapcursor";
import { history, redo, undo } from "prosemirror-history";
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import { Fragment, Slice, type Attrs, type MarkType } from "prosemirror-model";
import { liftListItem, sinkListItem, splitListItem } from "prosemirror-schema-list";
import { Plugin, TextSelection, type Command } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import {
  isEmptyDoc,
  markdownToSlice,
  normalizeLinkHref,
  plainTextToSlice,
  safeLinkHref,
  scriptSchema,
} from "./script-markdown-model";

const { paragraph, heading, blockquote, bullet_list, ordered_list, list_item, code_block, horizontal_rule, hard_break } = scriptSchema.nodes;
const { strong, em, code, link } = scriptSchema.marks;

// ---------------------------------------------------------------------------
// Reglas de entrada
// ---------------------------------------------------------------------------

/**
 * Convierte `<abre>texto<cierra>` en una marca sin tocar el formato interno ya aplicado:
 * quita los delimitadores y marca el rango. `prefix` (grupo 1) es el carácter previo que no
 * forma parte de la marca. El último carácter tipeado todavía no está en el documento.
 */
function markInputRule(regexp: RegExp, markType: MarkType) {
  return new InputRule(
    regexp,
    (state, match, start, end) => {
      const [, prefix, delimiter, inner] = match;
      const openFrom = start + prefix.length;
      const innerFrom = openFrom + delimiter.length;
      const innerTo = innerFrom + inner.length;
      const tr = state.tr;
      // El último delimitador de cierre es el carácter tipeado; sólo existen en el doc `length - 1` de ellos.
      tr.delete(innerTo, end);
      tr.delete(openFrom, innerFrom);
      tr.addMark(openFrom, openFrom + inner.length, markType.create());
      // Que lo que se escriba a continuación no herede la marca.
      tr.removeStoredMark(markType);
      return tr;
    },
    { inCodeMark: false },
  );
}

const linkInputRule = new InputRule(
  /(^|[^!\\])(\[)([^\]￼]+)\]\(([^)\s￼]+)\)$/,
  (state, match, start, end) => {
    const [, prefix, , text, url] = match;
    const href = normalizeLinkHref(url);
    if (!href) return null;
    const openFrom = start + prefix.length;
    const textFrom = openFrom + 1;
    const textTo = textFrom + text.length;
    const tr = state.tr;
    tr.delete(textTo, end); // "](url" (el ")" tipeado no está en el documento)
    tr.delete(openFrom, textFrom); // "["
    tr.addMark(openFrom, openFrom + text.length, link.create({ href, title: null }));
    tr.removeStoredMark(link);
    return tr;
  },
  { inCodeMark: false },
);

const horizontalRuleInputRule = new InputRule(/^(?:---|___)$/, (state, _match, start, end) => {
  const $start = state.doc.resolve(start);
  // Sólo reemplaza un párrafo cuyo contenido termina en el cursor: no se pierde texto.
  if ($start.parent.type !== paragraph || end !== $start.end()) return null;
  const replacement = Fragment.from([horizontal_rule.create(), paragraph.create()]);
  if (!$start.node(-1).canReplace($start.index(-1), $start.indexAfter(-1), replacement)) return null;
  const tr = state.tr.replaceWith($start.before(), $start.after(), replacement);
  return tr.setSelection(TextSelection.create(tr.doc, $start.before() + horizontal_rule.create().nodeSize + 1));
});

export function createScriptInputRules(): InputRule[] {
  const list = (nodeType: typeof bullet_list | typeof ordered_list, attrs: Attrs | ((match: RegExpMatchArray) => Attrs)) =>
    wrappingInputRule(nodeType === bullet_list ? /^\s*([-+*])\s$/ : /^(\d{1,9})\.\s$/, nodeType, attrs);

  return [
    textblockTypeInputRule(/^(#{1,6})\s$/, heading, (match) => ({ level: match[1].length })),
    wrappingInputRule(/^\s*>\s$/, blockquote),
    list(bullet_list, { tight: true, bullet: "-" }),
    list(ordered_list, (match) => ({ order: Number.parseInt(match[1], 10), tight: true, delimiter: "." })),
    horizontalRuleInputRule,
    // `**x**` y `__x__` antes que `*x*` y `_x_`: la negrita no debe interpretarse como énfasis.
    markInputRule(/(^|[^\\*])(\*\*)([^\s*￼](?:[^*￼]*[^\s*￼])?)\*\*$/, strong),
    markInputRule(/(^|[^\\\p{L}\p{N}_])(__)([^\s_￼](?:[^_￼]*[^\s_￼])?)__$/u, strong),
    markInputRule(/(^|[^\\*])(\*)([^\s*￼](?:[^*￼]*[^\s*￼])?)\*$/, em),
    // `_` no abre énfasis dentro de una palabra (snake_case_name).
    markInputRule(/(^|[^\\\p{L}\p{N}_])(_)([^\s_￼](?:[^_￼]*[^\s_￼])?)_$/u, em),
    markInputRule(/(^|[^\\`])(`)([^`￼]+)`$/, code),
    linkInputRule,
  ];
}

// ---------------------------------------------------------------------------
// Comandos de teclado
// ---------------------------------------------------------------------------

/** Backspace al inicio de un título o bloque de código lo devuelve a párrafo (como Notion). */
export const resetBlockAtStart: Command = (state, dispatch) => {
  const { $cursor } = state.selection as TextSelection;
  if (!$cursor || $cursor.parentOffset > 0) return false;
  if ($cursor.parent.type !== heading && $cursor.parent.type !== code_block) return false;
  return setBlockType(paragraph)(state, dispatch);
};

/** "```lang" + Enter convierte el párrafo en un bloque de código (el lenguaje queda en `params`). */
export const fenceOnEnter: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  const parent = $from.parent;
  if (!empty || parent.type !== paragraph || $from.parentOffset !== parent.content.size) return false;
  const match = /^```([\w+#.-]{0,30})$/.exec(parent.textContent);
  if (!match || parent.childCount !== 1) return false;
  if (!$from.node(-1).canReplaceWith($from.index(-1), $from.indexAfter(-1), code_block)) return false;
  if (dispatch) {
    const start = $from.start();
    const tr = state.tr.delete(start, $from.end());
    tr.setBlockType(start, start, code_block, { params: match[1] });
    dispatch(tr.scrollIntoView());
  }
  return true;
};

/** Shift+Enter: salto de línea editorial dentro del bloque (no aplica en títulos). */
export const insertHardBreak: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if (!$from.parent.canReplaceWith($from.index(), $from.indexAfter(), hard_break)) return false;
  if (dispatch) dispatch(state.tr.replaceSelectionWith(hard_break.create()).scrollIntoView());
  return true;
};

export function createScriptKeymaps(): Plugin[] {
  return [
    keymap({
      "Mod-z": undo,
      "Mod-y": redo,
      "Shift-Mod-z": redo,
      "Mod-b": toggleMark(strong),
      "Mod-i": toggleMark(em),
      "Mod-e": toggleMark(code),
      Backspace: chainCommands(undoInputRule, resetBlockAtStart),
      Enter: chainCommands(fenceOnEnter, splitListItem(list_item)),
      "Shift-Enter": chainCommands(newlineInCode, insertHardBreak, splitBlock),
      // Tab sólo sangra ítems de lista; en cualquier otro lugar deja pasar el foco (no es una trampa de teclado).
      Tab: sinkListItem(list_item),
      "Shift-Tab": liftListItem(list_item),
    }),
    keymap(baseKeymap),
  ];
}

// ---------------------------------------------------------------------------
// Placeholder y enlaces
// ---------------------------------------------------------------------------

function placeholderPlugin(text: string) {
  return new Plugin({
    props: {
      decorations(state) {
        if (!isEmptyDoc(state.doc)) return null;
        return DecorationSet.create(state.doc, [
          Decoration.node(0, state.doc.firstChild!.nodeSize, { "data-placeholder": text, class: "is-empty" }),
        ]);
      },
    },
  });
}

/** Clic simple edita; Ctrl/Cmd+clic abre el enlace (sólo si su protocolo es seguro). */
function linkClickPlugin() {
  return new Plugin({
    props: {
      handleDOMEvents: {
        click(view, event) {
          const target = event.target;
          if (!(target instanceof Element)) return false;
          const anchor = target.closest("a[href]");
          if (!anchor || !view.dom.contains(anchor)) return false;
          // Un <a> con href en contenteditable puede navegar: nunca durante la edición.
          event.preventDefault();
          if (event.ctrlKey || event.metaKey) {
            const href = safeLinkHref(anchor.getAttribute("href"));
            if (href) window.open(href, "_blank", "noopener,noreferrer");
          }
          return false;
        },
      },
    },
  });
}

// A compact list cannot represent multiple text blocks in one item. When an
// editing operation creates that structure, explicitly make the live list loose.
function loosenEditedLists() {
  return new Plugin({
    appendTransaction(transactions, _oldState, state) {
      if (!transactions.some((tr) => tr.docChanged)) return null;
      const tr = state.tr;
      state.doc.descendants((node, pos) => {
        if ((node.type !== bullet_list && node.type !== ordered_list) || !node.attrs.tight) return;
        let needsLoose = false;
        node.forEach((item) => {
          for (let i = 1; i < item.childCount; i++) {
            const child = item.child(i);
            if (child.type !== bullet_list && child.type !== ordered_list && (child.content.size > 0 || child.isLeaf)) needsLoose = true;
          }
        });
        if (needsLoose) tr.setNodeMarkup(pos, undefined, { ...node.attrs, tight: false });
      });
      return tr.docChanged ? tr : null;
    },
  });
}

export function createScriptPlugins(options: { placeholder: string }): Plugin[] {
  return [
    inputRules({ rules: createScriptInputRules() }),
    ...createScriptKeymaps(),
    history({ newGroupDelay: 500 }),
    loosenEditedLists(),
    gapCursor(),
    placeholderPlugin(options.placeholder),
    linkClickPlugin(),
  ];
}

// ---------------------------------------------------------------------------
// Pegado y arrastre defensivos
// ---------------------------------------------------------------------------

export type ClipboardLike = {
  files?: ArrayLike<File> | null;
  items?: ArrayLike<{ type: string; getAsFile(): File | null }> | null;
  types?: ArrayLike<string> | null;
  getData(format: string): string;
};

export function imageFromClipboard(data: ClipboardLike): File | null {
  const fromFiles = Array.from(data.files ?? []).find((file) => file.type.startsWith("image/"));
  if (fromFiles) return fromFiles;
  return (
    Array.from(data.items ?? [])
      .find((item) => item.type.startsWith("image/"))
      ?.getAsFile() ?? null
  );
}

/** El HTML trae estructura propia (títulos, listas, énfasis, enlaces...) que conviene respetar. */
export function htmlHasStructure(html: string): boolean {
  return /<\s*(h[1-6]|ul|ol|li|blockquote|pre|table|strong|b|em|i|a|hr)(\s|>|\/)/i.test(html);
}

/**
 * Editores de texto/código (VS Code, terminales) copian HTML sin estructura junto al texto real.
 * Ahí el contenido útil es el texto plano, que se interpreta como Markdown.
 */
export function shouldPasteAsMarkdown(data: ClipboardLike): boolean {
  const text = data.getData("text/plain");
  if (!text) return false;
  const html = data.getData("text/html");
  return !html || !htmlHasStructure(html) || Array.from(data.types ?? []).includes("vscode-editor-data");
}

export function createClipboardProps(getImageHandler: () => ((file: File) => void) | undefined) {
  // Ctrl/Cmd+Shift+V pide "pegar como texto plano": respetarlo aunque haya HTML débil.
  let plainPasteRequested = false;
  return {
    clipboardTextParser: (text: string, _context: unknown, plain: boolean) =>
      plain ? plainTextToSlice(text) : markdownToSlice(text),
    handleDOMEvents: {
      keydown: (_view: EditorView, event: Event) => {
        const keyboard = event as KeyboardEvent;
        if ((keyboard.ctrlKey || keyboard.metaKey) && keyboard.key.toLowerCase() === "v") plainPasteRequested = keyboard.shiftKey;
        return false;
      },
      // ProseMirror parses clipboard HTML *before* handlePaste. Intercept at
      // the DOM boundary so pasted <img>/<iframe> cannot initiate requests.
      paste: (view: EditorView, event: Event) => {
        const clipboard = (event as ClipboardEvent).clipboardData;
        const plain = plainPasteRequested;
        plainPasteRequested = false;
        event.preventDefault();
        if (!clipboard) return true;
        const image = imageFromClipboard(clipboard);
        if (image) {
          getImageHandler()?.(image);
          return true;
        }
        const text = clipboard.getData("text/plain");
        if (!text) return true;
        const tr = view.state.selection.$from.parent.type.spec.code
          ? view.state.tr.insertText(text)
          : view.state.tr.replaceSelection(plain ? plainTextToSlice(text) : markdownToSlice(text)).setStoredMarks([]);
        view.dispatch(tr.scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste"));
        return true;
      },
      drop: (view: EditorView, event: Event) => {
        // Internal moves are already schema-backed. Do not parse external HTML.
        if (view.dragging) return false;
        const data = (event as DragEvent).dataTransfer;
        event.preventDefault();
        if (!data) return true;
        const image = Array.from(data.files).find((file) => file.type.startsWith("image/"));
        if (image) getImageHandler()?.(image);
        else if (!data.files.length) {
          const text = data.getData("text/plain");
          if (text) view.dispatch(view.state.tr.replaceSelection(markdownToSlice(text)).scrollIntoView().setMeta("uiEvent", "drop"));
        }
        return true;
      },
    },
    handlePaste: (view: EditorView, event: ClipboardEvent) => {
      const data = event.clipboardData;
      const wasPlain = plainPasteRequested;
      plainPasteRequested = false;
      if (!data) return false;
      const image = imageFromClipboard(data);
      if (image) {
        // Una imagen pegada va al flujo de adjuntos, nunca al texto del guion.
        event.preventDefault();
        getImageHandler()?.(image);
        return true;
      }
      if (wasPlain || view.state.selection.$from.parent.type.spec.code || !shouldPasteAsMarkdown(data)) return false;
      if (!data.getData("text/html")) return false; // sólo texto: lo resuelve `clipboardTextParser`
      event.preventDefault();
      const slice: Slice = markdownToSlice(data.getData("text/plain"));
      view.dispatch(view.state.tr.replaceSelection(slice).setStoredMarks([]).scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste"));
      return true;
    },
    handleDrop: (_view: EditorView, event: DragEvent) => {
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (!files.length) return false;
      // Soltar un archivo nunca debe navegar fuera de la app; una imagen se sube como adjunto.
      event.preventDefault();
      const image = files.find((file) => file.type.startsWith("image/"));
      if (image) getImageHandler()?.(image);
      return true;
    },
  };
}
