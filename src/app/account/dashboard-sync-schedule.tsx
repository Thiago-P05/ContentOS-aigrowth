"use client";

import { useEffect, useId, useMemo, useReducer, useRef, useState, type FormEvent, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  canSave,
  INITIAL_SCHEDULE_STATE,
  INITIAL_TIME,
  INITIAL_TIME_ZONE,
  isDirty,
  isValidTime,
  loadSchedule,
  saveSchedule,
  SCHEDULE_MIGRATION,
  scheduleReducer,
  timeZoneGroups,
  type DashboardSchedule,
  type ScheduleFailure,
  type ScheduleState,
} from "./dashboard-sync-schedule-model";

type ReadyState = Extract<ScheduleState, { phase: "ready" }>;

type ViewHandlers = {
  onEdit: (patch: Partial<DashboardSchedule>) => void;
  onSave: () => void;
  onDiscard: () => void;
  onReload: () => void;
};

const focusRing = "focus-visible:ring-2 focus-visible:ring-focus";
const fieldSize = "h-11 sm:h-9";

function describeSchedule(schedule: DashboardSchedule) {
  return `${schedule.enabled ? "activa" : "en pausa"}, ${schedule.time} (${schedule.timeZone})`;
}

function MigrationHint({ failure }: { failure: ScheduleFailure }) {
  if (!failure.missingMigration) return null;

  return (
    <p className="mt-1 text-body-sm leading-6">
      Comprueba que la migración SQL <code className="break-all font-mono">{SCHEDULE_MIGRATION}</code> esté aplicada en
      la base de datos de esta instalación. Si ya lo está, revisa la conexión con Supabase.
    </p>
  );
}

function ScheduleForm({
  state,
  onEdit,
  onSave,
  onDiscard,
  onReload,
}: { state: ReadyState } & ViewHandlers) {
  const id = useId();
  const ids = {
    enabled: `${id}-enabled`,
    enabledHint: `${id}-enabled-hint`,
    time: `${id}-time`,
    timeHint: `${id}-time-hint`,
    zone: `${id}-zone`,
    zoneHint: `${id}-zone-hint`,
    error: `${id}-error`,
  };
  const { draft, saved, saving, stale, success, failure } = state;
  const groups = useMemo(() => timeZoneGroups(saved.timeZone), [saved.timeZone]);
  const dirty = isDirty(state);
  const timeValid = isValidTime(draft.time);
  const saveBlocked = !canSave(state);
  const discardBlocked = saving || (!dirty && !stale);

  const enabledHint = stale
    ? `Elegida: ${draft.enabled ? "activa" : "en pausa"} (sin confirmar).`
    : draft.enabled === saved.enabled
      ? saved.enabled
        ? "Activa."
        : "En pausa."
      : draft.enabled
        ? "Se reactivará al guardar y regirá desde el siguiente día local."
        : "Se pausará apenas guardes.";

  // Con un fallo visible habla la alerta; sin confirmación no se afirma qué quedó guardado.
  let status = "";
  if (saving) status = "Guardando programación…";
  else if (success) status = success;
  else if (!failure && stale) status = "Sin confirmar qué quedó guardado. Vuelve a guardar o recarga.";
  else if (!failure && dirty) status = `Cambios sin guardar. Sigue guardado: ${describeSchedule(saved)}.`;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave();
  }

  return (
    <form onSubmit={submit} noValidate aria-busy={saving || undefined} className="mt-5">
      <div className="flex items-center justify-between gap-4 rounded-md border border-line bg-surface-elevated p-4">
        <div className="min-w-0">
          <Label htmlFor={ids.enabled} className="text-lead leading-5">
            Sincronización automática
          </Label>
          <p id={ids.enabledHint} className="mt-1.5 text-body-sm leading-5 text-muted-foreground">
            {enabledHint}
          </p>
        </div>
        <Switch
          id={ids.enabled}
          checked={draft.enabled}
          onCheckedChange={(enabled) => onEdit({ enabled })}
          aria-describedby={ids.enabledHint}
          aria-disabled={saving || undefined}
          // Borde visible apagado: el riel del token casi no contrasta con la tarjeta.
          className={`${focusRing} data-unchecked:border-muted-foreground`}
        />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor={ids.time}>Hora local</Label>
          <Input
            id={ids.time}
            type="time"
            name="time"
            required
            value={draft.time}
            onChange={(event) => onEdit({ time: event.target.value })}
            readOnly={saving}
            aria-invalid={timeValid ? undefined : true}
            aria-describedby={ids.timeHint}
            className={`${fieldSize} ${focusRing}`}
          />
          <p id={ids.timeHint} className={`text-body-sm leading-5 ${timeValid ? "text-muted-foreground" : "text-danger"}`}>
            {timeValid ? `Valor inicial: ${INITIAL_TIME}.` : `Completa la hora, por ejemplo ${INITIAL_TIME}.`}
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor={ids.zone}>Zona horaria</Label>
          <select
            id={ids.zone}
            name="timeZone"
            value={draft.timeZone}
            onChange={(event) => onEdit({ timeZone: event.target.value })}
            aria-disabled={saving || undefined}
            aria-describedby={ids.zoneHint}
            className={`${fieldSize} ${focusRing} w-full min-w-0 rounded-2xl border border-transparent bg-input/50 px-2.5 text-base text-foreground outline-none aria-disabled:opacity-50 md:text-sm`}
          >
            {groups.map((group) => (
              <optgroup key={group.region} label={group.region}>
                {group.zones.map((zone) => (
                  <option key={zone} value={zone} className="bg-popover text-popover-foreground">
                    {zone}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <p id={ids.zoneHint} className="break-words text-body-sm leading-5 text-muted-foreground">
            Valor inicial: {INITIAL_TIME_ZONE}.
          </p>
        </div>
      </div>

      {failure ? (
        <div id={ids.error} role="alert" className="mt-4 rounded-md border border-danger/20 bg-danger/[0.06] px-4 py-3 text-body text-danger">
          <p>
            {failure.unconfirmed ? "No se pudo confirmar el guardado." : "No se guardó."} {failure.message}
          </p>
          <MigrationHint failure={failure} />
          <p className="mt-1 text-body-sm leading-6">Tus cambios siguen en el formulario.</p>
        </div>
      ) : null}

      <div className="mt-5 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p
          role="status"
          className={`min-w-0 break-words text-body-sm leading-5 ${success ? "text-success" : dirty || stale ? "font-medium text-foreground" : "text-muted-foreground"}`}
        >
          {status}
        </p>
        {/* aria-disabled (no `disabled`) para no perder el foco del teclado al guardar o descartar. */}
        <div className="flex shrink-0 flex-col-reverse gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => {
              if (!discardBlocked) (stale ? onReload : onDiscard)();
            }}
            aria-disabled={discardBlocked || undefined}
            className={`${fieldSize} ${focusRing} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
          >
            {stale ? "Recargar lo guardado" : "Descartar cambios"}
          </Button>
          <Button
            type="submit"
            size="lg"
            aria-disabled={saveBlocked || undefined}
            aria-describedby={failure ? ids.error : undefined}
            className={`${fieldSize} ${focusRing} focus-visible:ring-offset-2 focus-visible:ring-offset-card aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
          >
            {saving ? "Guardando…" : "Guardar programación"}
          </Button>
        </div>
      </div>
    </form>
  );
}

export function DashboardSyncScheduleView({
  state,
  headingRef,
  ...handlers
}: { state: ScheduleState; headingRef?: Ref<HTMLHeadingElement> } & ViewHandlers) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="ds-animate-in ds-delay-3 glass-panel rounded-lg p-5 sm:p-6">
      <p className="font-mono text-micro uppercase tracking-caps-wide text-muted-foreground">Programación diaria</p>
      <h2
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        className="mt-2 rounded-sm text-[1.2rem] font-semibold tracking-display text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        Sincronización del Dashboard
      </h2>
      <p className="mt-2 max-w-2xl text-body leading-7 text-muted-foreground">
        Actualiza una vez al día los datos del Dashboard, y nada más: no publica contenido ni ejecuta la sincronización
        completa.
      </p>

      {state.phase === "loading" ? (
        <div className="mt-5">
          <p role="status" className="text-body-sm text-muted-foreground">
            Cargando programación…
          </p>
          <div aria-hidden="true" className="mt-3 animate-pulse space-y-3 motion-reduce:animate-none">
            <div className="h-16 rounded-md bg-surface-elevated" />
            <div className="h-11 rounded-md bg-surface-elevated sm:h-9" />
          </div>
        </div>
      ) : null}

      {state.phase === "load-error" ? (
        <div className="mt-5 rounded-md border border-danger/20 bg-danger/[0.06] p-4">
          <div role="alert" className="text-body text-danger">
            <p>{state.failure.message}</p>
            <MigrationHint failure={state.failure} />
          </div>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={handlers.onReload}
            className={`mt-3 ${fieldSize} ${focusRing}`}
          >
            Reintentar
          </Button>
        </div>
      ) : null}

      {state.phase === "ready" ? <ScheduleForm state={state} {...handlers} /> : null}

      <ul className="mt-5 list-disc space-y-1 pl-4 text-body-sm leading-5 text-muted-foreground">
        <li>La pausa rige apenas la guardas.</li>
        <li>Los cambios de hora o zona, y la reactivación, rigen desde el siguiente día local.</li>
        <li>
          Requiere el tick de la instalación, la tarea que llama a ContentOS cada minuto. Guardar aquí no lo instala ni
          comprueba que esté funcionando.
        </li>
        <li>
          Hay una ventana de dos horas desde la hora elegida, sin pasar a la fecha siguiente. Si el tick no llega dentro
          de ella, ese día no se sincroniza.
        </li>
      </ul>
    </section>
  );
}

export function DashboardSyncSchedule() {
  const [state, dispatch] = useReducer(scheduleReducer, INITIAL_SCHEDULE_STATE);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const inFlight = useRef(false);

  // La lectura es del cliente: no retrasa el render de las conexiones.
  useEffect(() => {
    const controller = new AbortController();
    void loadSchedule(controller.signal).then((result) => {
      if (!controller.signal.aborted) dispatch({ type: "loaded", result });
    });
    return () => controller.abort();
  }, [attempt]);

  function reload() {
    // El botón que dispara la recarga desaparece: el foco queda en el título de la sección.
    heading.current?.focus();
    dispatch({ type: "reload" });
    setAttempt((value) => value + 1);
  }

  async function save() {
    if (inFlight.current || state.phase !== "ready" || !canSave(state)) return;
    inFlight.current = true;
    dispatch({ type: "save-start" });
    const result = await saveSchedule(state.draft);
    inFlight.current = false;
    dispatch({ type: "save-done", result });
  }

  return (
    <DashboardSyncScheduleView
      state={state}
      headingRef={heading}
      onEdit={(patch) => dispatch({ type: "edit", patch })}
      onSave={() => void save()}
      onDiscard={() => dispatch({ type: "discard" })}
      onReload={reload}
    />
  );
}
