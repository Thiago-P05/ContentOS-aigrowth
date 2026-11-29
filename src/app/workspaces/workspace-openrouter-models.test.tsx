import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceOpenRouterModels } from "./workspace-openrouter-models";
import type { ModelSelection, ModelsPayload } from "./workspace-openrouter-models-model";
import { WorkspaceOpenRouterModelsView, type ModelsViewProps } from "./workspace-openrouter-models-view";

const A = "11111111-1111-4111-8111-111111111111";

const DATA: ModelsPayload = {
  settings: { analysis: null, transcription: null },
  defaults: { analysis: "vendor/default-analysis", transcription: "vendor/default-transcription" },
  catalog: {
    analysis: [
      { id: "google/gemini-flash", name: "Gemini Flash" },
      { id: "google/gemini-flash:free", name: "Gemini Flash" },
      { id: "vendor/default-analysis", name: "Default Analysis" },
    ],
    transcription: [
      { id: "vendor/default-transcription", name: "Default Transcription" },
      { id: "vendor/audio-pro", name: "Audio Pro" },
    ],
  },
};

const noop = () => {};
function view(overrides: Partial<ModelsViewProps> = {}, data: ModelsPayload | null = DATA, draft?: ModelSelection | null) {
  return renderToStaticMarkup(
    <WorkspaceOpenRouterModelsView
      phase="ready"
      data={data}
      draft={draft === undefined ? (data ? { ...data.settings } : null) : draft}
      error={null}
      feedback={null}
      saving={false}
      refreshing={false}
      executesHere
      onChange={noop}
      onSave={noop}
      onRetry={noop}
      {...overrides}
    />,
  );
}
const count = (html: string, needle: string) => html.split(needle).length - 1;
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** The opening tag and the text of the submit button, whatever the order of its attributes. */
const submitButton = (html: string) => {
  const match = html.match(/<button([^>]*type="submit"[^>]*)>([^]*?)<\/button>/);
  return { attrs: match?.[1] ?? "", text: (match?.[2] ?? "").replace(/<[^>]+>/g, "").trim() };
};

describe("WorkspaceOpenRouterModels (SSR): the settings are read in the browser, never guessed on the server", () => {
  const html = renderToStaticMarkup(<WorkspaceOpenRouterModels workspaceId={A} executesHere onStale={noop} />);

  it("renders the section in its loading state with the heading and nothing to submit", () => {
    expect(count(html, 'data-slot="workspace-openrouter-models"')).toBe(1);
    expect(html).toMatch(/<h2 id="workspace-openrouter-models-heading"[^>]*>Modelos de OpenRouter<\/h2>/);
    expect(html).toContain("Cargando modelos…");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("Predeterminado");
    expect(html).not.toContain("Reintentar");
    expect(html).not.toContain('role="alert"');
  });

  it("does not show any notice before it knows what applies (they belong to the loaded form)", () => {
    expect(html).not.toContain("todavía no ejecuta");
    expect(html).not.toContain("no reprocesan");
  });
});

describe("the ready form", () => {
  const html = view();

  it("has one labelled form with two differently labelled groups, each with its own labelled select and search", () => {
    expect(count(html, "<form")).toBe(1);
    expect(html).toContain('aria-label="Modelos de OpenRouter"');
    expect(count(html, 'data-slot="openrouter-model-picker"')).toBe(2);
    expect(count(html, "<select")).toBe(2);
    expect(count(html, 'type="search"')).toBe(2);
    expect(count(html, 'data-task="analysis"')).toBe(1);
    expect(count(html, 'data-task="transcription"')).toBe(1);
    for (const label of ["Modelo para análisis de contenido", "Modelo para transcripción de reels"]) {
      const labelTag = html.match(new RegExp(`<label[^>]*for="([^"]+)"[^>]*>${label}</label>`));
      expect(labelTag, label).not.toBeNull();
      expect(html, label).toContain(`<select id="${labelTag?.[1]}"`);
      expect(html).toContain(`aria-label="Buscar: ${label}"`);
    }
  });

  it("offers «Predeterminado» with each task's own default id as the selected option", () => {
    expect(html).toMatch(/<option value="" selected="">Predeterminado \(vendor\/default-analysis\)<\/option>/);
    expect(html).toMatch(/<option value="" selected="">Predeterminado \(vendor\/default-transcription\)<\/option>/);
    expect(textOf(html)).toContain("ID: vendor/default-analysis (predeterminado)");
    expect(textOf(html)).toContain("ID: vendor/default-transcription (predeterminado)");
  });

  it("shows the id of variants that share a name, and only of those", () => {
    expect(html).toContain(">Gemini Flash (google/gemini-flash)</option>");
    expect(html).toContain(">Gemini Flash (google/gemini-flash:free)</option>");
    expect(html).toContain(">Default Analysis</option>");
    expect(html).toContain(">Audio Pro</option>");
  });

  it("keeps each task's list to its own catalog", () => {
    const [analysis, transcription] = html.split('data-task="transcription"');
    expect(analysis).toContain("Gemini Flash");
    expect(analysis).not.toContain("Audio Pro");
    expect(transcription).toContain("Audio Pro");
    expect(transcription).not.toContain("Gemini Flash");
  });

  it("counts what the search can reach", () => {
    expect(html).toContain("3 modelos compatibles.");
    expect(html).toContain("2 modelos compatibles.");
  });

  it("says the changes apply to new runs, and that a model is not a key", () => {
    expect(textOf(html)).toContain("Los cambios se aplican a nuevos análisis y transcripciones; no reprocesan lo guardado.");
    expect(textOf(html)).toContain("Elegir un modelo no carga ninguna clave y guardar una clave no elige un modelo.");
  });

  it("with nothing changed, Guardar is aria-disabled (keeps focus) and has no counter", () => {
    const submit = submitButton(html);
    expect(submit.text).toBe("Guardar modelos");
    expect(submit.attrs).toContain('aria-disabled="true"');
    expect(submit.attrs).not.toContain(" disabled=");
    expect(html).not.toContain("Sin guardar");
    expect(html).toContain('role="status"');
  });

  it("shows the state of what is saved as a badge", () => {
    expect(count(html, ">Predeterminado</span>")).toBe(2);
    expect(html).not.toContain(">Personalizado<");
  });

  it("has no password input, no named control and no raw key name", () => {
    expect(html).not.toContain('type="password"');
    expect(html).not.toMatch(/\sname="/);
    expect(textOf(html)).not.toMatch(/[A-Z]{3,}_[A-Z_]{3,}/);
    expect(html).not.toMatch(/sincroniz/i);
  });

  it("renders without React warnings on the server", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      view();
      view({ executesHere: false });
      view({ phase: "error", error: "x" }, null, null);
      view({}, { ...DATA, catalog: null });
      expect(errors.mock.calls.map((args) => String(args[0]))).toEqual([]);
      expect(warnings.mock.calls.map((args) => String(args[0]))).toEqual([]);
    } finally {
      errors.mockRestore();
      warnings.mockRestore();
    }
  });
});

describe("saved, picked and pending models", () => {
  it("a saved custom model is selected, flagged «Personalizado», and its id is shown", () => {
    const html = view({}, { ...DATA, settings: { analysis: "google/gemini-flash:free", transcription: null } });
    expect(html).toMatch(/<option value="google\/gemini-flash:free" selected="">Gemini Flash \(google\/gemini-flash:free\)<\/option>/);
    expect(count(html, ">Personalizado</span>")).toBe(1);
    expect(textOf(html)).toContain("ID: google/gemini-flash:free");
    expect(textOf(html)).not.toContain("ID: google/gemini-flash:free (predeterminado)");
  });

  it("an unsaved pick shows «Sin guardar» on its own picker only, and counts the change in the button", () => {
    const html = view({}, DATA, { analysis: null, transcription: "vendor/audio-pro" });
    expect(count(html, ">Sin guardar</span>")).toBe(1);
    const [analysis, transcription] = html.split('data-task="transcription"');
    expect(analysis).not.toContain("Sin guardar");
    expect(transcription).toContain("Sin guardar");
    expect(submitButton(html).text).toBe("Guardar modelos (1)");
    expect(submitButton(html).attrs).not.toContain("aria-disabled");
    expect(submitButton(view({}, DATA, { analysis: "google/gemini-flash", transcription: "vendor/audio-pro" })).text).toBe("Guardar modelos (2)");
  });

  it("a reset pending on a saved model is a change too (Predeterminado selected, saved one still reachable)", () => {
    const html = view({}, { ...DATA, settings: { analysis: "vendor/retirado", transcription: null } }, { analysis: null, transcription: null });
    expect(html).toContain("Guardar modelos (1)");
    expect(html).toContain(">Sin guardar</span>");
    expect(html).toContain('<option value="vendor/retirado">vendor/retirado (no figura en el catálogo)</option>');
  });

  it("a saved model the catalog does not list is kept, flagged and explained, never dropped", () => {
    const html = view({}, { ...DATA, settings: { analysis: "vendor/retirado", transcription: null } });
    expect(html).toContain('<option value="vendor/retirado" selected="">vendor/retirado (no figura en el catálogo)</option>');
    expect(count(html, 'data-slot="openrouter-model-unlisted"')).toBe(1);
    expect(textOf(html)).toContain("Este modelo no figura en la lista de compatibles. Podés conservarlo o volver al predeterminado");
    expect(html).toContain('<option value="">Predeterminado (vendor/default-analysis)</option>');
  });
});

describe("catalog unavailable", () => {
  const down: ModelsPayload = { ...DATA, settings: { analysis: "vendor/guardado", transcription: null }, catalog: null };
  const html = view({}, down);

  it("says so with a retry, instead of an empty list, and still shows the settings", () => {
    expect(count(html, 'data-slot="openrouter-models-catalog-down"')).toBe(1);
    expect(textOf(html)).toContain("No pudimos cargar la lista de modelos.");
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Reintentar<\/button>/);
    expect(html).toContain('role="status"');
    expect(count(html, "<select")).toBe(2);
  });

  it("offers only «Predeterminado» and the saved model, and no search (nothing to search)", () => {
    expect(html).toContain('<option value="vendor/guardado" selected="">vendor/guardado (guardado)</option>');
    expect(html).toContain('<option value="">Predeterminado (vendor/default-analysis)</option>');
    expect(count(html, "<option")).toBe(3); // analysis: default + saved; transcription: default
    expect(html).not.toContain('type="search"');
    expect(html).not.toContain("modelos compatibles.");
    // Only the lists are down: the saved model is not reported as missing from a catalog we never saw.
    expect(html).not.toContain('data-slot="openrouter-model-unlisted"');
  });

  it("the retry shows progress and cannot be repeated meanwhile", () => {
    const refreshing = view({ refreshing: true }, down);
    expect(refreshing).toMatch(/<button[^>]*type="button"[^>]*disabled=""[^>]*>[^]*Cargando…<\/button>/);
  });
});

describe("workspaces that do not run analysis yet", () => {
  it("says the models are kept but not executed here, only when this is not the linked workspace", () => {
    const html = view({ executesHere: false });
    expect(count(html, 'data-slot="openrouter-models-not-executed"')).toBe(1);
    expect(textOf(html)).toContain("Los modelos quedan guardados; este espacio todavía no ejecuta análisis ni transcripción.");
    expect(view({ executesHere: true })).not.toContain("todavía no ejecuta");
    // The form is still fully usable there.
    expect(count(html, "<select")).toBe(2);
  });
});

describe("load error", () => {
  const html = view({ phase: "error", error: "No pudimos cargar los modelos de OpenRouter. Probá de nuevo." }, null, null);

  it("shows a fixed alert with Reintentar, no form and no made-up «Predeterminado»", () => {
    expect(html).toContain('role="alert"');
    expect(textOf(html)).toContain("No pudimos cargar los modelos de OpenRouter. Probá de nuevo. Reintentar");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("Predeterminado");
  });
});

describe("save feedback and progress", () => {
  it("a failed save is an alert with the fixed message, above the actions, and keeps the form", () => {
    const html = view({ feedback: { kind: "error", message: "No pudimos guardar los modelos. Probá de nuevo." } }, DATA, { analysis: "google/gemini-flash", transcription: null });
    expect(html).toMatch(/<p role="alert"[^>]*>No pudimos guardar los modelos\. Probá de nuevo\.<\/p>/);
    expect(html).toContain("Guardar modelos (1)");
    expect(html).not.toContain("Guardamos");
  });

  it("a confirmed save is announced in the status region, not as an alert", () => {
    const html = view({ feedback: { kind: "success", message: "Guardamos el modelo de análisis." } });
    expect(html).toMatch(/data-slot="workspace-openrouter-models-status"[^>]*><span>Guardamos el modelo de análisis\.<\/span>/);
    expect(html).not.toContain('data-slot="workspace-openrouter-models-error"');
  });

  it("a mismatch after the re-read is a warning alert, not a success", () => {
    const html = view({ feedback: { kind: "mismatch", message: "El servidor tiene guardados otros modelos que los que elegiste." } });
    expect(html).toContain('data-slot="workspace-openrouter-models-error"');
    expect(html).toContain("El servidor tiene guardados otros modelos");
    expect(html).not.toMatch(/data-slot="workspace-openrouter-models-status"[^>]*><span>/);
  });

  it("while saving: busy form, disabled selects, read-only search, «Guardando…» and a status for screen readers", () => {
    const html = view({ saving: true }, DATA, { analysis: "google/gemini-flash", transcription: null });
    expect(html).toContain('aria-busy="true"');
    expect(count(html, '<select')).toBe(2);
    expect(count(html, 'disabled=""')).toBe(2);
    expect(count(html, 'readOnly=""') + count(html, 'readonly=""')).toBe(2);
    expect(submitButton(html).text).toBe("Guardando…");
    expect(html).toContain("Guardando modelos…");
    expect(submitButton(html).attrs).toContain('aria-disabled="true"');
  });
});

describe("browser safety of the models UI sources", () => {
  const read = (name: string) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8");
  const files = [
    "./workspace-openrouter-models-model.ts",
    "./workspace-openrouter-models-api.ts",
    "./workspace-openrouter-model-picker.tsx",
    "./workspace-openrouter-models-view.tsx",
    "./workspace-openrouter-models.tsx",
  ];
  const codeOf = (file: string) =>
    read(file)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
  const importsOf = (source: string) => [...source.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gm)].map((match) => match[1]);

  it("never imports `server-only` or any server module (only utils and the pure catalog constants)", () => {
    for (const file of files) {
      const source = codeOf(file);
      expect(source, file).not.toMatch(/server-only/);
      const imports = importsOf(source);
      expect(imports, file).not.toContain("@/lib/workspace-openrouter-models");
      expect(imports, file).not.toContain("@/lib/workspace-credentials");
      expect(imports, file).not.toContain("@/lib/secure");
      expect(
        imports.filter((specifier) => specifier.startsWith("@/lib/") && specifier !== "@/lib/utils" && specifier !== "@/lib/ai/openrouter-catalog"),
        file,
      ).toEqual([]);
    }
  });

  it("never touches storage, cookies or the console, and never reads the URL", () => {
    for (const file of files) {
      expect(codeOf(file), file).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|console\.|window\.location|location\.(search|href|hash)|useSearchParams/);
    }
  });

  it("has no password input and no named control (nothing could be part of a native submission)", () => {
    for (const file of files) {
      const code = codeOf(file);
      expect(code, file).not.toMatch(/type="password"/);
      expect(code, file).not.toMatch(/\sname=\{?["']?[a-z]/i);
    }
  });

  it("never reads or sends a credential: no key names, no credentials endpoint", () => {
    for (const file of files) {
      const code = codeOf(file);
      expect(code, file).not.toMatch(/OPENROUTER_API_KEY|workspace-credential-types|\/credentials\b|CREDENTIAL_/);
    }
  });
});
