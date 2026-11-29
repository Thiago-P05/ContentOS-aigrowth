import type { DashboardSchedule } from "@/lib/sync/dashboard-schedule";

/**
 * Lógica de la programación del Dashboard (Settings histórico `/account`), sin React.
 *
 * Habla solo con `GET`/`PATCH /api/sync/schedule`. Nunca rellena el formulario con
 * valores supuestos: si la lectura falla, no hay nada que editar.
 */
export type { DashboardSchedule };

export const SCHEDULE_ENDPOINT = "/api/sync/schedule";
export const SCHEDULE_MIGRATION = "supabase/migrations/20261129033334_dashboard_schedule.sql";
/** Solo informativo (texto de ayuda y opción de zona): el valor real lo devuelve la base. */
export const INITIAL_TIME = "06:00";
export const INITIAL_TIME_ZONE = "America/Argentina/Buenos_Aires";

export type ScheduleFailure = {
  message: string;
  missingMigration: boolean;
  /** El servidor pudo haber guardado igual (red caída, 5xx o respuesta inesperada). */
  unconfirmed: boolean;
};

export type ScheduleResult = { ok: true; schedule: DashboardSchedule } | ({ ok: false } & ScheduleFailure);

export type ScheduleState =
  | { phase: "loading" }
  | { phase: "load-error"; failure: ScheduleFailure }
  | {
      phase: "ready";
      saved: DashboardSchedule;
      draft: DashboardSchedule;
      saving: boolean;
      /** No sabemos qué quedó guardado tras un intento sin confirmación. */
      stale: boolean;
      success: string | null;
      failure: ScheduleFailure | null;
    };

export type ScheduleAction =
  | { type: "reload" }
  | { type: "loaded"; result: ScheduleResult }
  | { type: "edit"; patch: Partial<DashboardSchedule> }
  | { type: "discard" }
  | { type: "save-start" }
  | { type: "save-done"; result: ScheduleResult };

export const INITIAL_SCHEDULE_STATE: ScheduleState = { phase: "loading" };

export function isValidTime(time: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

export function isSameSchedule(a: DashboardSchedule, b: DashboardSchedule) {
  return a.enabled === b.enabled && a.time === b.time && a.timeZone === b.timeZone;
}

export function parseScheduleResponse(body: unknown): DashboardSchedule | null {
  if (!body || typeof body !== "object") return null;
  const { enabled, time, timeZone } = body as Record<string, unknown>;
  if (typeof enabled !== "boolean" || typeof time !== "string" || !isValidTime(time)) return null;
  if (typeof timeZone !== "string" || !timeZone) return null;
  return { enabled, time, timeZone };
}

function serverMessage(body: unknown) {
  const error = body && typeof body === "object" ? (body as { error?: unknown }).error : null;
  return typeof error === "string" && error.trim() && error.length <= 300 ? error.trim() : null;
}

function describeFailure(status: number, body: unknown, fallback: string) {
  if (status === 401) return { message: "Tu sesión no está activa. Vuelve a iniciar sesión.", missingMigration: false };
  if (status === 403) {
    return {
      message: "Se rechazó la solicitud por seguridad. Abre ContentOS desde su dirección principal (APP_URL) y vuelve a intentarlo.",
      missingMigration: false,
    };
  }
  if (status === 400) {
    return { message: "El servidor no aceptó la hora o la zona horaria. Revísalas o elige otra zona.", missingMigration: false };
  }
  // Solo el 503 trae un mensaje pensado para mostrarse; el resto no se repite en pantalla.
  const message = (status === 503 && serverMessage(body)) || fallback;
  return { message, missingMigration: status === 503 && /migraci[oó]n/i.test(message) };
}

export async function loadSchedule(signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<ScheduleResult> {
  const fallback = "No se pudo cargar la programación. Revisa tu conexión y reintenta.";
  try {
    const response = await fetchImpl(SCHEDULE_ENDPOINT, { cache: "no-store", credentials: "same-origin", signal });
    const body: unknown = await response.json().catch(() => null);
    const schedule = response.ok ? parseScheduleResponse(body) : null;
    if (schedule) return { ok: true, schedule };
    return { ok: false, unconfirmed: false, ...describeFailure(response.status, body, fallback) };
  } catch {
    return { ok: false, message: fallback, missingMigration: false, unconfirmed: false };
  }
}

/** Éxito únicamente si el servidor responde 2xx con exactamente lo que se envió. */
export async function saveSchedule(schedule: DashboardSchedule, fetchImpl: typeof fetch = fetch): Promise<ScheduleResult> {
  const fallback = "El servidor no confirmó la operación.";
  const sent = { enabled: schedule.enabled, time: schedule.time, timeZone: schedule.timeZone };
  try {
    const response = await fetchImpl(SCHEDULE_ENDPOINT, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      credentials: "same-origin",
      body: JSON.stringify(sent),
    });
    const body: unknown = await response.json().catch(() => null);
    const returned = response.ok ? parseScheduleResponse(body) : null;
    if (returned && isSameSchedule(returned, sent)) return { ok: true, schedule: returned };
    // Un 4xx es un rechazo seguro. Un 5xx puede ocurrir después de escribir (falla la relectura).
    const rejected = response.status >= 400 && response.status < 500;
    return { ok: false, unconfirmed: !rejected, ...describeFailure(response.status, body, fallback) };
  } catch {
    return { ok: false, message: "Se perdió la conexión con el servidor.", missingMigration: false, unconfirmed: true };
  }
}

/** Qué significa lo recién guardado, según cuándo lo aplica la base. */
export function savedMessage(previous: DashboardSchedule, next: DashboardSchedule) {
  if (!next.enabled) {
    return previous.enabled
      ? "Programación guardada. La sincronización quedó en pausa desde ahora."
      : "Programación guardada. La sincronización sigue en pausa.";
  }
  if (isSameSchedule(previous, next)) return "Programación guardada.";
  return `Programación guardada. Rige desde el siguiente día local: ${next.time} (${next.timeZone}).`;
}

export function isDirty(state: ScheduleState) {
  return state.phase === "ready" && !isSameSchedule(state.saved, state.draft);
}

export function canSave(state: ScheduleState) {
  return state.phase === "ready" && !state.saving && (isDirty(state) || state.stale) && isValidTime(state.draft.time);
}

export function scheduleReducer(state: ScheduleState, action: ScheduleAction): ScheduleState {
  if (action.type === "reload") return { phase: "loading" };
  if (action.type === "loaded") {
    if (!action.result.ok) return { phase: "load-error", failure: action.result };
    const { schedule } = action.result;
    return { phase: "ready", saved: schedule, draft: schedule, saving: false, stale: false, success: null, failure: null };
  }
  if (state.phase !== "ready") return state;

  switch (action.type) {
    case "edit":
      if (state.saving) return state;
      return { ...state, draft: { ...state.draft, ...action.patch }, success: null, failure: null };
    case "discard":
      if (state.saving) return state;
      return { ...state, draft: state.saved, success: null, failure: null };
    case "save-start":
      return { ...state, saving: true, success: null, failure: null };
    case "save-done": {
      const { result } = action;
      if (!result.ok) return { ...state, saving: false, failure: result, stale: state.stale || result.unconfirmed };
      return {
        ...state,
        saved: result.schedule,
        draft: result.schedule,
        saving: false,
        stale: false,
        success: savedMessage(state.saved, result.schedule),
        failure: null,
      };
    }
  }
}

function supportedTimeZones(): string[] {
  return typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
}

/**
 * Zonas IANA agrupadas por región. Siempre incluye la guardada y la inicial:
 * `Intl` puede listar solo el alias antiguo (p. ej. `America/Buenos_Aires`).
 */
export function timeZoneGroups(current: string, supported: string[] = supportedTimeZones()) {
  const zones = [...new Set([...supported, INITIAL_TIME_ZONE, "UTC", current])].filter(Boolean).sort();
  const groups = new Map<string, string[]>();
  for (const zone of zones) {
    const region = zone.includes("/") ? zone.slice(0, zone.indexOf("/")) : "Otras";
    groups.set(region, [...(groups.get(region) ?? []), zone]);
  }
  return [...groups].map(([region, list]) => ({ region, zones: list }));
}
