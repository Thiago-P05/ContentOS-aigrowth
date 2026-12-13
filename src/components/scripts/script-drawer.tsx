"use client";

import { CalendarDays, Check, Expand, LoaderCircle, Minimize2, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PlatformIcon } from "@/components/platform-icon";
import { ScriptBlockEditor } from "@/components/scripts/script-block-editor";
import { scriptContentItemIds } from "@/components/scripts/script-content-items";
import { fingerprintWithSavedAssociations, flushAfterPendingSave } from "@/components/scripts/script-save-helpers";
import { activeWorkflowColumns, resolveWorkflowColumnId, workflowStateOptions } from "@/components/scripts/workflow-states";
import { formatAccountName } from "@/lib/format";
import { SCRIPT_FORMATS, normalizeScriptDocument, type ScriptWorkflowColumn } from "@/lib/scripts";
import type { ContentScript, PlatformConnection } from "@/lib/types";

/** Valor de UI de «Sin estado» en el Select (Radix no admite `value=""`). Nunca se envía ni se guarda: el guion usa `null`. */
const NO_STATE_SELECT_VALUE = "__no-workflow-state__";

function localDate(value: string | null) {
  return value ? value.slice(0, 10) : "";
}

/** Normaliza el alias singular y el arreglo para que el borrador no arranque con una forma ambigua. */
function normalizeContentAssociations(script: ContentScript): ContentScript {
  const sourceContentItemIds = scriptContentItemIds(script);
  return {
    ...script,
    sourceContentItemId: sourceContentItemIds.length === 1 ? sourceContentItemIds[0] : null,
    sourceContentItemIds,
  };
}

/** Forma canónica que usan el borrador y los fingerprints: documento normalizado y vínculos sin ambigüedad. */
function normalizeScript(script: ContentScript): ContentScript {
  return { ...normalizeContentAssociations(script), document: normalizeScriptDocument(script.document) };
}

function scriptFingerprint(script: ContentScript) {
  return JSON.stringify(normalizeScript(script));
}

export function ScriptDrawer({
  script,
  connections,
  workflowColumns,
  allowImageUploads = true,
  onClose,
  onSave,
  onDelete,
}: {
  script: ContentScript | null;
  connections: PlatformConnection[];
  workflowColumns: ScriptWorkflowColumn[];
  allowImageUploads?: boolean;
  onClose: () => void;
  onSave: (script: ContentScript) => Promise<ContentScript | void>;
  onDelete: (scriptId: string) => Promise<void>;
}) {
  if (!script) return null;
  return <ScriptDrawerContent key={script.id} script={script} connections={connections} workflowColumns={workflowColumns} allowImageUploads={allowImageUploads} onClose={onClose} onSave={onSave} onDelete={onDelete} />;
}

function ScriptDrawerContent({
  script,
  connections,
  workflowColumns,
  allowImageUploads,
  onClose,
  onSave,
  onDelete,
}: {
  script: ContentScript;
  connections: PlatformConnection[];
  workflowColumns: ScriptWorkflowColumn[];
  allowImageUploads: boolean;
  onClose: () => void;
  onSave: (script: ContentScript) => Promise<ContentScript | void>;
  onDelete: (scriptId: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<ContentScript>(() => normalizeScript(script));
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [deleting, setDeleting] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [areDetailsHidden, setAreDetailsHidden] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [attachmentWriting, setAttachmentWriting] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closeBlocked, setCloseBlocked] = useState(false);
  const [editorError, setEditorError] = useState(false);
  const editorErrorRef = useRef(false);
  const [displayedSavedFingerprint, setDisplayedSavedFingerprint] = useState(() => scriptFingerprint(script));
  // Revisión del editor de bloques: solo avanza cuando un cambio externo reemplaza el documento.
  const [editorRevision, setEditorRevision] = useState(0);
  const attachmentWritingRef = useRef(false);
  const closingRef = useRef(false);
  const savedFingerprint = useRef(scriptFingerprint(script));
  const latestDraft = useRef(draft);
  const revision = useRef(script.updatedAt);
  const [conflict, setConflict] = useState(false);
  const savePromise = useRef<Promise<boolean> | null>(null);
  const saveLatestDraftRef = useRef<() => Promise<boolean>>(async () => false);
  const appliedExternalFingerprint = useRef(scriptFingerprint(script));

  const saveLatestDraft = useCallback(async () => {
    if (editorErrorRef.current) return false;
    if (savePromise.current) {
      return flushAfterPendingSave(savePromise.current, () => saveLatestDraftRef.current());
    }

    const snapshot = latestDraft.current;
    const fingerprint = JSON.stringify(snapshot);

    if (savedFingerprint.current === fingerprint) {
      return true;
    }

    const pendingSave = (async () => {
      setSaveState("saving");

      try {
        const saved = await onSave({ ...snapshot, updatedAt: revision.current });
        if (saved) revision.current = saved.updatedAt;
        setConflict(false);
        // El PATCH no persiste vínculos: si una asociación cambió mientras este guardado estaba en vuelo,
        // el fingerprint conserva los IDs actuales y solo deja sucios los cambios reales del documento.
        const savedValue = fingerprintWithSavedAssociations(fingerprint, scriptContentItemIds(latestDraft.current));
        savedFingerprint.current = savedValue;
        setDisplayedSavedFingerprint(savedValue);
        setSaveState("saved");
        return true;
      } catch (error) {
        if (error instanceof Error && "status" in error && error.status === 409) setConflict(true);
        setSaveError(error instanceof Error ? error.message : "No se pudo guardar el guion.");
        setSaveState("error");
        return false;
      }
    })();

    savePromise.current = pendingSave;
    const saved = await pendingSave;

    if (savePromise.current === pendingSave) {
      savePromise.current = null;
    }

    if (editorErrorRef.current) return false;
    return saved && savedFingerprint.current !== JSON.stringify(latestDraft.current)
      ? saveLatestDraftRef.current()
      : saved;
  }, [onSave]);

  useEffect(() => {
    saveLatestDraftRef.current = saveLatestDraft;
  }, [saveLatestDraft]);

  const closeAfterSaving = useCallback(async () => {
    if (attachmentWritingRef.current) {
      setCloseBlocked(true);
      return;
    }
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    try {
      if (await saveLatestDraft() && !editorErrorRef.current) onClose();
    } finally {
      closingRef.current = false;
      setClosing(false);
    }
  }, [onClose, saveLatestDraft]);

  useEffect(() => {
    if (editorError || savedFingerprint.current === JSON.stringify(draft)) return;

    const timeout = window.setTimeout(() => void saveLatestDraft(), 700);

    return () => window.clearTimeout(timeout);
  }, [draft, editorError, saveLatestDraft]);

  // Versiones externas (otra pestaña, el MCP o el polling de Guiones): solo se aplican sobre un borrador limpio.
  // Nunca pisan una edición en curso ni remontan el editor por una respuesta de guardado propio.
  useEffect(() => {
    const incoming = normalizeScript(script);
    const incomingFingerprint = JSON.stringify(incoming);
    if (incomingFingerprint === appliedExternalFingerprint.current) return;

    const busy = savePromise.current !== null
      || saveState === "saving"
      || attachmentWriting
      || closing
      || deleting
      || editorError
      || saveState === "error";
    if (busy) return;
    if (JSON.stringify(latestDraft.current) !== savedFingerprint.current) return;

    // Una versión más vieja que la que ya tenemos (p. ej. una respuesta que llegó tarde) no vuelve atrás el estado.
    if (incoming.updatedAt < latestDraft.current.updatedAt) {
      appliedExternalFingerprint.current = incomingFingerprint;
      return;
    }

    const documentChanged = JSON.stringify(incoming.document) !== JSON.stringify(normalizeScriptDocument(latestDraft.current.document));
    revision.current = incoming.updatedAt;
    latestDraft.current = incoming;
    savedFingerprint.current = incomingFingerprint;
    appliedExternalFingerprint.current = incomingFingerprint;
    setDisplayedSavedFingerprint(incomingFingerprint);
    setDraft(incoming);
    setSaveError(null);
    setSaveState("saved");
    if (documentChanged) setEditorRevision((revision) => revision + 1);
  }, [script, saveState, attachmentWriting, closing, deleting, editorError]);

  useEffect(() => {
    if (!editorError) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [editorError]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (isDeleteDialogOpen) {
          if (!deleting) setIsDeleteDialogOpen(false);
          return;
        }
        void closeAfterSaving();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveLatestDraft();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeAfterSaving, deleting, isDeleteDialogOpen, saveLatestDraft]);

  const update = (patch: Partial<ContentScript>) => {
    if (closingRef.current) return;
    setSaveError(null);
    setSaveState("idle");
    const next = { ...latestDraft.current, ...patch };
    latestDraft.current = next;
    setDraft(next);
  };

  const stateTriggerId = useId();
  const panelId = useId();
  const expandLabel = isExpanded ? "Contraer panel" : "Expandir panel";
  const activeColumns = activeWorkflowColumns(workflowColumns);
  const activeColumnIds = new Set(activeColumns.map((column) => column.id));
  const stateOptions = workflowStateOptions(activeColumns).map((option) => ({ value: option.id ?? NO_STATE_SELECT_VALUE, label: option.name }));
  // Una columna que ya no está activa se muestra como «Sin estado» sin reescribir el guion.
  const stateSelectValue = resolveWorkflowColumnId(draft.workflowColumnId, activeColumnIds) ?? NO_STATE_SELECT_VALUE;
  const scheduledDate = draft.scheduledAt ? new Date(`${localDate(draft.scheduledAt)}T12:00:00`) : undefined;

  const togglePlatform = (platform: ContentScript["targetPlatforms"][number]) => {
    update({
      targetPlatforms: draft.targetPlatforms.includes(platform)
        ? draft.targetPlatforms.filter((item) => item !== platform)
        : [...draft.targetPlatforms, platform],
    });
  };

  const toggleConnection = (connection: PlatformConnection) => {
    const included = draft.targetConnectionIds.includes(connection.id);
    const targetConnectionIds = included
      ? draft.targetConnectionIds.filter((id) => id !== connection.id)
      : [...draft.targetConnectionIds, connection.id];
    const targetPlatforms = included
      ? draft.targetPlatforms
      : [...new Set([...draft.targetPlatforms, connection.platform])];
    update({ targetConnectionIds, targetPlatforms });
  };

  const saveNow = saveLatestDraft;

  const remove = async () => {
    if (attachmentWritingRef.current || closingRef.current || editorErrorRef.current) return;
    setDeleting(true);
    try {
      await onDelete(draft.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  const saveLabel = editorError
    ? "Cambios sin guardar"
    : saveState === "error"
    ? saveError ?? "No se pudo guardar"
    : saveState === "saving"
      ? "Guardando"
      : attachmentWriting
        ? "Procesando imagen"
        : saveState === "saved"
          ? displayedSavedFingerprint === JSON.stringify(draft) ? "Guardado" : "Cambios pendientes"
          : "Guion";

  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-background/45 backdrop-blur-[1px]" role="presentation">
      <section
        id={panelId}
        aria-label="Editor de guion"
        role="dialog"
        aria-modal="true"
        className={`flex h-dvh w-full flex-col border-l border-line bg-background shadow-2xl transition-[max-width] duration-300 ${isExpanded ? "max-w-none" : "max-w-[720px]"}`}
      >
        <header className="flex shrink-0 items-center justify-between border-b border-line bg-surface/60 px-5 py-3">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            {saveState === "saving" ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            <span role={saveState === "error" ? "alert" : "status"}>{saveLabel}</span>
            {conflict && <button type="button" className="underline" disabled={attachmentWriting || saveState === "saving"} onClick={() => {
              if (window.confirm("¿Descartar tus cambios locales y cerrar el guion?")) onClose();
            }}>Descartar cambios locales</button>}
          </div>
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => setAreDetailsHidden((current) => !current)} aria-pressed={areDetailsHidden} aria-label={areDetailsHidden ? "Mostrar detalles" : "Ocultar detalles"}>
              <SlidersHorizontal className="size-3.5" />
              <span className="hidden sm:inline">{areDetailsHidden ? "Mostrar detalles" : "Ocultar detalles"}</span>
            </Button>
            {/* Hasta 720px el panel ya ocupa todo el ancho: ahí el control no tendría efecto. */}
            <Button type="button" variant="ghost" size="sm" onClick={() => setIsExpanded((current) => !current)} aria-expanded={isExpanded} aria-controls={panelId} aria-label={expandLabel} title={expandLabel} className="hidden min-[721px]:inline-flex">
              {isExpanded ? <Minimize2 className="size-3.5" /> : <Expand className="size-3.5" />}
              {isExpanded ? "Contraer" : "Expandir"}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setIsDeleteDialogOpen(true)} disabled={deleting || attachmentWriting || closing || editorError} className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label="Eliminar guion">
              <Trash2 className="size-4" />
              Eliminar
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => void closeAfterSaving()} aria-label="Cerrar editor">
              <X className="size-4" />
            </Button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <fieldset disabled={closing} className={`mx-auto flex min-h-full w-full flex-col px-5 py-7 sm:px-8 ${isExpanded ? "max-w-6xl" : "max-w-3xl"}`}>
            <input
              value={draft.title}
              onChange={(event) => update({ title: event.target.value })}
              placeholder="Sin titulo"
              className="w-full border-0 bg-transparent text-3xl font-semibold tracking-[-0.05em] text-foreground outline-none placeholder:text-muted-foreground"
              aria-label="Titulo del guion"
            />

            {!areDetailsHidden ? <div className="mt-7 grid gap-x-5 gap-y-3 border-y border-line py-5 text-sm sm:grid-cols-[128px_1fr]">
              <label htmlFor={stateTriggerId} className="text-muted-foreground">Estado</label>
              <div className="min-w-0">
                {/* Solo columnas activas con su nombre configurado; «Sin estado» (`null`) siempre está disponible. */}
                <Select
                  value={stateSelectValue}
                  onValueChange={(value) => {
                    // El centinela es solo de UI (Radix no admite items con value ""): al guardar siempre es `null` o el id de una columna activa.
                    if (value === NO_STATE_SELECT_VALUE) update({ workflowColumnId: null });
                    else if (activeColumnIds.has(value)) update({ workflowColumnId: value });
                  }}
                  disabled={closing}
                >
                  <SelectTrigger id={stateTriggerId} size="sm" className="max-w-full">
                    <SelectValue />
                  </SelectTrigger>
                  {/* Portal z-50 del Select vs. drawer z-[60]: mismo patrón que el calendario de este drawer (`z-[70]`), solo para este menú. */}
                  <SelectContent
                    position="popper"
                    align="start"
                    collisionPadding={8}
                    className="z-[70] max-w-(--radix-select-content-available-width)"
                    // Escape con el menú abierto cierra solo la lista: Radix la cierra en `document` (captura) y este stop evita que el
                    // listener de `window` del drawer también lo cierre y guarde. El Escape siguiente (lista cerrada) cierra el drawer como siempre.
                    onEscapeKeyDown={(event) => event.stopPropagation()}
                  >
                    <SelectGroup>
                      {stateOptions.map((option) => <SelectItem key={option.value} value={option.value} className="[overflow-wrap:anywhere]">{option.label}</SelectItem>)}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <span className="text-muted-foreground">Redes destino</span>
              <div className="flex flex-wrap gap-2">
                {(["instagram", "tiktok", "youtube"] as const).map((platform) => {
                  const checked = draft.targetPlatforms.includes(platform);
                  const idleClass = platform === "youtube"
                    ? "border-red-400/50 bg-background text-red-600 hover:bg-red-500/10 dark:text-red-300"
                    : platform === "instagram"
                      ? "border-fuchsia-400/45 bg-background text-fuchsia-700 hover:bg-fuchsia-500/10 dark:text-fuchsia-300"
                      : "border-border bg-background text-muted-foreground hover:border-line-strong hover:text-foreground";
                  const selectedClass = platform === "instagram"
                    ? "border-fuchsia-500/45 bg-[linear-gradient(135deg,#f58529,#dd2a7b_46%,#8134af)] text-white shadow-[0_8px_22px_-10px_rgba(221,42,123,.95)]"
                    : platform === "tiktok"
                      ? "border-slate-950 bg-[linear-gradient(135deg,#111827,#020617)] text-white shadow-[0_8px_22px_-10px_rgba(15,23,42,.95)]"
                    : platform === "youtube"
                      ? "border-red-500/50 bg-[linear-gradient(135deg,#ff3131,#d60000)] text-white shadow-[0_8px_22px_-10px_rgba(220,0,0,.9)]"
                      : "border-line-strong bg-surface-elevated text-foreground";
                  return (
                    <label key={platform} className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-all ${checked ? selectedClass : idleClass}`}>
                      <input type="checkbox" checked={checked} onChange={() => togglePlatform(platform)} className="sr-only" />
                      <PlatformIcon platform={platform} className="size-3.5" />
                      {platform}
                    </label>
                  );
                })}
              </div>

              <span className="text-muted-foreground">Cuentas</span>
              <div className="flex flex-wrap gap-2">
                {connections.length ? connections.map((connection) => {
                  const checked = draft.targetConnectionIds.includes(connection.id);
                  return (
                    <label key={connection.id} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all ${checked ? "border-foreground/20 bg-foreground text-background shadow-[0_7px_18px_-10px_color-mix(in_oklch,var(--foreground),transparent_20%)]" : "border-border bg-background text-muted-foreground hover:border-line-strong hover:text-foreground"}`}>
                      <input type="checkbox" checked={checked} onChange={() => toggleConnection(connection)} className="sr-only" />
                      {formatAccountName(connection.accountUsername ?? connection.displayName)}
                    </label>
                  );
                }) : <span className="text-xs text-muted-foreground">Conectá una cuenta para asignarla.</span>}
              </div>

              <span className="text-muted-foreground">Formato</span>
              <input list="script-formats" value={draft.format ?? ""} onChange={(event) => update({ format: event.target.value || null })} placeholder="Elegí o escribí un formato" className="w-full rounded-md border border-line bg-surface px-2 py-1 text-sm text-foreground outline-none focus:border-line-strong" />
              <datalist id="script-formats">{SCRIPT_FORMATS.map((format) => <option key={format} value={format} />)}</datalist>

              <span className="flex items-center gap-1 text-muted-foreground"><CalendarDays className="size-3.5" />Publicacion</span>
              <div className="flex flex-wrap items-center gap-2">
                <Popover open={isDatePickerOpen} onOpenChange={setIsDatePickerOpen}>
                  <PopoverTrigger asChild>
                    <Button type="button" variant="outline" size="sm" className="w-fit justify-start font-normal">
                      <CalendarDays data-icon="inline-start" />
                      {scheduledDate ? format(scheduledDate, "dd/MM/yyyy") : "Elegir fecha"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="z-[70] w-auto p-0">
                    <Calendar
                      mode="single"
                      selected={scheduledDate}
                      onSelect={(date) => {
                        update({ scheduledAt: date ? `${format(date, "yyyy-MM-dd")}T12:00:00.000Z` : null });
                        setIsDatePickerOpen(false);
                      }}
                      locale={es}
                      className="rounded-lg border [--cell-size:2.5rem]"
                    />
                  </PopoverContent>
                </Popover>
                {scheduledDate ? <Button type="button" variant="ghost" size="xs" onClick={() => update({ scheduledAt: null })}>Borrar</Button> : null}
              </div>

              <span className="text-muted-foreground">Creado por</span>
              <div className="flex flex-wrap gap-2">
                <select value={draft.creatorKind} onChange={(event) => update({ creatorKind: event.target.value as ContentScript["creatorKind"] })} className="rounded-md border border-line bg-surface px-2 py-1 text-sm text-foreground outline-none">
                  <option value="manual">Manual</option>
                  <option value="agent">Agente</option>
                </select>
                <input value={draft.creatorName ?? ""} onChange={(event) => update({ creatorName: event.target.value || null })} placeholder={draft.creatorKind === "agent" ? "Nombre del agente" : "Nombre"} className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-sm text-foreground outline-none focus:border-line-strong" />
              </div>
            </div> : null}

            <div className="mt-7 flex min-h-0 flex-1">
              <ScriptBlockEditor
                key={editorRevision}
                scriptId={draft.id}
                value={draft.document}
                onChange={(document) => update({ document })}
                allowImageUploads={allowImageUploads}
                disabled={closing || deleting}
                onSerializationErrorChange={(failed) => {
                  editorErrorRef.current = failed;
                  setEditorError(failed);
                }}
                onAttachmentWriteStart={() => {
                  if (closingRef.current || attachmentWritingRef.current || deleting || isDeleteDialogOpen) return false;
                  attachmentWritingRef.current = true;
                  setAttachmentWriting(true);
                  setCloseBlocked(false);
                  return true;
                }}
                onAttachmentWriteEnd={() => {
                  attachmentWritingRef.current = false;
                  setAttachmentWriting(false);
                  setCloseBlocked(false);
                }}
              />
            </div>
          </fieldset>
        </div>

        <footer className="flex shrink-0 items-center justify-between border-t border-line bg-surface/60 px-5 py-3 text-xs text-muted-foreground">
          <span role="status">{closeBlocked ? "Esperá a que termine la operación de imagen antes de cerrar." : "Un espacio continuo para desarrollar todo el guion."}</span>
          <Button type="button" variant="default" size="sm" disabled={editorError} onClick={() => void saveNow()}>Guardar ahora</Button>
        </footer>
      </section>
      {isDeleteDialogOpen ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-foreground/20 px-5 backdrop-blur-sm">
          <section role="alertdialog" aria-modal="true" aria-labelledby="delete-script-title" aria-describedby="delete-script-description" className="w-full max-w-sm rounded-xl border border-line bg-background p-6 shadow-2xl">
            <p className="ds-label text-destructive">Accion irreversible</p>
            <h2 id="delete-script-title" className="mt-2 text-xl font-semibold tracking-[-0.03em] text-foreground">Eliminar guion?</h2>
            <p id="delete-script-description" className="mt-2 text-sm leading-6 text-muted-foreground">Vas a eliminar “{draft.title || "Sin titulo"}”. Esta accion no se puede deshacer.</p>
            <div className="mt-6 flex justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => setIsDeleteDialogOpen(false)} disabled={deleting}>Cancelar</Button>
              <Button type="button" variant="destructive" size="sm" onClick={() => void remove()} disabled={deleting}>{deleting ? "Eliminando..." : "Eliminar"}</Button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
