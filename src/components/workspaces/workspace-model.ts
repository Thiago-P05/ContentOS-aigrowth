/**
 * Pure helpers and shared types for the workspace UI components.
 *
 * Nothing here touches the DOM, the network or any API contract, so it is safe
 * to import from both server and client components. The limits below are UI
 * hints only: the backend must enforce its own validation.
 */

export const WORKSPACE_NAME_MIN_LENGTH = 1;
export const WORKSPACE_NAME_MAX_LENGTH = 80;

/** 2 MiB. Keep in sync with whatever the upload endpoint enforces. */
export const WORKSPACE_LOGO_MAX_BYTES = 2 * 1024 * 1024;
/** SVG is deliberately excluded: it can embed scripts and external references. */
export const WORKSPACE_LOGO_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
/** Value for `<input type="file" accept>`. */
export const WORKSPACE_LOGO_ACCEPT = WORKSPACE_LOGO_MIME_TYPES.join(",");

export type WorkspaceSummary = {
  id: string;
  name: string;
  /** Same-origin path (`/...`) or `https:` URL. Anything else is ignored. */
  logoUrl?: string | null;
};

export type WorkspaceNameValidation = { ok: true; name: string } | { ok: false; message: string };

/**
 * Validates a workspace name the way the form does: trimmed, 1–80 characters.
 * Length is measured in UTF-16 code units (`String#length`), the strictest
 * common measure, so a name accepted here is never rejected for being too long
 * by a backend that counts differently.
 */
export function validateWorkspaceName(value: string): WorkspaceNameValidation {
  const name = value.trim();
  if (name.length < WORKSPACE_NAME_MIN_LENGTH) {
    return { ok: false, message: "Escribí un nombre para tu espacio de trabajo." };
  }
  if (name.length > WORKSPACE_NAME_MAX_LENGTH) {
    return { ok: false, message: `Usá ${WORKSPACE_NAME_MAX_LENGTH} caracteres como máximo.` };
  }
  return { ok: true, name };
}

/** Minimal shape of a `File`, so validation is testable without the DOM. */
export type WorkspaceLogoFileLike = { name: string; type: string; size: number };

export type WorkspaceLogoValidation = { ok: true } | { ok: false; message: string };

const EXTENSION_MIME: Record<string, (typeof WORKSPACE_LOGO_MIME_TYPES)[number]> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

function fileExtension(name: string) {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

/**
 * Client-side pre-check for a logo file (type, size). It improves feedback but
 * does not replace server-side validation of the actual file contents.
 */
export function validateWorkspaceLogoFile(file: WorkspaceLogoFileLike): WorkspaceLogoValidation {
  const type = file.type.trim().toLowerCase();
  const extension = fileExtension(file.name);

  if (type === "image/svg+xml" || extension === "svg" || extension === "svgz") {
    return { ok: false, message: "No se admiten archivos SVG. Subí un PNG, JPG o WebP." };
  }

  // Some systems report an empty MIME type; only then fall back to the extension.
  const effectiveType = type === "" ? EXTENSION_MIME[extension] : type;
  if (!effectiveType || !(WORKSPACE_LOGO_MIME_TYPES as readonly string[]).includes(effectiveType)) {
    return { ok: false, message: "Formato no admitido. Subí un PNG, JPG o WebP." };
  }

  if (file.size <= 0) {
    return { ok: false, message: "El archivo está vacío." };
  }
  if (file.size > WORKSPACE_LOGO_MAX_BYTES) {
    return { ok: false, message: "El logo pesa más de 2 MB. Elegí uno más liviano." };
  }
  return { ok: true };
}

const MAX_URL_LENGTH = 2048;
// Control characters, whitespace and backslashes are never valid in a URL we accept.
const FORBIDDEN_URL_CHARS = /[\u0000-\u001f\u007f\s\\]/;
const SVG_PATH = /\.svgz?$/i;

/**
 * Decides whether a logo URL may be rendered in an `<img>`.
 *
 * Accepted: same-origin absolute paths (`/api/...`) and `https:` URLs without
 * embedded credentials. Rejected: protocol-relative (`//host`), `javascript:`,
 * `data:`, `http:`, `file:`, anything with whitespace/backslashes and SVG
 * paths. `blob:` URLs (local previews) are only accepted with `allowBlob`.
 */
export function isSafeLogoUrl(value: string | null | undefined, options: { allowBlob?: boolean } = {}): boolean {
  if (typeof value !== "string") return false;
  const url = value.trim();
  if (!url || url.length > MAX_URL_LENGTH || FORBIDDEN_URL_CHARS.test(url)) return false;

  if (url.startsWith("/")) {
    if (url.startsWith("//")) return false;
    const path = url.split(/[?#]/, 1)[0];
    return !SVG_PATH.test(path);
  }

  if (options.allowBlob && url.startsWith("blob:")) return true;

  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      !SVG_PATH.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

function firstLetterOrDigit(word: string) {
  return Array.from(word).find((char) => HAS_LETTER_OR_DIGIT.test(char));
}

/**
 * Initials for the logo fallback: first letter of the first two words, or the
 * first two letters of a single word. Falls back to the first character for
 * names made only of symbols/emoji, and to "?" for an empty name.
 */
export function getWorkspaceInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";

  const words = trimmed.split(/\s+/).filter((word) => HAS_LETTER_OR_DIGIT.test(word));
  let initials = "";
  if (words.length >= 2) {
    initials = [firstLetterOrDigit(words[0]), firstLetterOrDigit(words[1])].join("");
  } else if (words.length === 1) {
    initials = Array.from(words[0])
      .filter((char) => HAS_LETTER_OR_DIGIT.test(char))
      .slice(0, 2)
      .join("");
  }

  if (!initials) initials = Array.from(trimmed)[0] ?? "?";
  return initials.toLocaleUpperCase("es");
}
