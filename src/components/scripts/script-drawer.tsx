"use client";

import { CalendarDays, Check, Expand, Link2Off, LoaderCircle, Minimize2, SlidersHorizontal, Trash2, X } from "lucide-react";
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
import { getPlatformLabel } from "@/lib/platforms";
import { SCRIPT_FORMATS, normalizeScriptDocument, type ScriptWorkflowColumn } from "@/lib/scripts";
import type { ContentScript, Platform, PlatformConnection } from "@/lib/types";

export type ScriptDrawerContentItem = {
  id: string;
  title: string | null;
  caption: string | null;
  platform: Platform;
  publishedAt: string | null;
};

/** Valor de UI de «Sin estado» en el Select (Radix no admite `value=""`). Nunca se envía ni se guarda: el guion usa `null`. */
const NO_STATE_SELECT_VALUE = "__no-workflow-state__";

function localDate(value: string | null) {
  return value ? value.slice(0, 10) : "";
}

function shortPublishedDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : format(date, "dd/MM/yyyy");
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

export function ScriptDrawer({
  script,
  connections,
  contentItems = [],
  associatedContentItemIds = [],
  workflowColumns,
  allowImageUploads = true,
  onClose,
  onSave,
  onChangeContentAssociation,
  onDelete,
}: {
  script: ContentScript | null;
  connections: PlatformConnection[];
  contentItems?: ScriptDrawerContentItem[];
  associatedContentItemIds?: string[];
  workflowColumns: ScriptWorkflowColumn[];
  allowImageUploads?: boolean;
  onClose: () => void;
  onSave: (script: ContentScript) => Promise<void>;
  onChangeContentAssociation?: (scriptId: string, contentItemId: string, linked: boolean) => Promise<ContentScript | null>;
  onDelete: (scriptId: string) => Promise<void>;
}) {
  if (!script) return null;
  return <ScriptDrawerContent key={script.id} script={script} connections={connections} contentItems={contentItems} associatedContentItemIds={associatedContentItemIds} workflowColumns={workflowColumns} allowImageUploads={allowImageUploads} onClose={onClose} onSave={onSave} onChangeContentAssociation={onChangeContentAssociation} onDelete={onDelete} />;
}

function ScriptDrawerContent({
  script,
  connections,
  contentItems,
  associatedContentItemIds,
  workflowColumns,
  allowImageUploads,
  onClose,
  onSave,
  onChangeContentAssociation,
  onDelete,
}: {
  script: ContentScript;
  connections: PlatformConnection[];
  contentItems: ScriptDrawerContentItem[];
  associatedContentItemIds: string[];
  workflowColumns: ScriptWorkflowColumn[];
  allowImageUploads: boolean;
  onClose: () => void;
  onSave: (script: ContentScript) => Promise<void>;
  onChangeContentAssociation?: (scriptId: string, contentItemId: string, linked: boolean) => Promise<ContentScript | null>;
  onDelete: (scriptId: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<ContentScript>(() => ({ ...normalizeContentAssociations(script), document: normalizeScriptDocument(script.document) }));
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [deleting, setDeleting] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [areDetailsHidden, setAreDetailsHidden] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [selectedContentItemIds, setSelectedContentItemIds] = useState<string[]>([]);
  const [isChangingContentAssociation, setIsChangingContentAssociation] = useState(false);
  const [contentAssociationError, setContentAssociationError] = useState<string | null>(null);
  const [contentAssociationProgress, setContentAssociationProgress] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [attachmentWriting, setAttachmentWriting] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closeBlocked, setCloseBlocked] = useState(false);
  const [editorError, setEditorError] = useState(false);
  const editorErrorRef = useRef(false);
  const [displayedSavedFingerprint, setDisplayedSavedFingerprint] = useState(() => JSON.stringify(normalizeContentAssociations(script)));
  const attachmentWritingRef = useRef(false);
  const closingRef = useRef(false);
  const savedFingerprint = useRef(JSON.stringify(normalizeContentAssociations(script)));
  const latestDraft = useRef(draft);
  const savePromise = useRef<Promise<boolean> | null>(null);
  const saveLatestDraftRef = useRef<() => Promise<boolean>>(async () => false);
  const contentAssociationBusyRef = useRef(false);
  const contentAssociationRequestSeq = useRef(0);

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
        await onSave(snapshot);
        // El PATCH no persiste vínculos: si una asociación cambió mientras este guardado estaba en vuelo,
        // el fingerprint conserva los IDs actuales y solo deja sucios los cambios reales del documento.
        const savedValue = fingerprintWithSavedAssociations(fingerprint, scriptContentItemIds(latestDraft.current));
        savedFingerprint.current = savedValue;
        setDisplayedSavedFingerprint(savedValue);
        setSaveState("saved");
        return true;
      } catch (error) {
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
  const linkedContentItemIds = scriptContentItemIds(draft);
  const contentItemsById = new Map(contentItems.map((item) => [item.id, item]));
  const linkedContentItems = linkedContentItemIds.map((id) => ({ id, item: contentItemsById.get(id) ?? null }));
  // Solo se ofrecen piezas libres: una pieza ya vinculada a otro guion nunca se reemplaza en silencio.
  const availableContentItems = contentItems.filter(
    (item) => !linkedContentItemIds.includes(item.id) && !associatedContentItemIds.includes(item.id),
  );

  const applyContentAssociation = (saved: ContentScript) => {
    const nextIds = scriptContentItemIds(saved);
    const nextDraft = {
      ...latestDraft.current,
      sourceContentItemId: nextIds.length === 1 ? nextIds[0] : null,
      sourceContentItemIds: nextIds,
    };
    latestDraft.current = nextDraft;
    // Solo se certifican los vínculos: el documento y el resto del borrador siguen pendientes si tenían cambios.
    savedFingerprint.current = fingerprintWithSavedAssociations(savedFingerprint.current, nextIds);
    setDisplayedSavedFingerprint(savedFingerprint.current);
    setDraft(nextDraft);
    setSaveState("saved");
  };

  const waitForPendingSave = async () => {
    if (!savePromise.current) return true;
    if (await savePromise.current) return true;
    setContentAssociationError("No se pudo guardar el guion antes de actualizar sus piezas. Reintentá cuando termine.");
    return false;
  };

  const changeContentAssociation = async (contentItemId: string, linked: boolean) => {
    // El gate es síncrono: dos clics seguidos no pueden abrir dos PUT antes del re-render.
    if (contentAssociationBusyRef.current) return false;
    if (!onChangeContentAssociation) {
      setContentAssociationError("No se pueden cambiar las piezas desde este contexto.");
      return false;
    }
    contentAssociationBusyRef.current = true;
    const requestId = ++contentAssociationRequestSeq.current;
    setIsChangingContentAssociation(true);
    setContentAssociationError(null);
    setContentAssociationProgress(linked ? "Preparando vínculo…" : "Preparando desvinculación…");
    try {
      if (!(await waitForPendingSave())) return false;
      setContentAssociationProgress(linked ? "Vinculando pieza…" : "Desvinculando pieza…");
      const saved = await onChangeContentAssociation(draft.id, contentItemId, linked);
      // Una respuesta que ya no pertenece a la operación vigente no puede reponer un array viejo.
      if (requestId !== contentAssociationRequestSeq.current) return false;
      if (!saved) throw new Error(linked ? "No se pudo vincular la pieza." : "No se pudo desvincular la pieza.");
      applyContentAssociation(saved);
      return true;
    } catch (error) {
      setContentAssociationError(error instanceof Error ? error.message : "No se pudo actualizar las piezas del guion.");
      return false;
    } finally {
      if (requestId === contentAssociationRequestSeq.current) {
        contentAssociationBusyRef.current = false;
        setContentAssociationProgress(null);
        setIsChangingContentAssociation(false);
      }
    }
  };

  const addSelectedContentItems = async () => {
    const pending = [...selectedContentItemIds];
    if (!pending.length || contentAssociationBusyRef.current) return;
    if (!onChangeContentAssociation) {
      setContentAssociationError("No se pueden cambiar las piezas desde este contexto.");
      return;
    }
    contentAssociationBusyRef.current = true;
    const requestId = ++contentAssociationRequestSeq.current;
    setIsChangingContentAssociation(true);
    setContentAssociationError(null);
    setContentAssociationProgress("Preparando vínculos…");
    try {
      if (!(await waitForPendingSave())) return;
      for (const [index, contentItemId] of pending.entries()) {
        if (requestId !== contentAssociationRequestSeq.current) return;
        setContentAssociationProgress(`Vinculando pieza ${index + 1} de ${pending.length}…`);
        const saved = await onChangeContentAssociation(draft.id, contentItemId, true);
        if (requestId !== contentAssociationRequestSeq.current) return;
        if (!saved) throw new Error("No se pudo vincular la pieza seleccionada.");
        applyContentAssociation(saved);
        setSelectedContentItemIds((current) => current.filter((id) => id !== contentItemId));
      }
    } catch (error) {
      setContentAssociationError(error instanceof Error ? error.message : "No se pudieron vincular las piezas seleccionadas.");
    } finally {
      if (requestId === contentAssociationRequestSeq.current) {
        contentAssociationBusyRef.current = false;
        setContentAssociationProgress(null);
        setIsChangingContentAssociation(false);
      }
    }
  };

  const toggleSelectedContentItem = (contentItemId: string) => {
    setSelectedContentItemIds((current) => current.includes(contentItemId)
      ? current.filter((id) => id !== contentItemId)
      : [...current, contentItemId]);
  };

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
            {saveState === "saving" || isChangingContentAssociation ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            <span role={saveState === "error" ? "alert" : "status"}>{saveLabel}</span>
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

              <span className="text-muted-foreground">Piezas publicadas</span>
              <div className="min-w-0 space-y-3" aria-busy={isChangingContentAssociation}>
                <p className="text-xs leading-5 text-muted-foreground">
                  Un guion puede cubrir varios videos. Cada video queda vinculado a un solo guion.
                </p>
                {linkedContentItems.length ? (
                  <ul aria-label="Piezas vinculadas" className="space-y-1.5">
                    {linkedContentItems.map(({ id, item }) => {
                      const label = item ? item.title ?? item.caption ?? "Contenido sin título" : "Pieza fuera del catálogo";
                      const date = shortPublishedDate(item?.publishedAt ?? null);
                      return (
                        <li key={id} className="flex items-start justify-between gap-2 rounded-md border border-line bg-surface px-2.5 py-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {item ? <PlatformIcon platform={item.platform} className="shrink-0 text-foreground/70" /> : <Link2Off className="size-3.5 shrink-0 text-muted-foreground" />}
                              <span className="truncate text-xs font-medium text-foreground">{label}</span>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                              {item ? `${getPlatformLabel(item.platform)}${date ? ` · ${date}` : ""}` : `Sin detalle en el catálogo · ${id}`}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <Button asChild variant="ghost" size="xs">
                              <a
                                href={`/content/${id}`}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Abrir ${label} en una pestaña nueva`}
                              >
                                Abrir
                              </a>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => void changeContentAssociation(id, false)}
                              disabled={isChangingContentAssociation || closing}
                              aria-label={`Desvincular ${label}`}
                            >
                              Quitar
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="rounded-md border border-dashed border-line bg-surface/50 px-3 py-2 text-xs text-muted-foreground">
                    Este guion todavía no tiene piezas publicadas vinculadas.
                  </p>
                )}

                {availableContentItems.length ? (
                  <fieldset className="rounded-md border border-line bg-surface/50 p-2.5" disabled={isChangingContentAssociation || closing}>
                    <legend className="px-1 text-[11px] font-medium text-muted-foreground">Agregar piezas sin guion</legend>
                    <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
                      {availableContentItems.map((item) => {
                        const label = item.title ?? item.caption ?? "Contenido sin título";
                        return (
                          <label key={item.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs text-foreground hover:bg-surface-elevated">
                            <input
                              type="checkbox"
                              checked={selectedContentItemIds.includes(item.id)}
                              onChange={() => toggleSelectedContentItem(item.id)}
                              className="size-3.5 accent-foreground"
                            />
                            <PlatformIcon platform={item.platform} className="shrink-0 text-foreground/70" />
                            <span className="truncate">{label}</span>
                          </label>
                        );
                      })}
                    </div>
                    <div className="mt-2 flex justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => void addSelectedContentItems()}
                        disabled={!selectedContentItemIds.length || isChangingContentAssociation || closing}
                      >
                        {selectedContentItemIds.length
                          ? `Agregar ${selectedContentItemIds.length} ${selectedContentItemIds.length === 1 ? "pieza" : "piezas"}`
                          : "Agregar piezas"}
                      </Button>
                    </div>
                  </fieldset>
                ) : (
                  <p className="text-xs text-muted-foreground">No hay piezas libres para agregar.</p>
                )}

                {contentAssociationProgress ? (
                  <p role="status" aria-live="polite" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <LoaderCircle className="size-3.5 animate-spin" />
                    {contentAssociationProgress}
                  </p>
                ) : null}
                {contentAssociationError ? (
                  <p role="alert" className="text-xs text-destructive">{contentAssociationError}</p>
                ) : null}
              </div>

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
