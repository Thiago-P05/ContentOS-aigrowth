"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const endpoint = "/api/agents/content-analysis/prompt";
type PromptResponse = { prompt: string; isCustomized: boolean };
type DraftRecord = { draft: string; base: PromptResponse };

function readDraft(key: string): DraftRecord | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const record = JSON.parse(raw);
    if (typeof record.draft !== "string" || typeof record.base?.prompt !== "string" || typeof record.base?.isCustomized !== "boolean") return null;
    return record;
  } catch {
    return null;
  }
}

function writeDraft(key: string, value: DraftRecord | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The editor remains usable if browser storage is unavailable.
  }
}

export function AnalysisPromptEditor({ userId }: { userId: string }) {
  const draftKey = `contentos:analysis-prompt-draft:${userId}`;
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<PromptResponse | null>(null);
  const [draft, setDraft] = useState("");
  const [base, setBase] = useState<PromptResponse | null>(null);
  const [verified, setVerified] = useState(false);
  const [changedExternally, setChangedExternally] = useState(false);
  const [pending, setPending] = useState<"load" | "save" | "restore" | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const dirty = saved !== null && draft !== saved.prompt;

  useEffect(() => {
    if (!dirty) return;
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [dirty]);

  async function loadPrompt() {
    setPending("load");
    setVerified(false);
    setMessage(null);
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 503 ? "unavailable" : "load");
      const data: PromptResponse = await response.json();
      if (typeof data.prompt !== "string" || typeof data.isCustomized !== "boolean") throw new Error();
      const stored = base && saved && draft !== saved.prompt ? { draft, base } : readDraft(draftKey);
      setSaved(data);
      setDraft(stored?.draft ?? data.prompt);
      setBase(stored?.base ?? data);
      setChangedExternally(Boolean(stored && (stored.base.prompt !== data.prompt || stored.base.isCustomized !== data.isCustomized)));
      setVerified(true);
      if (stored) {
        setMessage({ text: "Recuperamos tu borrador sin guardar de esta pestaña.", error: false });
      }
    } catch (error) {
      setMessage({ text: error instanceof Error && error.message === "unavailable" ? "El servicio de prompts no está disponible. Intentá nuevamente más tarde." : "No se pudo cargar el prompt. Intentá nuevamente.", error: true });
    } finally {
      setPending(null);
    }
  }

  async function updatePrompt(value: string | null) {
    if (value === null && !window.confirm(
      "¿Restaurar el prompt predeterminado? Se reemplazará el prompt guardado y se descartará el borrador actual.",
    )) return;
    setPending(value === null ? "restore" : "save");
    setMessage(null);
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: value }),
      });
      if (!response.ok) throw new Error(response.status === 503 ? "unavailable" : "save");
      const data: PromptResponse = await response.json();
      if (typeof data.prompt !== "string" || typeof data.isCustomized !== "boolean") throw new Error();
      setSaved(data);
      setDraft(data.prompt);
      setBase(data);
      setChangedExternally(false);
      writeDraft(draftKey, null);
      setMessage({ text: value === null ? "Prompt predeterminado restaurado." : "Prompt guardado.", error: false });
    } catch (error) {
      setMessage({ text: error instanceof Error && error.message === "unavailable" ? "El servicio de prompts no está disponible. Tu borrador sigue disponible; intentá nuevamente más tarde." : "No se pudo guardar el cambio. Tu borrador sigue disponible; intentá nuevamente.", error: true });
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="mt-4">
      <Button
        type="button"
        variant="secondary"
        disabled={pending !== null}
        aria-expanded={open}
        aria-controls="analysis-prompt-editor"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadPrompt();
          else setVerified(false);
        }}
      >
        {open ? "Cerrar editor" : "Editar prompt"}
      </Button>
      <div id="analysis-prompt-editor" hidden={!open} className="mt-4 border-t border-line pt-4">
        <p className="text-caption leading-5 text-muted-foreground">
          Este prompt es global y solo afecta a los nuevos análisis. No cambia el formato de respuesta ni el contexto estructurado.
        </p>
        {pending === "load" ? <p className="mt-3 text-caption text-muted-foreground" role="status">Cargando prompt…</p> : null}
        {saved ? (
          <div className="mt-4 flex flex-col gap-3">
            <p className="font-mono text-micro uppercase tracking-caps text-muted-foreground">
              Guardado: {saved.isCustomized ? "Personalizado" : "Predeterminado"}
              {dirty ? " · Borrador sin guardar" : ""}
            </p>
            {changedExternally ? (
              <p role="status" className="text-caption leading-5 text-warning">
                El prompt guardado cambió desde que empezaste este borrador. Revisalo antes de guardar: tu cambio reemplazará la versión actual.
              </p>
            ) : null}
            <label htmlFor="analysis-prompt" className="text-body-sm font-medium text-foreground">Instrucciones de análisis</label>
            <textarea
              id="analysis-prompt"
              value={draft}
              maxLength={4000}
              disabled={pending !== null}
              aria-describedby="analysis-prompt-help"
              onChange={(event) => {
                const value = event.target.value;
                setDraft(value);
                const origin = base ?? saved;
                if (value === saved.prompt) {
                  writeDraft(draftKey, null);
                  setBase(saved);
                  setChangedExternally(false);
                } else {
                  writeDraft(draftKey, { draft: value, base: origin });
                }
              }}
              className="min-h-48 w-full resize-y rounded-md border border-border bg-background p-3 text-body-sm leading-6 text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-50"
            />
            <p id="analysis-prompt-help" className="text-caption text-muted-foreground">
              {draft.length}/4000 caracteres. No puede estar vacío. Cuando el navegador lo permite, el borrador se conserva en esta pestaña mientras navegás.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={!verified || pending !== null || !dirty || !draft.trim()} onClick={() => void updatePrompt(draft.trim())}>
                {pending === "save" ? "Guardando…" : "Guardar prompt"}
              </Button>
              <Button type="button" variant="outline" disabled={!verified || pending !== null || (!saved.isCustomized && !dirty)} onClick={() => void updatePrompt(null)}>
                {pending === "restore" ? "Restaurando…" : "Restaurar predeterminado"}
              </Button>
            </div>
          </div>
        ) : null}
        {!verified && pending !== "load" ? (
          <Button className="mt-3" type="button" variant="outline" onClick={() => void loadPrompt()}>Reintentar</Button>
        ) : null}
        {message ? <p role={message.error ? "alert" : "status"} className={`mt-3 text-caption ${message.error ? "text-danger" : "text-success"}`}>{message.text}</p> : null}
      </div>
    </div>
  );
}
