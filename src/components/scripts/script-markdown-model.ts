/**
 * Modelo Markdown <-> ProseMirror del editor de guiones.
 *
 * - Parser: markdown-it (preset CommonMark, `html: false`) vía `prosemirror-markdown`.
 *   No existe un parser propio: sólo se mapean los tokens a un esquema acotado.
 * - Serializador: `MarkdownSerializerState` de `prosemirror-markdown`, extendido para
 *   los saltos de línea editoriales (equivalentes a `remark-breaks`), el escapado de
 *   inicio de línea y las listas adyacentes.
 *
 * Seguridad:
 * - HTML crudo nunca se interpreta: queda como texto literal (no se borra).
 * - Las imágenes Markdown nunca se cargan: se muestran como una referencia inline.
 * - `href` sólo se renderiza si el protocolo está permitido; el resto queda inerte
 *   pero se conserva en el documento y en la exportación.
 *
 * Este archivo no toca el DOM, así que se puede usar y testear en Node.
 */
import MarkdownIt from "markdown-it";
import { MarkdownParser, MarkdownSerializer, MarkdownSerializerState } from "prosemirror-markdown";
import { Fragment, Mark, Schema, Slice, type MarkSpec, type Node as PMNode, type NodeSpec } from "prosemirror-model";

// ---------------------------------------------------------------------------
// URLs seguras
// ---------------------------------------------------------------------------

const LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * Normaliza un destino de enlace externo (portapapeles, regla de entrada) y devuelve
 * `null` si no es seguro. Sólo http(s), mailto, tel y referencias relativas.
 */
export function normalizeLinkHref(raw: string): string | null {
  const value = raw.trim();
  if (!value || CONTROL_CHARS.test(value)) return null;
  const href = value.replace(/\\/g, "%5C").replace(/ /g, "%20");
  if (SCHEME.test(href)) {
    try {
      return LINK_PROTOCOLS.has(new URL(href).protocol) ? href : null;
    } catch {
      return null;
    }
  }
  try {
    new URL(href, "https://placeholder.invalid");
    return href;
  } catch {
    return null;
  }
}

/** `href` normalizado si se puede renderizar como enlace activo; `null` si debe quedar inerte. */
export function safeLinkHref(href: unknown): string | null {
  return typeof href === "string" ? normalizeLinkHref(href) : null;
}

/** ¿Se puede renderizar este `href` como enlace activo? */
export function isSafeLinkHref(href: unknown): boolean {
  return safeLinkHref(href) !== null;
}

function sanitizeLabel(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

// ---------------------------------------------------------------------------
// Esquema
// ---------------------------------------------------------------------------

const nodes: Record<string, NodeSpec> = {
  doc: { content: "block+" },
  paragraph: {
    content: "inline*",
    group: "block",
    parseDOM: [{ tag: "p" }],
    toDOM: () => ["p", 0],
  },
  blockquote: {
    content: "block+",
    group: "block",
    defining: true,
    parseDOM: [{ tag: "blockquote" }],
    toDOM: () => ["blockquote", 0],
  },
  horizontal_rule: {
    group: "block",
    parseDOM: [{ tag: "hr" }],
    toDOM: () => ["div", ["hr"]],
  },
  heading: {
    attrs: { level: { default: 1 } },
    // Sin hard_break: un encabezado ATX es de una sola línea.
    content: "(text | remote_image)*",
    group: "block",
    defining: true,
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level } })),
    toDOM: (node) => [`h${node.attrs.level}`, 0],
  },
  code_block: {
    content: "text*",
    marks: "",
    group: "block",
    code: true,
    defining: true,
    attrs: { params: { default: "" } },
    parseDOM: [{
      tag: "pre",
      preserveWhitespace: "full",
      getAttrs: (node) => ({ params: sanitizeLabel((node as HTMLElement).getAttribute("data-params")) }),
    }],
    toDOM: (node) => ["pre", node.attrs.params ? { "data-params": node.attrs.params } : {}, ["code", 0]],
  },
  ordered_list: {
    content: "list_item+",
    group: "block",
    attrs: { order: { default: 1 }, tight: { default: true }, delimiter: { default: "." } },
    parseDOM: [{
      tag: "ol",
      getAttrs: (node) => {
        const start = Number.parseInt((node as HTMLElement).getAttribute("start") ?? "", 10);
        return { order: Number.isFinite(start) && start >= 0 && start < 1_000_000_000 ? start : 1, tight: true, delimiter: "." };
      },
    }],
    toDOM: (node) => (node.attrs.order === 1 ? ["ol", 0] : ["ol", { start: node.attrs.order }, 0]),
  },
  bullet_list: {
    content: "list_item+",
    group: "block",
    attrs: { tight: { default: true }, bullet: { default: "-" } },
    parseDOM: [{ tag: "ul", getAttrs: () => ({ tight: true, bullet: "-" }) }],
    toDOM: () => ["ul", 0],
  },
  list_item: {
    content: "paragraph block*",
    defining: true,
    parseDOM: [{ tag: "li" }],
    toDOM: () => ["li", 0],
  },
  text: { group: "inline" },
  hard_break: {
    inline: true,
    group: "inline",
    selectable: false,
    parseDOM: [{ tag: "br" }],
    toDOM: () => ["br"],
  },
  // Imagen Markdown: se conserva la sintaxis pero nunca se pide la URL remota.
  remote_image: {
    inline: true,
    group: "inline",
    atom: true,
    draggable: false,
    attrs: { src: {}, alt: { default: "" }, title: { default: null } },
    parseDOM: [{
      tag: "span[data-remote-image]",
      getAttrs: (node) => {
        const element = node as HTMLElement;
        const src = element.getAttribute("data-src") ?? "";
        if (!isSafeImageSource(src)) return false;
        return { src, alt: sanitizeLabel(element.getAttribute("data-alt")), title: null };
      },
    }],
    toDOM: (node) => {
      const alt = sanitizeLabel(node.attrs.alt);
      return ["span", {
        class: "script-image-ref",
        "data-remote-image": "true",
        "data-src": node.attrs.src,
        "data-alt": alt,
        role: "img",
        "aria-label": alt ? `Imagen no cargada: ${alt}` : "Imagen no cargada",
      }, alt ? `Imagen: ${alt}` : "Imagen"];
    },
  },
};

const marks: Record<string, MarkSpec> = {
  link: {
    attrs: { href: {}, title: { default: null } },
    inclusive: false,
    parseDOM: [{
      tag: "a[href]",
      getAttrs: (node) => {
        const href = normalizeLinkHref((node as HTMLElement).getAttribute("href") ?? "");
        // Los títulos externos se descartan: se serializarían dentro de la sintaxis del enlace.
        return href ? { href, title: null } : false;
      },
    }],
    toDOM: (mark) => {
      const href = safeLinkHref(mark.attrs.href);
      return href
        ? ["a", { href, rel: "noopener noreferrer nofollow", target: "_blank", title: mark.attrs.title ?? undefined }, 0]
        // Protocolo no permitido: se muestra el texto sin destino activo.
        : ["a", { "data-inert-link": "true", title: mark.attrs.title ?? undefined }, 0];
    },
  },
  em: {
    parseDOM: [
      { tag: "i" },
      { tag: "em" },
      { style: "font-style=italic" },
      { style: "font-style=normal", clearMark: (mark) => mark.type.name === "em" },
    ],
    toDOM: () => ["em", 0],
  },
  strong: {
    parseDOM: [
      { tag: "strong" },
      // Google Docs envuelve todo en <b style="font-weight:normal">.
      { tag: "b", getAttrs: (node) => (node as HTMLElement).style.fontWeight !== "normal" && null },
      { style: "font-weight=400", clearMark: (mark) => mark.type.name === "strong" },
      { style: "font-weight", getAttrs: (value) => /^(bold(er)?|[5-9]\d{2,})$/.test(value as string) && null },
    ],
    toDOM: () => ["strong", 0],
  },
  code: {
    code: true,
    parseDOM: [{ tag: "code" }],
    toDOM: () => ["code", 0],
  },
};

export const scriptSchema = new Schema({ nodes, marks });

function isSafeImageSource(src: string): boolean {
  if (!src || CONTROL_CHARS.test(src) || /\s/.test(src) || /[<>]/.test(src)) return false;
  if (/^data:image\/(gif|png|jpeg|webp);/i.test(src)) return true;
  return normalizeLinkHref(src) !== null;
}

// ---------------------------------------------------------------------------
// Parser (Markdown -> ProseMirror)
// ---------------------------------------------------------------------------

// `html: false` es lo que impide que el HTML crudo se interprete; el preset trae `html: true`.
const tokenizer = MarkdownIt("commonmark", { html: false, linkify: false, typographer: false, breaks: false });

type MarkdownTokens = ConstructorParameters<typeof MarkdownParser>[2];
type TokenLike = { type: string; hidden?: boolean };

function listIsTight(tokens: readonly TokenLike[], index: number): boolean {
  for (let i = index + 1; i < tokens.length; i++) {
    if (tokens[i].type !== "list_item_open") return Boolean(tokens[i].hidden);
  }
  return false;
}

const parserTokens: MarkdownTokens = {
  blockquote: { block: "blockquote" },
  paragraph: { block: "paragraph" },
  list_item: { block: "list_item" },
  bullet_list: {
    block: "bullet_list",
    getAttrs: (token, stream, index) => ({ tight: listIsTight(stream, index), bullet: token.markup === "*" || token.markup === "+" ? token.markup : "-" }),
  },
  ordered_list: {
    block: "ordered_list",
    getAttrs: (token, stream, index) => ({
      order: Number.parseInt(String(token.attrGet("start") ?? "1"), 10) || (String(token.attrGet("start")) === "0" ? 0 : 1),
      tight: listIsTight(stream, index),
      delimiter: token.markup === ")" ? ")" : ".",
    }),
  },
  heading: { block: "heading", getAttrs: (token) => ({ level: Number.parseInt(token.tag.slice(1), 10) }) },
  code_block: { block: "code_block", noCloseToken: true },
  fence: { block: "code_block", getAttrs: (token) => ({ params: sanitizeLabel(token.info) }), noCloseToken: true },
  hr: { node: "horizontal_rule" },
  image: {
    node: "remote_image",
    getAttrs: (token) => ({ src: token.attrGet("src") ?? "", alt: token.content, title: token.attrGet("title") || null }),
  },
  // Los guiones usan saltos de línea simples como salto visible (igual que remark-breaks).
  softbreak: { node: "hard_break" },
  hardbreak: { node: "hard_break" },
  em: { mark: "em" },
  strong: { mark: "strong" },
  link: { mark: "link", getAttrs: (token) => ({ href: token.attrGet("href") ?? "", title: token.attrGet("title") || null }) },
  code_inline: { mark: "code", noCloseToken: true },
};

const parser = new MarkdownParser(scriptSchema, tokenizer, parserTokens);

/** Último recurso: nunca se pierde texto aunque el parser falle. */
function literalTextDoc(text: string): PMNode {
  const { paragraph, hard_break: hardBreak } = scriptSchema.nodes;
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .filter((chunk) => chunk.length > 0)
    .map((chunk) => {
      const inline: PMNode[] = [];
      chunk.split("\n").forEach((line, index) => {
        if (index > 0) inline.push(hardBreak.create());
        if (line) inline.push(scriptSchema.text(line));
      });
      return paragraph.create(null, inline);
    });
  return scriptSchema.topNodeType.create(null, blocks.length ? blocks : [paragraph.create()]);
}

export function markdownToDoc(markdown: string): PMNode {
  try {
    return parser.parse(markdown);
  } catch {
    return literalTextDoc(markdown);
  }
}

/** Texto plano -> Slice sin interpretar Markdown (pegado "como texto plano"). */
export function plainTextToSlice(text: string): Slice {
  const doc = literalTextDoc(text);
  return Slice.maxOpen(doc.content);
}

/** Markdown pegado -> Slice listo para insertar en la selección. */
export function markdownToSlice(text: string): Slice {
  const doc = markdownToDoc(text);
  if (doc.textContent === "" && doc.content.childCount === 1 && doc.firstChild?.content.size === 0) return Slice.empty;
  return Slice.maxOpen(doc.content);
}

export function isEmptyDoc(doc: PMNode): boolean {
  return doc.childCount === 1 && doc.firstChild!.type === scriptSchema.nodes.paragraph && doc.firstChild!.content.size === 0;
}

// ---------------------------------------------------------------------------
// Serializador (ProseMirror -> Markdown)
// ---------------------------------------------------------------------------

type NodeSerializers = ConstructorParameters<typeof MarkdownSerializer>[0];
type MarkSerializers = ConstructorParameters<typeof MarkdownSerializer>[1];

/**
 * Dependencia temporal de `prosemirror-markdown` 1.14.0: el constructor y los
 * campos `out`/`closed` son internals, no API estable. Revisar al actualizar la
 * versión; los tests no garantizan compatibilidad futura.
 */
interface SerializerInternals {
  out: string;
  closed: PMNode | null;
}
type StateConstructor = new (
  nodes: NodeSerializers,
  marks: MarkSerializers,
  options: { tightLists?: boolean; escapeExtraCharacters?: RegExp; hardBreakNodeName?: string; strict?: boolean },
) => MarkdownSerializerState & SerializerInternals;
const BaseState = MarkdownSerializerState as unknown as StateConstructor;

class ScriptSerializerState extends BaseState {
  /** Verdadero tras un salto de línea: la línea siguiente es inicio de línea Markdown. */
  afterBreak = false;
  inHeading = false;
  inAutolink = false;
  encodeTrailing = false;
  emDelimiter: "*" | "_" = "*";
  /** Marcador efectivo (`-`/`*`, `.`/`)`) con que se escribió cada lista, para alternarlo entre listas contiguas. */
  markers = new WeakMap<PMNode, string>();

  renderInline(parent: PMNode, fromBlockStart?: boolean) {
    this.afterBreak = false;
    super.renderInline(parent, fromBlockStart);
  }

  text(text: string, escape = true) {
    if (!escape) {
      // Delimitadores de marca y spans de código ya ocuparon la línea: deja de ser inicio de línea.
      if (text) this.afterBreak = false;
      super.text(text, false);
      return;
    }
    if (!text.includes("\n")) {
      super.text(text, true);
      return;
    }
    text.split("\n").forEach((line, index) => {
      if (index > 0) {
        super.text("\n", false);
        this.afterBreak = true;
      }
      super.text(line, true);
    });
  }

  esc(str: string, startOfLine = false) {
    const lineStart = startOfLine || this.afterBreak;
    if (/\S/.test(str)) this.afterBreak = false;
    // Entidades CommonMark preservan espacios y tabs sin convertir la línea en código
    // ni permitir que Markdown descarte la sangría o el espacio final.
    const leading = lineStart ? (str.match(/^[ \t]+/)?.[0] ?? "") : "";
    const rest = str.slice(leading.length);
    const trailing = this.encodeTrailing ? (rest.match(/[ \t]+$/)?.[0] ?? "") : "";
    const body = trailing ? rest.slice(0, -trailing.length) : rest;
    let value = super.esc(body, lineStart && !leading);
    if (lineStart) {
      value = value
        .replace(/^\+(?=[ \t]|$)/, "\\+")
        .replace(/^(\d{1,9})([.)])(?=[ \t]|$)/, "$1\\$2")
        .replace(/^(=+)([ \t]*)$/, "\\$1$2");
    }
    if (this.inHeading) value = value.replace(/(^|[ \t])(#+)([ \t]*)$/, "$1\\$2$3");
    // `<` evita HTML/autolinks accidentales; `&` sólo cuando formaría una entidad.
    value = value.replace(/<|&(?=#?[A-Za-z0-9]+;)/g, "\\$&");
    const entities = (spaces: string) => spaces.replace(/ /g, "&#32;").replace(/\t/g, "&#9;");
    return entities(leading) + value + entities(trailing);
  }
}

function isTightSafe(list: PMNode): boolean {
  if (!list.attrs.tight) return false;
  let safe = true;
  list.forEach((item) => {
    for (let i = 1; i < item.childCount; i++) {
      const type = item.child(i).type.name;
      if (type !== "bullet_list" && type !== "ordered_list") safe = false;
    }
  });
  return safe;
}

function withTightness(list: PMNode): PMNode {
  const tight = isTightSafe(list);
  return tight === Boolean(list.attrs.tight) ? list : list.type.create({ ...list.attrs, tight }, list.content, list.marks);
}

function backtickFence(text: string) {
  let longest = 0;
  for (const run of text.match(/`+/g) ?? []) longest = Math.max(longest, run.length);
  const needsPadding = /^`|`$/.test(text) || (/^ .* $/.test(text) && /[^ ]/.test(text));
  return { fence: "`".repeat(longest + 1), padding: needsPadding ? " " : "" };
}

function hasBlockBreakBefore(parent: PMNode, index: number): boolean {
  return index === 0 || parent.child(index - 1).type.name === "hard_break";
}

const nodeSerializers: NodeSerializers = {
  blockquote(state, node) {
    state.wrapBlock("> ", null, node, () => state.renderContent(node));
  },
  code_block(state, node) {
    // La valla debe ser más larga que cualquier racha de backticks del contenido.
    const longest = (node.textContent.match(/`{3,}/g) ?? []).reduce((max, run) => Math.max(max, run.length), 0);
    const fence = "`".repeat(Math.max(3, longest + 1));
    // El info string de una valla con backticks no puede contener backticks ni saltos.
    const params = String(node.attrs.params || "").replace(/[`\r\n]/g, "");
    state.write(`${fence}${params}\n`);
    state.text(node.textContent, false);
    state.write("\n");
    state.write(fence);
    state.closeBlock(node);
  },
  heading(state, node) {
    const script = state as ScriptSerializerState;
    state.write(`${"#".repeat(node.attrs.level)} `);
    script.inHeading = true;
    state.renderInline(node, false);
    script.inHeading = false;
    state.closeBlock(node);
  },
  horizontal_rule(state, node) {
    state.write("---");
    state.closeBlock(node);
  },
  bullet_list(state, node) {
    const script = state as ScriptSerializerState;
    let bullet = (node.attrs.bullet as string) || "-";
    // Dos listas contiguas con el mismo marcador se fusionarían al releer.
    if (script.closed?.type === node.type && script.markers.get(script.closed) === bullet) bullet = bullet === "-" ? "*" : "-";
    const list = withTightness(node);
    state.renderList(list, "  ", () => `${bullet} `);
    script.markers.set(list, bullet);
  },
  ordered_list(state, node) {
    const script = state as ScriptSerializerState;
    let delimiter = (node.attrs.delimiter as string) || ".";
    if (script.closed?.type === node.type && script.markers.get(script.closed) === delimiter) delimiter = delimiter === "." ? ")" : ".";
    const start = (node.attrs.order as number) ?? 1;
    const width = String(start + node.childCount - 1).length;
    const indent = " ".repeat(width + 2);
    const list = withTightness(node);
    state.renderList(list, indent, (i) => {
      const number = String(start + i);
      return `${" ".repeat(width - number.length)}${number}${delimiter} `;
    });
    script.markers.set(list, delimiter);
  },
  list_item(state, node) {
    state.renderContent(node);
  },
  paragraph(state, node) {
    state.renderInline(node);
    state.closeBlock(node);
  },
  remote_image(state, node) {
    const title = node.attrs.title ? ` "${String(node.attrs.title).replace(/"/g, '\\"')}"` : "";
    state.write(`![${state.esc(node.attrs.alt || "")}](${String(node.attrs.src).replace(/[()]/g, "\\$&")}${title})`);
  },
  hard_break(state, node, parent, index) {
    // Un salto final no es representable ni visible: se omite como hace el serializador base.
    let hasContentAfter = false;
    for (let i = index + 1; i < parent.childCount; i++) {
      if (parent.child(i).type !== node.type) {
        hasContentAfter = true;
        break;
      }
    }
    if (!hasContentAfter) return;
    // `\n` simple es el salto editorial; una línea en blanco partiría el párrafo, así que
    // los saltos consecutivos (o iniciales) usan la barra invertida de CommonMark.
    state.write(hasBlockBreakBefore(parent, index) ? "\\\n" : "\n");
    (state as ScriptSerializerState).afterBreak = true;
  },
  text(state, node) {
    // Dentro de un autolink `<url>` no rigen los escapes con barra invertida.
    state.text(node.text!, !(state as ScriptSerializerState).inAutolink);
  },
};

const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * `_` para el énfasis, salvo que toque una letra o dígito por fuera (énfasis dentro de una
 * palabra): ahí CommonMark sólo admite `*`. Usar caracteres distintos para `em` (`_`) y
 * `strong` (`**`) evita rachas de delimitadores adyacentes (`****`) que se parsean distinto.
 */
const MARK_ORDER = Object.keys(scriptSchema.marks);
const markRank = (mark: Mark) => MARK_ORDER.indexOf(mark.type.name);

function emphasisDelimiter(state: ScriptSerializerState, mark: Mark, parent: PMNode, index: number): "*" | "_" {
  // El carácter previo es el último ya escrito (cierres de marca y espacios expulsados incluidos).
  const leftChar = Array.from(state.out.slice(-2)).pop() ?? "";
  const first = parent.child(index);
  let end = index;
  while (end < parent.childCount && mark.isInSet(parent.child(end).marks)) end += 1;
  const last = parent.child(end - 1);
  const next = end < parent.childCount ? parent.child(end) : null;
  const previousMarks = index > 0 ? parent.child(index - 1).marks : [];

  // Marcas abiertas después del énfasis (o a la vez pero anidadas dentro) quedan por encima en la pila:
  // al cerrar el énfasis hay que cerrarlas y reabrirlas, y eso deja un delimitador pegado.
  const above = (other: Mark) => !other.isInSet(first.marks) || (!other.isInSet(previousMarks) && markRank(other) > markRank(mark));
  const others = last.marks.filter((other) => other.type !== mark.type);
  const delimiterFollows =
    others.some((other) => !above(other) && !(next && other.isInSet(next.marks))) || // marca inferior que cierra después
    others.some((other) => above(other) && next && other.isInSet(next.marks)) || // marca superior que se cierra y reabre
    Boolean(next && next.marks.some((nextMark) => !nextMark.isInSet(last.marks))); // el siguiente abre otra marca

  let rightChar = "";
  if (last.isText && /\s$/.test(last.text!)) rightChar = " ";
  else if (delimiterFollows) rightChar = "*";
  else if (next) rightChar = next.isText ? Array.from(next.text!)[0] ?? "" : " ";
  return WORD_CHAR.test(leftChar) || WORD_CHAR.test(rightChar) ? "*" : "_";
}

const markSerializers: MarkSerializers = {
  em: {
    open(state, mark, parent, index) {
      const script = state as ScriptSerializerState;
      script.emDelimiter = emphasisDelimiter(script, mark, parent, index);
      return script.emDelimiter;
    },
    close(state) {
      return (state as ScriptSerializerState).emDelimiter;
    },
    mixable: true,
    expelEnclosingWhitespace: true,
  },
  strong: { open: "**", close: "**", mixable: true, expelEnclosingWhitespace: true },
  link: {
    open(state, mark, parent, index) {
      const script = state as ScriptSerializerState;
      script.inAutolink = isPlainUrl(mark, parent, index);
      return script.inAutolink ? "<" : "[";
    },
    close(state, mark) {
      const script = state as ScriptSerializerState;
      const wasAutolink = script.inAutolink;
      script.inAutolink = false;
      if (wasAutolink) return ">";
      const title = mark.attrs.title ? ` "${String(mark.attrs.title).replace(/"/g, '\\"')}"` : "";
      return `](${String(mark.attrs.href).replace(/[()"]/g, "\\$&")}${title})`;
    },
    mixable: true,
  },
  code: {
    open(_state, _mark, parent, index) {
      const { fence, padding } = backtickFence(parent.child(index).text ?? "");
      return fence + padding;
    },
    close(_state, _mark, parent, index) {
      const { fence, padding } = backtickFence(parent.child(index - 1).text ?? "");
      return padding + fence;
    },
    escape: false,
  },
};

/** Un enlace cuyo texto es exactamente su URL se serializa como autolink `<url>`. */
function isPlainUrl(link: Mark, parent: PMNode, index: number): boolean {
  const href = link.attrs.href;
  if (link.attrs.title || typeof href !== "string" || !/^\w+:/.test(href)) return false;
  const content = parent.child(index);
  if (!content.isText || content.text !== href || !link.eq(content.marks[content.marks.length - 1])) return false;
  return index === parent.childCount - 1 || !link.isInSet(parent.child(index + 1).marks);
}

/**
 * Error recuperable: conservar el documento editado en memoria y no guardar el
 * Markdown candidato. El editor debe informar al usuario, nunca ocultar el error.
 */
export class ScriptMarkdownSerializationError extends Error {
  readonly code = "SCRIPT_MARKDOWN_UNREPRESENTABLE";

  constructor() {
    super("El documento contiene formato o contenido que no puede guardarse en Markdown sin pérdida.");
    this.name = "ScriptMarkdownSerializationError";
  }
}

/** Sólo los marcadores de lista son presentación; tight afecta al HTML resultante. */
function equivalentContent(a: PMNode, b: PMNode): boolean {
  if (a.type !== b.type || a.text !== b.text || !Mark.sameSet(a.marks, b.marks) || a.childCount !== b.childCount) return false;
  const attrs = (node: PMNode) => {
    const copy = { ...node.attrs };
    if (node.type.name === "bullet_list" || node.type.name === "ordered_list") {
      delete copy.bullet;
      delete copy.delimiter;
    }
    return copy;
  };
  const left = attrs(a);
  const right = attrs(b);
  if (Object.keys(left).length !== Object.keys(right).length ||
      Object.keys(left).some((key) => left[key] !== right[key])) return false;
  for (let i = 0; i < a.childCount; i++) {
    if (!equivalentContent(a.child(i), b.child(i))) return false;
  }
  return true;
}

/**
 * Snapshot de persistencia, no una transacción: no reemplazar el documento vivo.
 * Si CommonMark no representa el estado exacto, se omiten párrafos sin contenido
 * ni marcas, ítems vacíos al final de listas y saltos finales sin marcas; los
 * saltos internos se conservan. En un ítem no vacío se mantiene el primer
 * párrafo requerido por el esquema. Títulos, imágenes, separadores y código no
 * se borran, ni siquiera vacíos.
 */
function normalizeTransientBlocks(doc: PMNode): PMNode {
  function normalize(node: PMNode): PMNode | null {
    if (node.isText || node.isLeaf) return node;
    if (node.type === scriptSchema.nodes.paragraph) {
      let end = node.childCount;
      while (end > 0 && node.child(end - 1).type === scriptSchema.nodes.hard_break &&
             node.child(end - 1).marks.length === 0) end--;
      if (end === 0 && node.marks.length === 0) return null;
      const children: PMNode[] = [];
      for (let i = 0; i < end; i++) children.push(node.child(i));
      return node.copy(Fragment.fromArray(children));
    }
    const children: PMNode[] = [];
    node.forEach((child, _offset, index) => {
      const normalized = normalize(child);
      if (normalized) children.push(normalized);
      else if (node.type === scriptSchema.nodes.list_item && index === 0) {
        children.push(child.copy(Fragment.empty));
      }
    });
    if (node.type === scriptSchema.nodes.bullet_list || node.type === scriptSchema.nodes.ordered_list) {
      // Un ítem vacío interior puede afectar la numeración: nunca se elimina.
      while (children.length) {
        const item = children[children.length - 1];
        const first = item.firstChild;
        if (item.marks.length || item.childCount !== 1 || !first ||
            first.type !== scriptSchema.nodes.paragraph || first.content.size || first.marks.length) break;
        children.pop();
      }
    }
    if (!children.length) {
      if (node.type === scriptSchema.topNodeType) return node.copy(Fragment.from(scriptSchema.nodes.paragraph.create()));
      if (node.marks.length === 0 && (
        node.type === scriptSchema.nodes.blockquote ||
        node.type === scriptSchema.nodes.bullet_list ||
        node.type === scriptSchema.nodes.ordered_list
      )) return null;
    }
    return node.copy(Fragment.fromArray(children));
  }
  return normalize(doc)!;
}

/**
 * Retorna un snapshot CommonMark o lanza ScriptMarkdownSerializationError.
 * Primero intenta preservar el documento íntegro; si no es representable, aplica
 * sólo la normalización transitoria indicada arriba y vuelve a verificar el reparse.
 * La UI debe serializar únicamente cambios de documento (no selección), conservar
 * el PM vivo y manejar el error sin guardar ni descartar ediciones.
 */
export function docToMarkdown(doc: PMNode): string {
  // Mantener Markdown legible para el caso habitual; si el parser descarta
  // espacios finales se intenta de nuevo con entidades antes de rechazar.
  for (const candidate of [doc, normalizeTransientBlocks(doc)]) {
    for (const encodeTrailing of [false, true]) {
      const state = new ScriptSerializerState(nodeSerializers, markSerializers, { tightLists: true });
      state.encodeTrailing = encodeTrailing;
      state.renderContent(candidate);
      const markdown = state.out;
      if (equivalentContent(candidate, markdownToDoc(markdown))) return markdown;
    }
  }
  throw new ScriptMarkdownSerializationError();
}
