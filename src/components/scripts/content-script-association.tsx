"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FilePenLine, Link2, LoaderCircle, PanelsTopLeft, Unlink } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { collectContentFormatSuggestions, CONTENT_FORMAT_MAX_LENGTH, sanitizeContentFormat } from "@/components/scripts/content-format-suggestions";
import { scriptContentItemIds } from "@/components/scripts/script-content-items";
import type { ContentScript, ContentScriptAssociationOption } from "@/lib/types";

type AssociationScript = Pick<
  ContentScriptAssociationOption,
  "id" | "title" | "sourceContentItemId" | "sourceContentItemIds" | "format"
>;

function linkedToContentItem(script: AssociationScript, contentItemId: string) {
  return scriptContentItemIds(script).some((id) => id.toLowerCase() === contentItemId.toLowerCase());
}

export function ContentScriptAssociation({
  contentItemId,
  contentFormat,
  formatInherited = false,
  scripts: initialScripts,
}: {
  contentItemId: string;
  contentFormat?: string | null;
  formatInherited?: boolean;
  scripts: ContentScriptAssociationOption[];
}) {
  const [scripts, setScripts] = useState(initialScripts);
  const [linkedScriptId, setLinkedScriptId] = useState(
    () => initialScripts.find((script) => script.linkedToCurrentContentItem || linkedToContentItem(script, contentItemId))?.id ?? "",
  );
  const [isSaving, setIsSaving] = useState(false);
  const [associationError, setAssociationError] = useState<string | null>(null);
  const [formatDraft, setFormatDraft] = useState(contentFormat ?? "");
  const [savedFormat, setSavedFormat] = useState(contentFormat ?? "");
  const [isSavingFormat, setIsSavingFormat] = useState(false);
  const [formatError, setFormatError] = useState<string | null>(null);
  const [formatNotice, setFormatNotice] = useState<"idle" | "saved">("idle");
  // Ref estable para bloquear un segundo submit en el mismo tick, antes de que React re-renderice.
  const formatSaveGate = useRef({ inFlight: false });
  const linkedScript = scripts.find((script) => script.id === linkedScriptId) ?? null;
  const router = useRouter();
  // Un guion puede estar vinculado a otras piezas: igual es elegible para esta publicación.
  const availableScripts = scripts;
  const hasScriptFormat = Boolean(linkedScript?.format?.trim());
  const formatSuggestions = collectContentFormatSuggestions(scripts, savedFormat);
  const formatDirty = sanitizeContentFormat(formatDraft) !== sanitizeContentFormat(savedFormat);

  const changeAssociation = async (nextScriptId: string) => {
    if (nextScriptId === linkedScriptId) return;
    setAssociationError(null);
    setIsSaving(true);
    try {
      const response = await fetch(`/api/content/${contentItemId}/script-association`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scriptId: nextScriptId || null,
          expectedCurrentScriptId: linkedScriptId || null,
        }),
      });
      const payload = await response.json().catch(() => null) as { error?: string; scripts?: ContentScript[] } | null;
      if (!response.ok || !payload?.scripts) {
        throw new Error(payload?.error ?? "No se pudo actualizar el guion asociado.");
      }

      // Se proyectan solo los campos de la opción; el documento del guion nunca entra al estado del cliente.
      const changedScripts = new Map<string, AssociationScript>(
        payload.scripts.map((script) => {
          const sourceContentItemIds = scriptContentItemIds(script);
          return [script.id, {
            id: script.id,
            title: script.title,
            format: script.format ?? null,
            sourceContentItemId: sourceContentItemIds.length === 1 ? sourceContentItemIds[0] : null,
            sourceContentItemIds,
          }];
        }),
      );
      setScripts((current) => current.map((script) => {
        const changed = changedScripts.get(script.id);
        return changed ? { ...script, ...changed } : script;
      }));
      setLinkedScriptId(nextScriptId);
      router.refresh();
    } catch (error) {
      setAssociationError(error instanceof Error ? error.message : "No se pudo actualizar el guion asociado.");
    } finally {
      setIsSaving(false);
    }
  };

  const persistFormat = async (nextFormat: string | null) => {
    if (formatSaveGate.current.inFlight) return false;
    const normalized = nextFormat === null ? null : sanitizeContentFormat(nextFormat) || null;
    if (normalized === (sanitizeContentFormat(savedFormat) || null) && !formatError) {
      setFormatDraft(savedFormat);
      return true;
    }

    formatSaveGate.current.inFlight = true;
    setIsSavingFormat(true);
    setFormatError(null);
    setFormatNotice("idle");
    try {
      const response = await fetch(`/api/content/${contentItemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentFormat: normalized }),
      });
      const payload = await response.json().catch(() => null) as { error?: string; contentFormat?: string | null } | null;
      if (!response.ok) throw new Error(payload?.error ?? "No se pudo guardar el formato.");
      if (!payload || !("contentFormat" in payload)) {
        throw new Error("El servidor no confirmó el formato guardado.");
      }

      const persisted = payload.contentFormat ?? "";
      setSavedFormat(persisted);
      setFormatDraft(persisted);
      setFormatNotice("saved");
      router.refresh();
      return true;
    } catch (error) {
      // Se conserva el borrador para reintentar; no se simula que el formato quedó guardado.
      setFormatError(error instanceof Error ? error.message : "No se pudo guardar el formato.");
      return false;
    } finally {
      formatSaveGate.current.inFlight = false;
      setIsSavingFormat(false);
    }
  };

  const clearFormat = async () => {
    if (formatSaveGate.current.inFlight) return;
    const previousDraft = formatDraft;
    setFormatDraft("");
    if (!(await persistFormat(null))) setFormatDraft(previousDraft);
  };

  return (
    <section className="grid overflow-hidden rounded-lg border border-border bg-card shadow-float md:grid-cols-2">
      <div className="border-b border-border p-5 md:border-b-0 md:border-r sm:p-6">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-elevated text-foreground">
            <PanelsTopLeft className="size-4" />
          </div>
          <div>
            <p className="font-mono text-label uppercase tracking-caps text-muted-foreground">Formato de contenido</p>
            <p className="mt-1 text-body-sm text-muted-foreground">Elegí una sugerencia de tus guiones o escribí un formato nuevo.</p>
          </div>
        </div>

        <form
          className="mt-5 space-y-2"
          aria-busy={isSavingFormat}
          onSubmit={(event) => {
            event.preventDefault();
            if (formatSaveGate.current.inFlight) return;
            void persistFormat(formatDraft);
          }}
        >
          <label htmlFor="content-format" className="sr-only">Formato de contenido</label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              id="content-format"
              list="content-format-suggestions"
              value={formatDraft}
              maxLength={CONTENT_FORMAT_MAX_LENGTH}
              disabled={isSavingFormat || isSaving}
              aria-busy={isSavingFormat}
              aria-invalid={formatError ? true : undefined}
              aria-describedby={formatError ? "content-format-feedback content-format-error" : "content-format-feedback"}
              onChange={(event) => {
                if (formatSaveGate.current.inFlight) return;
                setFormatDraft(event.target.value);
                setFormatError(null);
                setFormatNotice("idle");
              }}
              placeholder="Sin formato definido"
              className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1.5 text-sm text-foreground outline-none focus:border-line-strong disabled:cursor-not-allowed disabled:opacity-60"
            />
            <datalist id="content-format-suggestions">
              {formatSuggestions.map((format) => <option key={format} value={format} />)}
            </datalist>
            <div className="flex items-center gap-1.5">
              <Button type="submit" size="sm" disabled={isSavingFormat || isSaving || !formatDirty}>
                {isSavingFormat ? <LoaderCircle className="size-4 animate-spin" /> : null}
                Guardar formato
              </Button>
              {(savedFormat || formatDraft) && (!hasScriptFormat || !formatInherited || formatDirty) ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => void clearFormat()} disabled={isSavingFormat || isSaving}>
                  {hasScriptFormat ? "Usar formato del guion" : "Limpiar"}
                </Button>
              ) : null}
            </div>
          </div>
          <p id="content-format-feedback" role="status" aria-live="polite" className="text-xs text-muted-foreground">
            {isSavingFormat
              ? "Guardando formato…"
              : formatError
                ? ""
                : formatDirty
                  ? "Cambios sin guardar."
                  : formatNotice === "saved"
                    ? "Formato guardado."
                    : formatInherited && hasScriptFormat
                      ? "Heredado del guion. Si lo editás, dejará de sincronizarse."
                      : savedFormat && !formatInherited
                        ? "Formato propio. Los cambios del guion no lo reemplazan."
                        : "Sugerencias de los formatos escritos en Guiones."}
          </p>
          {formatError ? <p id="content-format-error" role="alert" className="text-body-sm text-destructive">{formatError}</p> : null}
        </form>
      </div>

      <div className="p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-elevated text-foreground">
              <FilePenLine className="size-4" />
            </div>
            <div>
              <p className="font-mono text-label uppercase tracking-caps text-muted-foreground">Guion asociado</p>
              <p className="mt-1 text-body-sm text-muted-foreground">
                El formato se sincroniza con el guion salvo que la publicación tenga un formato propio.
              </p>
            </div>
          </div>
          {linkedScript ? <Link href="/scripts" className="text-body-sm font-medium text-foreground underline-offset-4 hover:underline">Abrir guiones</Link> : null}
        </div>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <Select value={linkedScriptId || "none"} onValueChange={(value) => void changeAssociation(value === "none" ? "" : value)} disabled={isSaving || isSavingFormat}>
            <SelectTrigger aria-label="Guion asociado" className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
            <SelectContent position="popper">
              <SelectGroup>
                <SelectItem value="none">Sin guion asociado</SelectItem>
                {availableScripts.map((script) => <SelectItem key={script.id} value={script.id}>{script.title || "Sin título"}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
          {linkedScriptId ? (
            <Button type="button" variant="outline" onClick={() => void changeAssociation("")} disabled={isSaving || isSavingFormat}>
              <Unlink />
              Desvincular
            </Button>
          ) : null}
          {isSaving ? <span className="flex items-center gap-2 self-center text-body-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Guardando</span> : null}
        </div>
        {associationError ? <p role="alert" className="mt-3 text-body-sm text-destructive">{associationError}</p> : null}
        {!availableScripts.length ? <p className="mt-3 flex items-center gap-1.5 text-body-sm text-muted-foreground"><Link2 className="size-3.5" />Creá un guion primero para poder asociarlo.</p> : null}
      </div>
    </section>
  );
}
