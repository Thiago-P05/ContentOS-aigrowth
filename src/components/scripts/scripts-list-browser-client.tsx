import { hydrateRoot } from "react-dom/client";
import { FixtureApp, type FixtureState } from "./scripts-list-browser-app";

type FixtureRequest = { url: string; method: string; body: Record<string, unknown> | null };
type FixtureWindow = typeof window & {
  requests: FixtureRequest[];
  recoverableErrors: string[];
};
const fixture = window as FixtureWindow;
fixture.requests = [];
fixture.recoverableErrors = [];

// El estado inicial viaja en el HTML del servidor para que la hidratación coincida con lo renderizado.
const state = JSON.parse(document.getElementById("fixture-state")!.textContent ?? "{}") as FixtureState;

// Registra cada petición de la UI y la deja pasar al backend efímero en memoria del harness (que decide qué escenario usar).
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : null;
  fixture.requests.push({ url, method: init?.method ?? "GET", body });
  const headers = new Headers(init?.headers);
  headers.set("x-fixture-scenario", state.scenario);
  return nativeFetch(input, { ...init, headers });
};

// Hidratación real sobre el HTML renderizado en el servidor: cualquier desajuste queda registrado.
hydrateRoot(document.getElementById("app")!, <FixtureApp state={state} />, {
  onRecoverableError: (error) => fixture.recoverableErrors.push(error instanceof Error ? error.message : String(error)),
});
