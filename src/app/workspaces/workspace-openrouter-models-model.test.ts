import { describe, expect, it } from "vitest";
import {
  APPLIES_TO_NEW_MESSAGE,
  DEFAULT_OPTION_VALUE,
  NOT_EXECUTED_HERE_MESSAGE,
  applyConfirmed,
  applyConfirmedSave,
  applyLoadFailed,
  applyLoaded,
  buildPickerOptions,
  changedOps,
  countOps,
  defaultOptionLabel,
  effectiveModelId,
  executesModelsHere,
  filterOptions,
  isConsistent,
  isListed,
  isModelId,
  loadingSnapshot,
  normalizeSearch,
  parseModelsPayload,
  type ModelOption,
  type ModelSelection,
  type ModelsPayload,
  type ModelsSnapshot,
} from "./workspace-openrouter-models-model";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

const DEFAULTS = { analysis: "vendor/default-analysis", transcription: "vendor/default-transcription" };
const ANALYSIS: ModelOption[] = [
  { id: "google/gemini-flash", name: "Gemini Flash" },
  { id: "google/gemini-flash:free", name: "Gemini Flash" },
  { id: "vendor/default-analysis", name: "Default Analysis" },
  { id: "vendor/otro", name: "Modelo Único" },
];
const TRANSCRIPTION: ModelOption[] = [
  { id: "vendor/default-transcription", name: "Default Transcription" },
  { id: "vendor/audio-pro", name: "Audio Pro" },
];
const payload = (overrides: Partial<ModelsPayload> = {}): ModelsPayload => ({
  settings: { analysis: null, transcription: null },
  defaults: DEFAULTS,
  catalog: { analysis: ANALYSIS, transcription: TRANSCRIPTION },
  ...overrides,
});
const body = (overrides: Record<string, unknown> = {}) => ({
  settings: { analysis: null, transcription: null },
  defaults: DEFAULTS,
  catalog: { analysis: ANALYSIS, transcription: TRANSCRIPTION },
  ...overrides,
});
const snapshot = (workspaceId = A, data: ModelsPayload = payload(), draft?: ModelSelection): ModelsSnapshot => ({
  workspaceId,
  phase: "ready",
  data,
  draft: draft ?? { ...data.settings },
  error: null,
});

describe("isModelId", () => {
  it("accepts what the server accepts: non-empty, trimmed, bounded", () => {
    expect(isModelId("google/gemini-flash:free")).toBe(true);
    expect(isModelId("x".repeat(256))).toBe(true);
    for (const bad of ["", " a", "a ", "x".repeat(257), null, undefined, 1, {}]) expect(isModelId(bad)).toBe(false);
  });
});

describe("parseModelsPayload (the documented answer, and nothing else)", () => {
  it("reads settings, defaults and both catalog lists", () => {
    const parsed = parseModelsPayload(body({ settings: { analysis: "vendor/otro", transcription: null } }));
    expect(parsed?.settings).toEqual({ analysis: "vendor/otro", transcription: null });
    expect(parsed?.defaults).toEqual(DEFAULTS);
    expect(parsed?.catalog?.analysis.map((option) => option.id)).toEqual(ANALYSIS.map((option) => option.id));
    expect(parsed?.catalog?.transcription).toEqual(TRANSCRIPTION);
  });

  it("accepts a null catalog: settings and defaults are still real", () => {
    expect(parseModelsPayload(body({ catalog: null }))).toEqual({ settings: { analysis: null, transcription: null }, defaults: DEFAULTS, catalog: null });
  });

  it.each([
    ["not an object", "x"],
    ["an array", []],
    ["no settings", body({ settings: undefined })],
    ["settings without one task", body({ settings: { analysis: null } })],
    ["a blank saved model", body({ settings: { analysis: "", transcription: null } })],
    ["an untrimmed saved model", body({ settings: { analysis: " a", transcription: null } })],
    ["a non-string saved model", body({ settings: { analysis: 3, transcription: null } })],
    ["no defaults", body({ defaults: undefined })],
    ["a null default (a default always exists)", body({ defaults: { analysis: null, transcription: "x" } })],
    ["no catalog key (null is the only way to say «unavailable»)", (() => { const { catalog, ...rest } = body(); void catalog; return rest; })()],
    ["a catalog that is not an object", body({ catalog: [] })],
    ["a catalog without one list", body({ catalog: { analysis: [] } })],
    ["a list that is not an array", body({ catalog: { analysis: {}, transcription: [] } })],
  ])("rejects the whole payload for %s", (_name, value) => {
    expect(parseModelsPayload(value)).toBeNull();
  });

  it("drops malformed options and repeated ids one by one, never repairing them", () => {
    const parsed = parseModelsPayload(
      body({
        catalog: {
          analysis: [
            { id: "a/ok", name: " Ok " },
            { id: "a/ok", name: "Repeated" },
            { id: "", name: "No id" },
            { id: "a/noname", name: "  " },
            { id: " a/untrimmed", name: "Untrimmed" },
            { id: "a/num", name: 3 },
            null,
            "text",
          ],
          transcription: [],
        },
      }),
    );
    expect(parsed?.catalog?.analysis).toEqual([{ id: "a/ok", name: "Ok" }]);
    expect(parsed?.catalog?.transcription).toEqual([]);
  });

  it("ignores extra properties and never copies them", () => {
    const parsed = parseModelsPayload(body({ apiKey: "SECRET-RAW", settings: { analysis: null, transcription: null, key: "SECRET-RAW" } }));
    expect(JSON.stringify(parsed)).not.toContain("SECRET-RAW");
  });
});

describe("search", () => {
  it("is accent- and case-insensitive", () => {
    expect(normalizeSearch("  Géminí FLASH ")).toBe("  gemini flash ");
    expect(filterOptions(ANALYSIS, "UNICO").map((option) => option.id)).toEqual(["vendor/otro"]);
    expect(filterOptions(ANALYSIS, "único").map((option) => option.id)).toEqual(["vendor/otro"]);
  });

  it("matches the name or the id, every word, in any order", () => {
    expect(filterOptions(ANALYSIS, "vendor/otro").map((option) => option.id)).toEqual(["vendor/otro"]);
    expect(filterOptions(ANALYSIS, "flash google").map((option) => option.id)).toEqual(["google/gemini-flash", "google/gemini-flash:free"]);
    expect(filterOptions(ANALYSIS, "flash free").map((option) => option.id)).toEqual(["google/gemini-flash:free"]);
    expect(filterOptions(ANALYSIS, "flash zzz")).toEqual([]);
  });

  it("keeps everything for a blank query", () => {
    expect(filterOptions(ANALYSIS, "")).toHaveLength(ANALYSIS.length);
    expect(filterOptions(ANALYSIS, "   ")).toHaveLength(ANALYSIS.length);
  });
});

describe("buildPickerOptions", () => {
  const input = { catalog: ANALYSIS, saved: null, draft: null, defaultId: DEFAULTS.analysis, query: "" };

  it("starts with «Predeterminado» carrying the default id, as the sentinel value", () => {
    const [first] = buildPickerOptions(input);
    expect(first).toEqual({ value: DEFAULT_OPTION_VALUE, label: "Predeterminado (vendor/default-analysis)", kind: "default" });
    expect(first.label).toBe(defaultOptionLabel(DEFAULTS.analysis));
    expect(DEFAULT_OPTION_VALUE).toBe("");
    // A real id can never collide with the sentinel.
    expect(buildPickerOptions(input).slice(1).every((option) => option.value !== DEFAULT_OPTION_VALUE)).toBe(true);
  });

  it("lists the catalog after it, and appends the id only to names that several models share", () => {
    const labels = buildPickerOptions(input).map((option) => option.label);
    expect(labels).toEqual([
      "Predeterminado (vendor/default-analysis)",
      "Gemini Flash (google/gemini-flash)",
      "Gemini Flash (google/gemini-flash:free)",
      "Default Analysis",
      "Modelo Único",
    ]);
  });

  it("keeps the labels stable while searching (ambiguity comes from the whole list)", () => {
    const labels = buildPickerOptions({ ...input, query: "free" }).map((option) => option.label);
    expect(labels).toEqual(["Predeterminado (vendor/default-analysis)", "Gemini Flash (google/gemini-flash:free)"]);
  });

  it("keeps the selected and the saved models when the search hides them", () => {
    const options = buildPickerOptions({ ...input, saved: "vendor/otro", draft: "google/gemini-flash", query: "audio-no-match" });
    expect(options.map((option) => option.value)).toEqual([DEFAULT_OPTION_VALUE, "google/gemini-flash", "vendor/otro"]);
    expect(options.every((option) => option.kind !== "unlisted")).toBe(true);
  });

  it("does not repeat a model that already matches the search", () => {
    const options = buildPickerOptions({ ...input, saved: "vendor/otro", draft: "vendor/otro", query: "otro" });
    expect(options.filter((option) => option.value === "vendor/otro")).toHaveLength(1);
  });

  it("preserves a saved model the catalog no longer lists, flagged, so it can be kept or reset", () => {
    const options = buildPickerOptions({ ...input, saved: "vendor/retirado", draft: "vendor/retirado" });
    expect(options[1]).toEqual({ value: "vendor/retirado", label: "vendor/retirado (no figura en el catálogo)", kind: "unlisted" });
    expect(options[0].kind).toBe("default");
    expect(isListed(ANALYSIS, "vendor/retirado")).toBe(false);
  });

  it("with the catalog down, offers only «Predeterminado» and the saved model (nothing new can be chosen)", () => {
    const options = buildPickerOptions({ catalog: null, saved: "vendor/guardado", draft: "vendor/guardado", defaultId: DEFAULTS.analysis, query: "" });
    expect(options.map((option) => [option.value, option.kind])).toEqual([
      [DEFAULT_OPTION_VALUE, "default"],
      ["vendor/guardado", "unlisted"],
    ]);
    expect(options[1].label).toBe("vendor/guardado (guardado)");
    expect(buildPickerOptions({ catalog: null, saved: null, draft: null, defaultId: DEFAULTS.analysis, query: "" })).toHaveLength(1);
    expect(isListed(null, "vendor/guardado")).toBe(false);
  });

  it("keeps a selected model after a reset to default (saved stays reachable)", () => {
    const options = buildPickerOptions({ ...input, saved: "vendor/retirado", draft: null });
    expect(options.map((option) => option.value)).toContain("vendor/retirado");
  });

  it("never mixes the two tasks: each list comes only from its own catalog", () => {
    const analysis = buildPickerOptions({ ...input }).map((option) => option.value);
    const transcription = buildPickerOptions({ catalog: TRANSCRIPTION, saved: null, draft: null, defaultId: DEFAULTS.transcription, query: "" }).map((option) => option.value);
    expect(analysis).not.toContain("vendor/audio-pro");
    expect(transcription).not.toContain("google/gemini-flash");
    expect(transcription).toEqual([DEFAULT_OPTION_VALUE, "vendor/default-transcription", "vendor/audio-pro"]);
  });
});

describe("effectiveModelId", () => {
  it("is the model itself, or the default when there is none", () => {
    expect(effectiveModelId("vendor/otro", DEFAULTS.analysis)).toBe("vendor/otro");
    expect(effectiveModelId(null, DEFAULTS.analysis)).toBe(DEFAULTS.analysis);
  });
});

describe("changedOps (the PATCH body: only what changed)", () => {
  const saved: ModelSelection = { analysis: "vendor/otro", transcription: null };

  it("is empty when nothing changed", () => {
    expect(changedOps(saved, { ...saved })).toEqual({});
    expect(countOps({})).toBe(0);
  });

  it("changing one task never carries the other (independent picks)", () => {
    expect(changedOps(saved, { analysis: "vendor/otro", transcription: "vendor/audio-pro" })).toEqual({ transcription: "vendor/audio-pro" });
    expect(changedOps(saved, { analysis: "google/gemini-flash", transcription: null })).toEqual({ analysis: "google/gemini-flash" });
  });

  it("a reset to the default is an explicit null, not an omission", () => {
    const patch = changedOps(saved, { analysis: null, transcription: null });
    expect(patch).toEqual({ analysis: null });
    expect("analysis" in patch).toBe(true);
    expect("transcription" in patch).toBe(false);
  });

  it("carries both tasks only when both changed", () => {
    const patch = changedOps(saved, { analysis: null, transcription: "vendor/audio-pro" });
    expect(patch).toEqual({ analysis: null, transcription: "vendor/audio-pro" });
    expect(countOps(patch)).toBe(2);
  });
});

describe("confirmed operations", () => {
  const saved: ModelSelection = { analysis: "vendor/otro", transcription: "vendor/audio-pro" };

  it("applyConfirmed changes only the patched tasks (and not in place)", () => {
    const next = applyConfirmed(saved, { transcription: null });
    expect(next).toEqual({ analysis: "vendor/otro", transcription: null });
    expect(saved.transcription).toBe("vendor/audio-pro");
    expect(applyConfirmed(saved, {})).toEqual(saved);
  });

  it("isConsistent holds only if every patched task reads back with the same value", () => {
    expect(isConsistent({ analysis: "vendor/otro", transcription: null }, { transcription: null })).toBe(true);
    expect(isConsistent({ analysis: "vendor/otro", transcription: "vendor/audio-pro" }, { transcription: null })).toBe(false);
    // What was not patched is not checked: another tab may have changed it.
    expect(isConsistent({ analysis: "vendor/distinto", transcription: null }, { transcription: null })).toBe(true);
    expect(isConsistent({ analysis: null, transcription: null }, { analysis: "vendor/otro" })).toBe(false);
  });
});

describe("executesModelsHere (the legacy notice)", () => {
  it("is true only for the workspace the server linked to the running analysis", () => {
    expect(executesModelsHere(A, A)).toBe(true);
    expect(executesModelsHere(A, B)).toBe(false);
    expect(executesModelsHere(A, null)).toBe(false);
    expect(executesModelsHere(A, undefined)).toBe(false);
    expect(executesModelsHere(A, "")).toBe(false);
  });

  it("has the two fixed notices, spelled out", () => {
    expect(APPLIES_TO_NEW_MESSAGE).toBe("Los cambios se aplican a nuevos análisis y transcripciones; no reprocesan lo guardado.");
    expect(NOT_EXECUTED_HERE_MESSAGE).toBe("Los modelos quedan guardados; este espacio todavía no ejecuta análisis ni transcripción.");
  });
});

describe("applyLoaded", () => {
  it("a first read puts the saved models in the pickers", () => {
    const loaded = applyLoaded(loadingSnapshot(A), A, payload({ settings: { analysis: "vendor/otro", transcription: null } }));
    expect(loaded).toMatchObject({ workspaceId: A, phase: "ready", error: null });
    expect(loaded.draft).toEqual({ analysis: "vendor/otro", transcription: null });
  });

  it("a refresh follows the server for what the user did not touch and keeps what they picked", () => {
    const before = snapshot(A, payload({ catalog: null }), { analysis: "vendor/otro", transcription: null });
    const after = applyLoaded(before, A, payload({ settings: { analysis: null, transcription: "vendor/audio-pro" } }));
    // analysis was picked (differs from saved): kept. transcription was untouched: follows the server.
    expect(after.draft).toEqual({ analysis: "vendor/otro", transcription: "vendor/audio-pro" });
    expect(after.data?.catalog).not.toBeNull();
  });

  it("never merges another workspace's state: it replaces it", () => {
    const other = snapshot(B, payload({ settings: { analysis: "vendor/otro", transcription: null } }), { analysis: "vendor/otro", transcription: "vendor/audio-pro" });
    const loaded = applyLoaded(other, A, payload());
    expect(loaded.workspaceId).toBe(A);
    expect(loaded.draft).toEqual({ analysis: null, transcription: null });
  });
});

describe("applyLoadFailed", () => {
  it("a first read turns into an error; a refresh keeps what is known", () => {
    expect(applyLoadFailed(loadingSnapshot(A), A, "msg")).toMatchObject({ workspaceId: A, phase: "error", data: null, draft: null, error: "msg" });
    const known = snapshot(A);
    expect(applyLoadFailed(known, A, "msg")).toBe(known);
  });

  it("an error for this workspace is never hidden behind another one's data", () => {
    expect(applyLoadFailed(snapshot(B), A, "msg")).toMatchObject({ workspaceId: A, phase: "error" });
  });
});

describe("applyConfirmedSave (after an exact 204)", () => {
  const start = snapshot(A, payload({ settings: { analysis: "vendor/otro", transcription: null } }), { analysis: null, transcription: "vendor/audio-pro" });

  it("with a re-read: the patched tasks show what the server says; a pending pick of the other task is not swallowed", () => {
    const fresh = payload({ settings: { analysis: "vendor/otro", transcription: "vendor/audio-pro" } });
    const next = applyConfirmedSave(start, A, { transcription: "vendor/audio-pro" }, fresh);
    expect(next.data).toBe(fresh);
    expect(next.draft).toEqual({ analysis: null, transcription: "vendor/audio-pro" });
  });

  it("with a re-read: a task nobody touched follows the server", () => {
    const untouched = snapshot(A, payload({ settings: { analysis: "vendor/otro", transcription: null } }), { analysis: "vendor/otro", transcription: "vendor/audio-pro" });
    const fresh = payload({ settings: { analysis: "google/gemini-flash", transcription: "vendor/audio-pro" } });
    const next = applyConfirmedSave(untouched, A, { transcription: "vendor/audio-pro" }, fresh);
    expect(next.draft).toEqual({ analysis: "google/gemini-flash", transcription: "vendor/audio-pro" });
  });

  it("without a re-read: ONLY the confirmed operations are applied; a pending pick of another task stays pending", () => {
    const next = applyConfirmedSave(start, A, { transcription: "vendor/audio-pro" }, null);
    expect(next.data?.settings).toEqual({ analysis: "vendor/otro", transcription: "vendor/audio-pro" });
    expect(next.data?.defaults).toBe(start.data?.defaults);
    expect(next.data?.catalog).toBe(start.data?.catalog);
    // analysis was picked as «Predeterminado» but not sent: it is still a pending change.
    expect(next.draft).toEqual({ analysis: null, transcription: "vendor/audio-pro" });
    expect(changedOps(next.data!.settings, next.draft!)).toEqual({ analysis: null });
  });

  it("a re-read that disagrees wins over the patch (and the draft follows it)", () => {
    const fresh = payload({ settings: { analysis: "vendor/otro", transcription: null } });
    const next = applyConfirmedSave(start, A, { transcription: "vendor/audio-pro" }, fresh);
    expect(next.draft?.transcription).toBeNull();
    expect(isConsistent(fresh.settings, { transcription: "vendor/audio-pro" })).toBe(false);
  });

  it("does nothing for another workspace, or for a state that was never loaded", () => {
    expect(applyConfirmedSave(start, B, { transcription: null }, null)).toBe(start);
    const loading = loadingSnapshot(A);
    expect(applyConfirmedSave(loading, A, { transcription: null }, null)).toBe(loading);
    const failed = { ...loadingSnapshot(A), phase: "error" as const, error: "x" };
    expect(applyConfirmedSave(failed, A, { transcription: null }, null)).toBe(failed);
  });
});
