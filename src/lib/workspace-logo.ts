import "server-only";

export const MAX_WORKSPACE_LOGO_BYTES = 2 * 1024 * 1024;
export const WORKSPACE_LOGO_BUCKET = "workspace-logos";

export function workspaceLogoPath(id: string) {
  return `${id}/logo`;
}

/** Identify the declared image container without relying on a filename. */
export function workspaceLogoMime(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  if (bytes.length >= 8 &&
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, index) => bytes[index] === value)) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 12 &&
      [0x52, 0x49, 0x46, 0x46].every((value, index) => bytes[index] === value) &&
      [0x57, 0x45, 0x42, 0x50].every((value, index) => bytes[index + 8] === value)) {
    return "image/webp";
  }
  return null;
}
