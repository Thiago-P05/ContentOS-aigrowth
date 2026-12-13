import { createHash } from "node:crypto";

// A stable URL label, not an authorization token. Resolve only against allowed accounts.
export function libraryAccountLabel(id: string) {
  return createHash("sha256").update("library:" + id).digest("hex").slice(0, 16);
}

export function resolveLibraryAccount(accounts: { id: string }[], value?: string) {
  if (!value || value === "all") return "all";
  return accounts.find(({ id }) => libraryAccountLabel(id) === value || id === value)?.id ?? "all";
}
