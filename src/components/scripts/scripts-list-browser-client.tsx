import { hydrateRoot } from "react-dom/client";
import { FixtureApp } from "./scripts-list-browser-app";

type FixtureWindow = typeof window & {
  requests: Array<{ url: string; method: string; body: { action?: string; ids?: string[] } | null }>;
  recoverableErrors: string[];
};
const fixture = window as FixtureWindow;
fixture.requests = [];
fixture.recoverableErrors = [];

window.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const body = typeof init?.body === "string" ? JSON.parse(init.body) as { action?: string; ids?: string[] } : null;
  fixture.requests.push({ url, method: init?.method ?? "GET", body });
  if (url === "/api/scripts/bulk" && body?.action === "delete") {
    return new Response(JSON.stringify({ results: (body.ids ?? []).map((id) => ({ id, outcome: "deleted", assetCleanup: "not_needed" })) }), { status: 200 });
  }
  return new Response(JSON.stringify({ error: "No implementado en la fixture." }), { status: 404 });
};

// Hidratación real sobre el HTML renderizado en el servidor: cualquier desajuste queda registrado.
hydrateRoot(document.getElementById("app")!, <FixtureApp />, {
  onRecoverableError: (error) => fixture.recoverableErrors.push(error instanceof Error ? error.message : String(error)),
});
