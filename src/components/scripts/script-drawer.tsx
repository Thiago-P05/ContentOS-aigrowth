"use client";

import { CalendarDays, Check, Expand, LoaderCircle, Minimize2, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PlatformIcon } from "@/components/platform-icon";
import { ScriptBlockEditor } from "@/components/scripts/script-block-editor";
import { formatAccountName } from "@/lib/format";
import { SCRIPT_FORMATS, SCRIPT_STATUSES, SCRIPT_STATUS_LABELS, normalizeScriptDocument, type ScriptWorkflowColumn } from "@/lib/scripts";
import type { ContentScript, PlatformConnection } from "@/lib/types";

function localDate(value: string | null) {
  return value ? value.slice(0, 10) : "";
}

export function ScriptDrawer({
  script,
  connections,
  contentItems = [],
  workflowColumns = [],
  associatedContentItemIds = [],
  allowImageUploads = true,
  onClose,
  onSave,
  onChangePublishedContent,
  onDelete,
}: {
  script: ContentScript | null;
  connections: PlatformConnection[];
  contentItems?: Array<{ id: string; title: string | null; caption: string | null; platform: string; publishedAt: string }>;
  workflowColumns?: ScriptWorkflowColumn[];
  associatedContentItemIds?: string[];
  allowImageUploads?: boolean;
  onClose: () => void;
  onSave: (script: ContentScript) => Promise<void>;
  onChangePublishedContent: (scriptId: string, nextContentItemId: string | null) => Promise<ContentScript>;
  onDelete: (scriptId: string) => Promise<void>;
}) {
  if (!script) return null;
  return <ScriptDrawerContent key={script.id} script={script} connections={connections} contentItems={contentItems} workflowColumns={workflowColumns} associatedContentItemIds={associatedContentItemIds} allowImageUploads={allowImageUploads} onClose={onClose} onSave={onSave} onChangePublishedContent={onChangePublishedContent} onDelete={onDelete} />;
}

function ScriptDrawerContent({
  script,
  connections,
  contentItems,
  workflowColumns,
  associatedContentItemIds,
  allowImageUploads,
  onClose,
  onSave,
  onChangePublishedContent,
  onDelete,
}: {
  script: ContentScript;
  connections: PlatformConnection[];
  contentItems: Array<{ id: string; title: string | null; caption: string | null; platform: string; publishedAt: string }>;
  workflowColumns: ScriptWorkflowColumn[];
  associatedContentItemIds: string[];
  allowImageUploads: boolean;
  onClose: () => void;
  onSave: (script: ContentScript) => Promise<void>;
  onChangePublishedContent: (scriptId: string, nextContentItemId: string | null) => Promise<ContentScript>;
  onDelete: (scriptId: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<ContentScript>(() => ({ ...script, document: normalizeScriptDocument(script.document) }));
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [deleting, setDeleting] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [areDetailsHidden, setAreDetailsHidden] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [sourceContentItemId, setSourceContentItemId] = useState(script.sourceContentItemId);
  const [isChangingPublishedContent, setIsChangingPublishedContent] = useState(false);
  const savedFingerprint = useRef(JSON.stringify(script));
  const pendingFingerprint = useRef<string | null>(null);

  useEffect(() => {
    const fingerprint = JSON.stringify(draft);
    if (savedFingerprint.current === fingerprint || pendingFingerprint.current === fingerprint) return;

    pendingFingerprint.current = fingerprint;

    const timeout = window.setTimeout(async () => {
      setSaveState("saving");
      try {
        await onSave(draft);
        savedFingerprint.current = fingerprint;
        setSaveState("saved");
      } catch {
        setSaveState("error");
      } finally {
        if (pendingFingerprint.current === fingerprint) pendingFingerprint.current = null;
      }
    }, 700);

    return () => {
      window.clearTimeout(timeout);
      if (pendingFingerprint.current === fingerprint) pendingFingerprint.current = null;
    };
  }, [draft, onSave]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (isDeleteDialogOpen) {
          if (!deleting) setIsDeleteDialogOpen(false);
          return;
        }
        onClose();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void onSave(draft);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [deleting, draft, isDeleteDialogOpen, onClose, onSave]);

  const update = (patch: Partial<ContentScript>) => {
    setSaveState("idle");
    setDraft((current) => ({ ...current, ...patch }));
  };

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

  const saveNow = async () => {
    setSaveState("saving");
    try {
      await onSave(draft);
      savedFingerprint.current = JSON.stringify(draft);
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await onDelete(draft.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  const changePublishedContent = async (nextContentItemId: string | null) => {
    if (nextContentItemId === sourceContentItemId) return;
    setIsChangingPublishedContent(true);
    try {
      const saved = await onChangePublishedContent(draft.id, nextContentItemId);
      setSourceContentItemId(saved.sourceContentItemId);
      setSaveState("saved");
    } catch {
      setSaveState("error");
    } finally {
      setIsChangingPublishedContent(false);
    }
  };

  const availableContentItems = contentItems.filter((item) => (
    item.id === sourceContentItemId || !associatedContentItemIds.includes(item.id)
  ));

  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-background/45 backdrop-blur-[1px]" role="presentation">
      <section
        aria-label="Editor de guion"
        role="dialog"
        aria-modal="true"
        className={`flex h-dvh w-full flex-col border-l border-line bg-background shadow-2xl transition-[max-width] duration-300 ${isExpanded ? "max-w-none" : "max-w-[720px]"}`}
      >
        <header className="flex shrink-0 items-center justify-between border-b border-line bg-surface/60 px-5 py-3">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            {saveState === "saving" ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            {saveState === "saving" ? "Guardando" : saveState === "error" ? "No se pudo guardar" : saveState === "saved" ? "Guardado" : "Guion"}
          </div>
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => setAreDetailsHidden((current) => !current)} aria-pressed={areDetailsHidden} aria-label={areDetailsHidden ? "Mostrar detalles" : "Ocultar detalles"}>
              <SlidersHorizontal className="size-3.5" />
              <span className="hidden sm:inline">{areDetailsHidden ? "Mostrar detalles" : "Ocultar detalles"}</span>
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => setIsExpanded((current) => !current)} aria-label={isExpanded ? "Reducir editor" : "Expandir editor"}>
              {isExpanded ? <Minimize2 /> : <Expand />}
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => setIsDeleteDialogOpen(true)} disabled={deleting} className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label="Eliminar guion">
              <Trash2 className="size-4" />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} aria-label="Cerrar editor">
              <X className="size-4" />
            </Button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className={`mx-auto flex min-h-full w-full flex-col px-5 py-7 sm:px-8 ${isExpanded ? "max-w-6xl" : "max-w-3xl"}`}>
            <input
              value={draft.title}
              onChange={(event) => update({ title: event.target.value })}
              placeholder="Sin titulo"
              className="w-full border-0 bg-transparent text-3xl font-semibold tracking-[-0.05em] text-foreground outline-none placeholder:text-muted-foreground"
              aria-label="Titulo del guion"
            />

            {!areDetailsHidden ? <div className="mt-7 grid gap-x-5 gap-y-3 border-y border-line py-5 text-sm sm:grid-cols-[128px_1fr]">
              <span className="text-muted-foreground">Estado</span>
              {workflowColumns.length ? (
                <select value={draft.workflowColumnId} onChange={(event) => update({ workflowColumnId: event.target.value })} className="w-fit rounded-md border border-line bg-surface px-2 py-1 text-sm text-foreground outline-none focus:border-line-strong">
                  {workflowColumns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
                </select>
              ) : (
                <select value={draft.status} onChange={(event) => update({ status: event.target.value as ContentScript["status"] })} className="w-fit rounded-md border border-line bg-surface px-2 py-1 text-sm text-foreground outline-none focus:border-line-strong">
                  {SCRIPT_STATUSES.map((status) => <option key={status} value={status}>{SCRIPT_STATUS_LABELS[status]}</option>)}
                </select>
              )}

              <span className="text-muted-foreground">Redes destino</span>
              <div className="flex flex-wrap gap-2">
                {(["instagram", "tiktok", "youtube", "linkedin"] as const).map((platform) => {
                  const checked = draft.targetPlatforms.includes(platform);
                  const idleClass = platform === "youtube"
                    ? "border-red-400/50 bg-background text-red-600 hover:bg-red-500/10 dark:text-red-300"
                    : platform === "linkedin"
                      ? "border-blue-400/50 bg-background text-blue-600 hover:bg-blue-500/10 dark:text-blue-300"
                      : platform === "instagram"
                        ? "border-fuchsia-400/45 bg-background text-fuchsia-700 hover:bg-fuchsia-500/10 dark:text-fuchsia-300"
                        : "border-border bg-background text-muted-foreground hover:border-line-strong hover:text-foreground";
                  const selectedClass = platform === "instagram"
                    ? "border-fuchsia-500/45 bg-[linear-gradient(135deg,#f58529,#dd2a7b_46%,#8134af)] text-white shadow-[0_8px_22px_-10px_rgba(221,42,123,.95)]"
                    : platform === "tiktok"
                      ? "border-slate-950 bg-[linear-gradient(135deg,#111827,#020617)] text-white shadow-[0_8px_22px_-10px_rgba(15,23,42,.95)]"
                    : platform === "youtube"
                      ? "border-red-500/50 bg-[linear-gradient(135deg,#ff3131,#d60000)] text-white shadow-[0_8px_22px_-10px_rgba(220,0,0,.9)]"
                    : platform === "linkedin"
                        ? "border-blue-500/50 bg-[linear-gradient(135deg,#0a66c2,#004182)] text-white shadow-[0_8px_22px_-10px_rgba(10,102,194,.9)]"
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

              <span className="text-muted-foreground">Pieza publicada</span>
              <select value={sourceContentItemId ?? ""} onChange={(event) => void changePublishedContent(event.target.value || null)} disabled={isChangingPublishedContent} className="w-full rounded-md border border-line bg-surface px-2 py-1 text-sm text-foreground outline-none focus:border-line-strong disabled:opacity-60">
                <option value="">Sin asociar</option>
                {availableContentItems.map((item) => <option key={item.id} value={item.id}>{item.platform} - {(item.title ?? item.caption ?? "Contenido sin titulo").slice(0, 90)}</option>)}
              </select>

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
              <ScriptBlockEditor scriptId={draft.id} value={draft.document} onChange={(document) => update({ document })} allowImageUploads={allowImageUploads} />
            </div>
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-between border-t border-line bg-surface/60 px-5 py-3 text-xs text-muted-foreground">
          <span>Un espacio continuo para desarrollar todo el guion.</span>
          <Button type="button" variant="default" size="sm" onClick={() => void saveNow()}>Guardar ahora</Button>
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
