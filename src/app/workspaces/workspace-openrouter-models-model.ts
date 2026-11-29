/**
 * Pure model for the «Modelos de OpenRouter» section of a workspace: what the endpoint returns, how
 * it is validated, which options each picker offers, and how the local state moves after a load or
 * a confirmed save. No React, no network and no `server-only` (only the shared id length limit).
 *
 * Rules that run through everything here:
 *  - A model is NOT a credential and saving a key does NOT choose a model: nothing in this module
 *    reads or writes keys, and the two tasks (analysis, transcription) never share a value.
 *  - `null` always means «use the default»; the default's id travels from the server, never from here.
 *  - A saved model is always kept as an option, even if the catalog does not list it (catalog down,
 *    or the model was withdrawn): the user must still be able to see it, keep it or reset to default.
 *  - Only what the server confirmed becomes «saved»: a draft is never promoted by itself.
 */

import { MAX_OPENROUTER_MODEL_ID_LENGTH } from "@/lib/ai/openrouter-catalog";

export type ModelTask = "analysis" | "transcription";
export const MODEL_TASKS: readonly ModelTask[] = ["analysis", "transcription"];

export type ModelOption = { id: string; name: string };
/** `null` = use the default. */
export type ModelSelection = Record<ModelTask, string | null>;
export type ModelDefaults = Record<ModelTask, string>;
export type ModelCatalog = Record<ModelTask, readonly ModelOption[]>;
/** The operations of a PATCH: only the tasks that changed. */
export type ModelPatch = Partial<ModelSelection>;

export type ModelsPayload = {
  settings: ModelSelection;
  defaults: ModelDefaults;
  /** `null` when the server could not load the catalog: nothing new can be chosen then. */
  catalog: ModelCatalog | null;
};

export const APPLIES_TO_NEW_MESSAGE = "Los cambios se aplican a nuevos análisis y transcripciones; no reprocesan lo guardado.";
export const NOT_EXECUTED_HERE_MESSAGE = "Los modelos quedan guardados; este espacio todavía no ejecuta análisis ni transcripción.";

/** The value of the «Predeterminado» option. Safe as a sentinel: a real model id is never empty. */
export const DEFAULT_OPTION_VALUE = "";

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The same rule the server applies to an id: a non-empty, trimmed string of bounded length. */
export function isModelId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_OPENROUTER_MODEL_ID_LENGTH && value === value.trim();
}

function parseSelection(value: unknown): ModelSelection | null {
  if (!isRecord(value)) return null;
  const { analysis, transcription } = value;
  if ((analysis !== null && !isModelId(analysis)) || (transcription !== null && !isModelId(transcription))) return null;
  return { analysis, transcription };
}

function parseDefaults(value: unknown): ModelDefaults | null {
  if (!isRecord(value)) return null;
  const { analysis, transcription } = value;
  return isModelId(analysis) && isModelId(transcription) ? { analysis, transcription } : null;
}

/** One list from the catalog: malformed entries and repeated ids are dropped, never repaired. */
function parseOptions(value: unknown): ModelOption[] | null {
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  const options: ModelOption[] = [];
  for (const raw of value) {
    if (!isRecord(raw) || !isModelId(raw.id) || typeof raw.name !== "string" || !raw.name.trim() || seen.has(raw.id)) continue;
    seen.add(raw.id);
    options.push({ id: raw.id, name: raw.name.trim() });
  }
  return options;
}

/**
 * Strict parser of `GET /api/workspaces/{id}/openrouter-models`. The structure must be exactly the
 * documented one (`settings`, `defaults` and `catalog`, the last one possibly `null`), otherwise the
 * whole payload is rejected: a half-read answer would show a made-up «Predeterminado».
 * Extra properties are ignored, never read, never rendered.
 */
export function parseModelsPayload(body: unknown): ModelsPayload | null {
  if (!isRecord(body)) return null;
  const settings = parseSelection(body.settings);
  const defaults = parseDefaults(body.defaults);
  if (!settings || !defaults || !("catalog" in body)) return null;
  if (body.catalog === null) return { settings, defaults, catalog: null };
  if (!isRecord(body.catalog)) return null;
  const analysis = parseOptions(body.catalog.analysis);
  const transcription = parseOptions(body.catalog.transcription);
  if (!analysis || !transcription) return null;
  return { settings, defaults, catalog: { analysis, transcription } };
}

// ---------------------------------------------------------------------------
// Search and picker options
// ---------------------------------------------------------------------------

/** Lower-case and accent-insensitive, so «gemini», «Géminí» and «GEMINI» find the same model. */
export function normalizeSearch(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Every word typed must appear in the name or in the id. An empty query keeps everything. */
export function filterOptions(options: readonly ModelOption[], query: string): ModelOption[] {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...options];
  return options.filter((option) => {
    const haystack = normalizeSearch(`${option.name} ${option.id}`);
    return terms.every((term) => haystack.includes(term));
  });
}

export type PickerOptionKind = "default" | "catalog" | "unlisted";
export type PickerOption = { value: string; label: string; kind: PickerOptionKind };

export type PickerInput = {
  /** `null` when the catalog could not be loaded. */
  catalog: readonly ModelOption[] | null;
  /** What the server has saved (`null` = default). */
  saved: string | null;
  /** What is selected now (`null` = default). */
  draft: string | null;
  defaultId: string;
  query: string;
};

export function defaultOptionLabel(defaultId: string): string {
  return `Predeterminado (${defaultId})`;
}

/**
 * The options of ONE picker, in this order:
 *  1. «Predeterminado (<id>)», always;
 *  2. the saved and the selected models if the search hides them, or the catalog does not list them
 *     (flagged as such), so the control never loses its current value;
 *  3. the catalog entries that match the search.
 * A name shared by several entries gets its id appended, so variants can be told apart.
 */
export function buildPickerOptions({ catalog, saved, draft, defaultId, query }: PickerInput): PickerOption[] {
  const list = catalog ?? [];
  const nameCount = new Map<string, number>();
  for (const option of list) nameCount.set(option.name, (nameCount.get(option.name) ?? 0) + 1);
  const labelOf = (option: ModelOption) => ((nameCount.get(option.name) ?? 0) > 1 ? `${option.name} (${option.id})` : option.name);

  const matches = filterOptions(list, query);
  const matchIds = new Set(matches.map((option) => option.id));
  const result: PickerOption[] = [{ value: DEFAULT_OPTION_VALUE, label: defaultOptionLabel(defaultId), kind: "default" }];

  const kept = new Set<string>();
  for (const id of [draft, saved]) {
    if (id === null || kept.has(id) || matchIds.has(id)) continue;
    kept.add(id);
    const listed = list.find((option) => option.id === id);
    if (listed) result.push({ value: id, label: labelOf(listed), kind: "catalog" });
    else result.push({ value: id, label: catalog ? `${id} (no figura en el catálogo)` : `${id} (guardado)`, kind: "unlisted" });
  }
  for (const option of matches) result.push({ value: option.id, label: labelOf(option), kind: "catalog" });
  return result;
}

/** The id that would be used with this selection: the model itself, or the default one. */
export function effectiveModelId(selection: string | null, defaultId: string): string {
  return selection ?? defaultId;
}

/** Whether a model is among what the catalog offers for this task. `null` catalog: nothing is known. */
export function isListed(catalog: readonly ModelOption[] | null, id: string): boolean {
  return catalog ? catalog.some((option) => option.id === id) : false;
}

// ---------------------------------------------------------------------------
// Draft, patch and state transitions
// ---------------------------------------------------------------------------

/** Only the tasks whose draft differs from what is saved: exactly the PATCH body. */
export function changedOps(saved: ModelSelection, draft: ModelSelection): ModelPatch {
  const patch: ModelPatch = {};
  for (const task of MODEL_TASKS) if (draft[task] !== saved[task]) patch[task] = draft[task];
  return patch;
}

export function countOps(patch: ModelPatch): number {
  return MODEL_TASKS.filter((task) => task in patch).length;
}

/** What `saved` becomes once the server confirmed `patch`: only those tasks change. */
export function applyConfirmed(saved: ModelSelection, patch: ModelPatch): ModelSelection {
  const next = { ...saved };
  for (const task of MODEL_TASKS) if (task in patch) next[task] = patch[task] ?? null;
  return next;
}

/** A re-read agrees with a confirmed patch when every patched task reads back with the same value. */
export function isConsistent(fresh: ModelSelection, patch: ModelPatch): boolean {
  return MODEL_TASKS.every((task) => !(task in patch) || fresh[task] === (patch[task] ?? null));
}

/** Whether this workspace is the one whose analysis and transcription actually run (the legacy one). */
export function executesModelsHere(activeWorkspaceId: string, legacyWorkspaceId: string | null | undefined): boolean {
  return typeof legacyWorkspaceId === "string" && legacyWorkspaceId.length > 0 && legacyWorkspaceId === activeWorkspaceId;
}

export type ModelsPhase = "loading" | "ready" | "error";

/** Everything the container renders from. It carries the workspace it belongs to: a mismatch is discarded. */
export type ModelsSnapshot = {
  workspaceId: string;
  phase: ModelsPhase;
  data: ModelsPayload | null;
  /** What the pickers show. Starts equal to `data.settings`. */
  draft: ModelSelection | null;
  error: string | null;
};

export const loadingSnapshot = (workspaceId: string): ModelsSnapshot => ({ workspaceId, phase: "loading", data: null, draft: null, error: null });

export const failedSnapshot = (workspaceId: string, error: string): ModelsSnapshot => ({ workspaceId, phase: "error", data: null, draft: null, error });

/** A task the user has not touched follows the server; one they changed keeps their choice. */
function reconcileDraft(previousSaved: ModelSelection, draft: ModelSelection, fresh: ModelSelection): ModelSelection {
  const next = { ...draft };
  for (const task of MODEL_TASKS) if (draft[task] === previousSaved[task]) next[task] = fresh[task];
  return next;
}

/**
 * A read for `workspaceId` finished. On a refresh of the same workspace it never discards a pending
 * choice; a snapshot that belonged to another workspace is replaced, never merged.
 */
export function applyLoaded(previous: ModelsSnapshot, workspaceId: string, fresh: ModelsPayload): ModelsSnapshot {
  const same = previous.workspaceId === workspaceId && previous.data && previous.draft;
  const draft = same && previous.data && previous.draft ? reconcileDraft(previous.data.settings, previous.draft, fresh.settings) : { ...fresh.settings };
  return { workspaceId, phase: "ready", data: fresh, draft, error: null };
}

/** A first read failed. A refresh that fails keeps what is already known for the same workspace. */
export function applyLoadFailed(previous: ModelsSnapshot, workspaceId: string, message: string): ModelsSnapshot {
  return previous.workspaceId === workspaceId && previous.data ? previous : failedSnapshot(workspaceId, message);
}

/**
 * The server confirmed `patch` (exact 204). Those tasks become saved; if a re-read (`fresh`) is
 * available it replaces the rest of what is known and the patched tasks show what it says, otherwise
 * ONLY the confirmed operations are applied. Never touches another workspace or an unloaded state.
 */
export function applyConfirmedSave(previous: ModelsSnapshot, workspaceId: string, patch: ModelPatch, fresh: ModelsPayload | null): ModelsSnapshot {
  if (previous.workspaceId !== workspaceId || !previous.data || !previous.draft) return previous;
  const data: ModelsPayload = fresh ?? { ...previous.data, settings: applyConfirmed(previous.data.settings, patch) };
  const draft = reconcileDraft(previous.data.settings, previous.draft, data.settings);
  for (const task of MODEL_TASKS) if (task in patch) draft[task] = data.settings[task];
  return { workspaceId, phase: "ready", data, draft, error: null };
}
