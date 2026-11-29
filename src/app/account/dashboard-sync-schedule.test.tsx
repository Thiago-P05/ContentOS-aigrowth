import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DashboardSyncSchedule, DashboardSyncScheduleView } from "./dashboard-sync-schedule";
import {
  canSave,
  INITIAL_SCHEDULE_STATE,
  isDirty,
  loadSchedule,
  saveSchedule,
  scheduleReducer,
  timeZoneGroups,
  type DashboardSchedule,
  type ScheduleAction,
  type ScheduleResult,
  type ScheduleState,
} from "./dashboard-sync-schedule-model";

const DEFAULT: DashboardSchedule = { enabled: true, time: "06:00", timeZone: "America/Argentina/Buenos_Aires" };
const MIGRATION_ERROR = "Programación no disponible. Verifica la instalación de la migración.";

function backend(status: number, body: unknown) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
}

function reduce(actions: ScheduleAction[], from: ScheduleState = INITIAL_SCHEDULE_STATE) {
  return actions.reduce(scheduleReducer, from);
}

const loaded = (schedule = DEFAULT) => reduce([{ type: "loaded", result: { ok: true, schedule } }]);
const failed = (unconfirmed: boolean): ScheduleResult => ({
  ok: false,
  unconfirmed,
  missingMigration: false,
  message: "detalle",
});

function render(state: ScheduleState) {
  const noop = () => {};
  return renderToStaticMarkup(
    <DashboardSyncScheduleView state={state} onEdit={noop} onSave={noop} onDiscard={noop} onReload={noop} />,
  );
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const button = (html: string, label: string) => html.match(new RegExp(`<button[^>]*>${label}</button>`))?.[0] ?? "";

describe("schedule API client", () => {
  it("reads the schedule without caching", async () => {
    const fetchImpl = backend(200, DEFAULT);

    expect(await loadSchedule(undefined, fetchImpl)).toEqual({ ok: true, schedule: DEFAULT });
    expect(fetchImpl).toHaveBeenCalledWith("/api/sync/schedule", expect.objectContaining({ cache: "no-store" }));
  });

  it("flags a missing migration from the 503 and never invents a schedule", async () => {
    expect(await loadSchedule(undefined, backend(503, { error: MIGRATION_ERROR }))).toEqual({
      ok: false,
      message: MIGRATION_ERROR,
      missingMigration: true,
      unconfirmed: false,
    });
  });

  it("treats network failures, malformed 200s and unexpected errors as failures without echoing internals", async () => {
    const results = await Promise.all([
      loadSchedule(undefined, vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"))),
      loadSchedule(undefined, backend(200, { enabled: "yes" })),
      loadSchedule(undefined, backend(500, { error: "stack: secret" })),
    ]);

    for (const result of results) {
      expect(result).toMatchObject({ ok: false, message: expect.stringContaining("No se pudo cargar") });
    }
  });

  it("PATCHes exactly the three contract fields", async () => {
    const next = { enabled: false, time: "23:30", timeZone: "UTC" };
    const fetchImpl = backend(200, next);

    expect(await saveSchedule({ ...next, extra: 1 } as DashboardSchedule, fetchImpl)).toEqual({ ok: true, schedule: next });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/sync/schedule");
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(String(init?.body))).toEqual(next);
  });

  it("reports success only when the server returns what was sent", async () => {
    const next = { ...DEFAULT, time: "07:00" };

    for (const fetchImpl of [backend(200, DEFAULT), backend(200, {}), backend(204 + 1, null)]) {
      expect(await saveSchedule(next, fetchImpl)).toMatchObject({ ok: false, unconfirmed: true });
    }
  });

  it("separates rejected saves (4xx) from unconfirmed ones (5xx, network)", async () => {
    for (const status of [400, 401, 403, 413]) {
      expect(await saveSchedule(DEFAULT, backend(status, { error: "Forbidden" }))).toMatchObject({
        ok: false,
        unconfirmed: false,
        message: expect.not.stringContaining("Forbidden"),
      });
    }
    expect(await saveSchedule(DEFAULT, backend(503, { error: MIGRATION_ERROR }))).toMatchObject({
      unconfirmed: true,
      missingMigration: true,
    });
    expect(await saveSchedule(DEFAULT, vi.fn<typeof fetch>().mockRejectedValue(new Error("x")))).toMatchObject({
      unconfirmed: true,
    });
  });
});

describe("schedule state", () => {
  it("is clean after loading, dirty after an edit and clean again after reverting or discarding", () => {
    const clean = loaded();
    const dirty = reduce([{ type: "edit", patch: { time: "07:00" } }], clean);

    expect([isDirty(clean), canSave(clean)]).toEqual([false, false]);
    expect([isDirty(dirty), canSave(dirty)]).toEqual([true, true]);
    expect(isDirty(reduce([{ type: "edit", patch: { time: "06:00" } }], dirty))).toBe(false);
    expect(isDirty(reduce([{ type: "discard" }], dirty))).toBe(false);
  });

  it("blocks saving an empty time and ignores edits while saving", () => {
    expect(canSave(reduce([{ type: "edit", patch: { time: "" } }], loaded()))).toBe(false);

    const saving = reduce([{ type: "edit", patch: { enabled: false } }, { type: "save-start" }], loaded());
    expect(canSave(saving)).toBe(false);
    expect(reduce([{ type: "edit", patch: { time: "09:00" } }, { type: "discard" }], saving)).toBe(saving);
  });

  it("explains when each saved change takes effect", () => {
    const save = (from: DashboardSchedule, to: DashboardSchedule) =>
      reduce([{ type: "save-done", result: { ok: true, schedule: to } }], loaded(from));
    const paused = { ...DEFAULT, enabled: false };

    expect(save(DEFAULT, paused)).toMatchObject({ success: expect.stringContaining("en pausa desde ahora") });
    expect(save(paused, { ...paused, time: "08:00" })).toMatchObject({ success: expect.stringContaining("sigue en pausa") });
    expect(save(paused, DEFAULT)).toMatchObject({ success: expect.stringContaining("siguiente día local") });
    expect(save(DEFAULT, { ...DEFAULT, timeZone: "UTC" })).toMatchObject({
      success: expect.stringContaining("06:00 (UTC)"),
    });
  });

  it("keeps the draft on failure and stays saveable when the outcome is unknown", () => {
    const dirty = reduce([{ type: "edit", patch: { enabled: false } }, { type: "save-start" }], loaded());
    const rejected = reduce([{ type: "save-done", result: failed(false) }], dirty);
    const unknown = reduce([{ type: "save-done", result: failed(true) }], dirty);
    const reverted = reduce([{ type: "edit", patch: { enabled: true } }], unknown);

    expect(rejected).toMatchObject({ draft: { enabled: false }, saved: DEFAULT, success: null, stale: false });
    expect(unknown).toMatchObject({ draft: { enabled: false }, success: null, stale: true });
    expect([isDirty(reverted), canSave(reverted)]).toEqual([false, true]);
  });
});

describe("schedule section render", () => {
  it("server-renders a non-blocking loading state with the rules of the schedule", () => {
    const html = renderToStaticMarkup(<DashboardSyncSchedule />);

    expect(html).toContain("Sincronización del Dashboard");
    expect(text(html)).toContain("Cargando programación…");
    expect(text(html)).toContain("no publica contenido");
    expect(text(html)).toContain("La pausa rige apenas la guardas");
    expect(text(html)).toContain("rigen desde el siguiente día local");
    expect(text(html)).toContain("Requiere el tick de la instalación");
    expect(text(html)).toContain("dos horas desde la hora elegida, sin pasar a la fecha siguiente");
    expect(html).not.toContain("<form");
  });

  it("shows the migration hint and a retry instead of a form", () => {
    const html = render(
      reduce([
        { type: "loaded", result: { ok: false, message: MIGRATION_ERROR, missingMigration: true, unconfirmed: false } },
      ]),
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain("supabase/migrations/20261129033334_dashboard_schedule.sql");
    expect(button(html, "Reintentar")).not.toBe("");
    expect(html).not.toContain("<form");
  });

  it("renders the saved default with labelled controls and nothing to save", () => {
    const html = render(loaded());

    expect(html).toMatch(/<button[^>]*role="switch"[^>]*aria-checked="true"/);
    expect(html).toMatch(/<input[^>]*type="time"[^>]*value="06:00"/);
    expect(html).toContain('<option value="America/Argentina/Buenos_Aires" class="bg-popover text-popover-foreground" selected="">');
    for (const [, id] of html.matchAll(/<label[^>]*for="([^"]+)"/g)) expect(html).toContain(`id="${id}"`);
    expect(html.match(/<label/g)).toHaveLength(3);
    expect(button(html, "Guardar programación")).toContain('aria-disabled="true"');
    expect(button(html, "Descartar cambios")).toContain('aria-disabled="true"');
    expect(html).not.toContain("Programación guardada");
  });

  it("warns that a pause is not applied until it is saved", () => {
    const html = render(reduce([{ type: "edit", patch: { enabled: false } }], loaded()));

    expect(text(html)).toContain("Se pausará apenas guardes.");
    expect(text(html)).toContain("Cambios sin guardar. Sigue guardado: activa, 06:00");
    expect(button(html, "Guardar programación")).not.toContain('aria-disabled="true"');
  });

  it("announces saving and success without disabling the focused button", () => {
    const saving = reduce([{ type: "edit", patch: { enabled: false } }, { type: "save-start" }], loaded());
    const done = reduce([{ type: "save-done", result: { ok: true, schedule: { ...DEFAULT, enabled: false } } }], saving);

    expect(button(render(saving), "Guardando…")).toContain('aria-disabled="true"');
    expect(button(render(saving), "Guardando…")).not.toContain(' disabled=""');
    expect(render(done)).toMatch(/role="status"[^>]*>Programación guardada\. La sincronización quedó en pausa/);
    expect(render(done)).not.toContain('role="alert"');
  });

  it("shows an unconfirmed save as an alert, without success, offering to reload", () => {
    const html = render(
      reduce(
        [{ type: "edit", patch: { enabled: false } }, { type: "save-start" }, { type: "save-done", result: failed(true) }],
        loaded(),
      ),
    );

    expect(html).toContain('role="alert"');
    expect(text(html)).toContain("No se pudo confirmar el guardado. detalle");
    expect(text(html)).not.toContain("Programación guardada.");
    expect(button(html, "Recargar lo guardado")).not.toBe("");
  });
});

describe("time zone options", () => {
  it("always offers the saved and initial zones, even when Intl lists only legacy aliases", () => {
    const groups = timeZoneGroups("Europe/Madrid", ["America/Buenos_Aires", "Europe/Madrid"]);

    expect(groups).toEqual([
      { region: "America", zones: ["America/Argentina/Buenos_Aires", "America/Buenos_Aires"] },
      { region: "Europe", zones: ["Europe/Madrid"] },
      { region: "Otras", zones: ["UTC"] },
    ]);
  });
});
