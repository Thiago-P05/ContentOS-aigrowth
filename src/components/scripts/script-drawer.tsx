"use client";

import { CalendarDays, Check, LoaderCircle, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PlatformIcon } from "@/components/platform-icon";
import { ScriptBlockEditor } from "@/components/scripts/script-block-editor";
import { SCRIPT_FORMATS, SCRIPT_STATUSES, SCRIPT_STATUS_LABELS, normalizeScriptDocument } from "@/lib/scripts";
import type { ContentScript, PlatformConnection } from "@/lib/types";

function localDateTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function ScriptDrawer({
  script,
  connections,
  onClose,
  onSave,
  onDelete,
}: {
  script: ContentScript | null;
  connections: PlatformConnection[];
  onClose: () => void;
  onSave: (script: ContentScript) => Promise<void>;
  onDelete: (scriptId: string) => Promise<void>;
}) {
  if (!script) return null;
  return <ScriptDrawerContent key={`${script.id}-${script.updatedAt}`} script={script} connections={connections} onClose={onClose} onSave={onSave} onDelete={onDelete} />;
}

function ScriptDrawerContent({
  script,
  connections,
  onClose,
  onSave,
  onDelete,
}: {
  script: ContentScript;
  connections: PlatformConnection[];
  onClose: () => void;
  onSave: (script: ContentScript) => Promise<void>;
  onDelete: (scriptId: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<ContentScript>(() => ({ ...script, document: normalizeScriptDocument(script.document) }));
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [deleting, setDeleting] = useState(false);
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
      if (event.key === "Escape") onClose();
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void onSave(draft);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [draft, onClose, onSave]);

  const update = (patch: Partial<ContentScript>) => {
    setSaveState("idle");
    setDraft((current) => ({ ...current, ...patch }));
  };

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
    if (!window.confirm(`Eliminar “${draft.title}”? Esta accion no se puede deshacer.`)) return;
    setDeleting(true);
    try {
      await onDelete(draft.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-background/45 backdrop-blur-[1px]" role="presentation">
      <section
        aria-label="Editor de guion"
        role="dialog"
        aria-modal="true"
        className="flex h-dvh w-full max-w-[680px] flex-col border-l border-line bg-background shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3">
          <div className="flex items-center gap-2 text-xs text-muted">
            {saveState === "saving" ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            {saveState === "saving" ? "Guardando" : saveState === "error" ? "No se pudo guardar" : saveState === "saved" ? "Guardado" : "Guion"}
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => void remove()} disabled={deleting} className="rounded-md p-2 text-muted hover:bg-surface-elevated hover:text-red-500" aria-label="Eliminar guion">
              <Trash2 className="size-4" />
            </button>
            <button type="button" onClick={onClose} className="rounded-md p-2 text-muted hover:bg-surface-elevated hover:text-foreground" aria-label="Cerrar editor">
              <X className="size-4" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-5 py-7 sm:px-8">
            <input
              value={draft.title}
              onChange={(event) => update({ title: event.target.value })}
              placeholder="Sin titulo"
              className="w-full border-0 bg-transparent text-3xl font-semibold tracking-[-0.05em] text-foreground outline-none placeholder:text-muted"
              aria-label="Titulo del guion"
            />

            <div className="mt-7 grid gap-x-5 gap-y-3 border-y border-line py-5 text-sm sm:grid-cols-[128px_1fr]">
              <span className="text-muted">Estado</span>
              <select value={draft.status} onChange={(event) => update({ status: event.target.value as ContentScript["status"] })} className="w-fit rounded-md border border-line bg-surface px-2 py-1 text-sm text-foreground outline-none focus:border-line-strong">
                {SCRIPT_STATUSES.map((status) => <option key={status} value={status}>{SCRIPT_STATUS_LABELS[status]}</option>)}
              </select>

              <span className="text-muted">Redes destino</span>
              <div className="flex flex-wrap gap-2">
                {(["instagram", "tiktok", "youtube"] as const).map((platform) => {
                  const checked = draft.targetPlatforms.includes(platform);
                  return (
                    <label key={platform} className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${checked ? "border-line-strong bg-surface-elevated text-foreground" : "border-line text-muted"}`}>
                      <input type="checkbox" checked={checked} onChange={() => togglePlatform(platform)} className="sr-only" />
                      <PlatformIcon platform={platform} className="size-3.5" />
                      {platform}
                    </label>
                  );
                })}
              </div>

              <span className="text-muted">Cuentas</span>
              <div className="flex flex-wrap gap-2">
                {connections.length ? connections.map((connection) => {
                  const checked = draft.targetConnectionIds.includes(connection.id);
                  return (
                    <label key={connection.id} className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${checked ? "border-line-strong bg-surface-elevated text-foreground" : "border-line text-muted"}`}>
                      <input type="checkbox" checked={checked} onChange={() => toggleConnection(connection)} className="sr-only" />
                      <PlatformIcon platform={connection.platform} className="size-3.5" />
                      @{connection.accountUsername ?? connection.displayName ?? "cuenta"}
                    </label>
                  );
                }) : <span className="text-xs text-muted">Conectá una cuenta para asignarla.</span>}
              </div>

              <span className="text-muted">Formato</span>
              <input list="script-formats" value={draft.format ?? ""} onChange={(event) => update({ format: event.target.value || null })} placeholder="Elegí o escribí un formato" className="w-full rounded-md border border-line bg-surface px-2 py-1 text-sm text-foreground outline-none focus:border-line-strong" />
              <datalist id="script-formats">{SCRIPT_FORMATS.map((format) => <option key={format} value={format} />)}</datalist>

              <span className="flex items-center gap-1 text-muted"><CalendarDays className="size-3.5" />Publicacion</span>
              <input type="datetime-local" value={localDateTime(draft.scheduledAt)} onChange={(event) => update({ scheduledAt: event.target.value ? new Date(event.target.value).toISOString() : null })} className="w-fit rounded-md border border-line bg-surface px-2 py-1 text-sm text-foreground outline-none focus:border-line-strong" />

              <span className="text-muted">Creado por</span>
              <div className="flex flex-wrap gap-2">
                <select value={draft.creatorKind} onChange={(event) => update({ creatorKind: event.target.value as ContentScript["creatorKind"] })} className="rounded-md border border-line bg-surface px-2 py-1 text-sm text-foreground outline-none">
                  <option value="manual">Manual</option>
                  <option value="agent">Agente</option>
                </select>
                <input value={draft.creatorName ?? ""} onChange={(event) => update({ creatorName: event.target.value || null })} placeholder={draft.creatorKind === "agent" ? "Nombre del agente" : "Nombre"} className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-sm text-foreground outline-none focus:border-line-strong" />
              </div>
            </div>

            <div className="mt-7">
              <ScriptBlockEditor value={draft.document} onChange={(document) => update({ document })} />
            </div>
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-between border-t border-line bg-surface/60 px-5 py-3 text-xs text-muted">
          <span>Usá <kbd className="rounded border border-line px-1">/</kbd> para transformar bloques</span>
          <button type="button" onClick={() => void saveNow()} className="ds-button-secondary px-3 py-1.5 text-xs">Guardar ahora</button>
        </footer>
      </section>
    </div>
  );
}
