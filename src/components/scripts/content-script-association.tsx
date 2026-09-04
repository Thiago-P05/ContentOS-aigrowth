"use client";

import Link from "next/link";
import { FilePenLine, Link2, LoaderCircle, PanelsTopLeft, Unlink } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SCRIPT_FORMATS, SCRIPT_STATUS_LABELS } from "@/lib/scripts";
import type { ContentScript } from "@/lib/types";

export function ContentScriptAssociation({
  contentItemId,
  contentFormat,
  scripts: initialScripts,
}: {
  contentItemId: string;
  contentFormat?: string | null;
  scripts: ContentScript[];
}) {
  const [scripts, setScripts] = useState(initialScripts);
  const [linkedScriptId, setLinkedScriptId] = useState(
    () => initialScripts.find((script) => script.sourceContentItemId === contentItemId)?.id ?? "",
  );
  const [isSaving, setIsSaving] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState(contentFormat ?? "");
  const [isSavingFormat, setIsSavingFormat] = useState(false);
  const linkedScript = scripts.find((script) => script.id === linkedScriptId) ?? null;
  const availableScripts = scripts.filter(
    (script) => !script.sourceContentItemId || script.sourceContentItemId === contentItemId,
  );

  const updateScript = async (scriptId: string, sourceContentItemId: string | null) => {
    const response = await fetch(`/api/scripts/${scriptId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceContentItemId }),
    });
    if (!response.ok) throw new Error("No se pudo actualizar el guion asociado.");
    return response.json() as Promise<ContentScript>;
  };

  const changeAssociation = async (nextScriptId: string) => {
    if (nextScriptId === linkedScriptId) return;
    setIsSaving(true);
    try {
      if (linkedScriptId) {
        const detached = await updateScript(linkedScriptId, null);
        setScripts((current) => current.map((script) => (script.id === detached.id ? detached : script)));
      }
      if (nextScriptId) {
        const linked = await updateScript(nextScriptId, contentItemId);
        setScripts((current) => current.map((script) => (script.id === linked.id ? linked : script)));
      }
      setLinkedScriptId(nextScriptId);
    } finally {
      setIsSaving(false);
    }
  };

  const changeFormat = async (nextFormat: string) => {
    setSelectedFormat(nextFormat);
    setIsSavingFormat(true);
    try {
      const response = await fetch(`/api/content/${contentItemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentFormat: nextFormat || null }),
      });
      if (!response.ok) throw new Error("No se pudo guardar el formato.");
    } finally {
      setIsSavingFormat(false);
    }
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
            <p className="mt-1 text-body-sm text-muted-foreground">Definí el formato real de esta pieza publicada.</p>
          </div>
        </div>
        <div className="mt-5 flex items-center gap-2">
          <Select value={selectedFormat || "none"} onValueChange={(value) => void changeFormat(value === "none" ? "" : value)} disabled={isSavingFormat}>
            <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
            <SelectContent position="popper"><SelectGroup><SelectItem value="none">Sin formato definido</SelectItem>{SCRIPT_FORMATS.map((format) => <SelectItem key={format} value={format}>{format}</SelectItem>)}</SelectGroup></SelectContent>
          </Select>
          {isSavingFormat ? <LoaderCircle className="size-4 animate-spin text-muted-foreground" /> : null}
        </div>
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
              Vinculá esta publicación al guion desde el que fue creada.
            </p>
          </div>
        </div>
        {linkedScript ? <Link href="/workbench/scripts" className="text-body-sm font-medium text-foreground underline-offset-4 hover:underline">Abrir guiones</Link> : null}
        </div>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <Select value={linkedScriptId || "none"} onValueChange={(value) => void changeAssociation(value === "none" ? "" : value)} disabled={isSaving}>
          <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
          <SelectContent position="popper"><SelectGroup><SelectItem value="none">Sin guion asociado</SelectItem>{availableScripts.map((script) => <SelectItem key={script.id} value={script.id}>{script.title} ({SCRIPT_STATUS_LABELS[script.status]})</SelectItem>)}</SelectGroup></SelectContent>
        </Select>
        {linkedScriptId ? (
          <Button type="button" variant="outline" onClick={() => void changeAssociation("")} disabled={isSaving}>
            <Unlink />
            Desvincular
          </Button>
        ) : null}
        {isSaving ? <span className="flex items-center gap-2 self-center text-body-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Guardando</span> : null}
        </div>
        {!availableScripts.length ? <p className="mt-3 flex items-center gap-1.5 text-body-sm text-muted-foreground"><Link2 className="size-3.5" />Creá un guion primero para poder asociarlo.</p> : null}
      </div>
    </section>
  );
}
