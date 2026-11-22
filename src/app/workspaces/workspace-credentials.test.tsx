import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CREDENTIAL_KEYS, type CredentialKey, type CredentialStatus } from "@/lib/workspace-credential-types";
import { WorkspaceCredentials, applySavedKeys } from "./workspace-credentials";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function status(configured: readonly CredentialKey[] = []): CredentialStatus {
  return Object.fromEntries(CREDENTIAL_KEYS.map((key) => [key, { configured: configured.includes(key) }])) as CredentialStatus;
}
const snapshot = (workspaceId = A, configured: readonly CredentialKey[] = ["TIKTOK_CLIENT_KEY"]) => ({
  workspaceId,
  phase: "ready" as const,
  status: status(configured),
  error: null,
});

describe("applySavedKeys (what a confirmed 204 changes)", () => {
  it("marks only the saved keys of the workspace the save was made for", () => {
    const before = snapshot();
    const after = applySavedKeys(before, A, ["INSTAGRAM_CLIENT_ID", "OPENROUTER_API_KEY_ANALYSIS"]);
    expect(Object.entries(after.status ?? {}).filter(([, entry]) => entry.configured).map(([key]) => key)).toEqual([
      "INSTAGRAM_CLIENT_ID",
      "TIKTOK_CLIENT_KEY",
      "OPENROUTER_API_KEY_ANALYSIS",
    ]);
    expect(after.workspaceId).toBe(A);
    expect(after.phase).toBe("ready");
    // Not mutated in place, and untouched entries keep their identity.
    expect(before.status.INSTAGRAM_CLIENT_ID.configured).toBe(false);
    expect(after.status?.YOUTUBE_CLIENT_ID).toBe(before.status.YOUTUBE_CLIENT_ID);
  });

  it("does nothing when the snapshot belongs to another workspace (a save finishing after a switch)", () => {
    const other = snapshot(B);
    expect(applySavedKeys(other, A, ["INSTAGRAM_CLIENT_ID"])).toBe(other);
    expect(other.status.INSTAGRAM_CLIENT_ID.configured).toBe(false);
  });

  it("does not invent a status that was never loaded", () => {
    const loading = { workspaceId: A, phase: "loading" as const, status: null, error: null };
    expect(applySavedKeys(loading, A, ["INSTAGRAM_CLIENT_ID"])).toBe(loading);
    const failed = { workspaceId: A, phase: "error" as const, status: null, error: "x" };
    expect(applySavedKeys(failed, A, ["INSTAGRAM_CLIENT_ID"])).toBe(failed);
  });

  it("leaves everything as it was for an empty save", () => {
    const before = snapshot();
    expect(applySavedKeys(before, A, []).status).toEqual(before.status);
  });
});

describe("WorkspaceCredentials (SSR)", () => {
  it("renders the section in its loading state: the status is fetched in the browser, never guessed on the server", () => {
    const html = renderToStaticMarkup(<WorkspaceCredentials workspaceId={A} workspaceName="Marca A" onStale={() => {}} onSaved={() => {}} />);
    expect(html).toContain('data-slot="workspace-credentials"');
    expect(html).toContain("Cargando credenciales…");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("Guardada");
    expect(html).not.toContain("No guardada");
    expect(html).not.toContain("<input");
  });
});

describe("browser safety of the credentials UI sources", () => {
  const read = (name: string) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8");
  const files = [
    "./credentials-model.ts",
    "./credentials-api.ts",
    "./credentials-view.tsx",
    "./workspace-credentials.tsx",
    "../../components/workspaces/workspace-credentials-form.tsx",
  ];
  const codeOf = (file: string) =>
    read(file)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
  const importsOf = (source: string) => [...source.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gm)].map((match) => match[1]);

  it("never imports `server-only` or the server credentials module (only the shared key types)", () => {
    for (const file of files) {
      const source = codeOf(file);
      expect(source, file).not.toMatch(/server-only/);
      const imports = importsOf(source);
      expect(imports, file).not.toContain("@/lib/workspace-credentials");
      expect(imports, file).not.toContain("@/lib/secure");
      expect(imports.filter((specifier) => specifier.startsWith("@/lib/") && specifier !== "@/lib/utils"), file).toEqual(
        imports.filter((specifier) => specifier === "@/lib/workspace-credential-types"),
      );
    }
  });

  it("never touches storage, cookies or the console, and never reads the URL", () => {
    for (const file of files) {
      const code = codeOf(file);
      expect(code, file).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|console\.|window\.location|location\.(search|href|hash)|useSearchParams/);
    }
  });

  it("keeps credential inputs unnamed and never reveals a typed value (type=password only)", () => {
    const form = read("../../components/workspaces/workspace-credentials-form.tsx");
    expect(form).toMatch(/type="password"/);
    expect(form).not.toMatch(/type="text"/);
    expect(form).not.toMatch(/\sname=\{?["']?[a-z]/i);
  });
});
