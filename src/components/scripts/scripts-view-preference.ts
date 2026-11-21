import { useSyncExternalStore } from "react";

export type ScriptsView = "table" | "kanban";

export const SCRIPTS_VIEW_STORAGE_KEY = "content-os:scripts-view:v1";
export const DEFAULT_SCRIPTS_VIEW: ScriptsView = "table";

type ViewStorage = Pick<Storage, "getItem" | "setItem">;

export function parseScriptsView(value: unknown): ScriptsView | null {
  return value === "table" || value === "kanban" ? value : null;
}

// Acceder a `window.localStorage` ya puede lanzar (storage bloqueado, modo restringido), por eso todo va en try/catch.
function getBrowserStorage(): ViewStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readStoredScriptsView(storage: ViewStorage | null = getBrowserStorage()): ScriptsView | null {
  if (!storage) return null;
  try {
    return parseScriptsView(storage.getItem(SCRIPTS_VIEW_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeStoredScriptsView(view: ScriptsView, storage: ViewStorage | null = getBrowserStorage()) {
  if (!storage) return false;
  try {
    storage.setItem(SCRIPTS_VIEW_STORAGE_KEY, view);
    return true;
  } catch {
    return false;
  }
}

// Si el storage no se puede escribir, la elección vive en memoria para sobrevivir a reaperturas dentro de la sesión.
let memoryView: ScriptsView | null = null;
const listeners = new Set<() => void>();

function getSnapshot(): ScriptsView {
  return memoryView ?? readStoredScriptsView() ?? DEFAULT_SCRIPTS_VIEW;
}

// El servidor (y la hidratación) siempre parten de la vista por defecto; el valor guardado se aplica después.
function getServerSnapshot(): ScriptsView {
  return DEFAULT_SCRIPTS_VIEW;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== SCRIPTS_VIEW_STORAGE_KEY) return;
    memoryView = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Solo se llama desde una acción explícita de la persona usuaria; nunca al montar. */
export function setScriptsView(view: ScriptsView) {
  if (parseScriptsView(view) === null || view === getSnapshot()) return;
  memoryView = writeStoredScriptsView(view) ? null : view;
  listeners.forEach((listener) => listener());
}

export function useScriptsView(): [ScriptsView, (view: ScriptsView) => void] {
  return [useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot), setScriptsView];
}
