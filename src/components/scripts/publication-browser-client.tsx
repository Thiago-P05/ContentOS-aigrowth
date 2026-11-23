import { hydrateRoot } from "react-dom/client";
import { FixtureApp, type FixtureState } from "./scripts-list-browser-app";

// Cliente de la fixture del panel «Publicar»: hidrata la misma app del listado de guiones. A diferencia del cliente
// del listado, no reescribe nada: la red real (el servidor efímero del harness) es la que registra qué llegó.
type FixtureWindow = typeof window & { recoverableErrors: string[] };
const fixture = window as FixtureWindow;
fixture.recoverableErrors = [];

const state = JSON.parse(document.getElementById("fixture-state")!.textContent ?? "{}") as FixtureState;

hydrateRoot(document.getElementById("app")!, <FixtureApp state={state} />, {
  onRecoverableError: (error) => fixture.recoverableErrors.push(error instanceof Error ? error.message : String(error)),
});
