"use client";

import { LoaderCircle, RefreshCw } from "lucide-react";
import { useRef, useState } from "react";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  PUBLICATION_NETWORK_LABELS,
  canManualRefresh,
  describeJob,
  shortReference,
  type JobTone,
  type PublicationJob,
} from "./script-publication-model";

const TONE_CLASSES: Record<JobTone, string> = {
  progress: "border-line bg-surface text-secondary-foreground",
  success: "border-transparent bg-success-bg text-success",
  warning: "border-transparent bg-warning-bg text-warning",
  danger: "border-transparent bg-danger-bg text-destructive",
  neutral: "border-line bg-surface text-muted-foreground",
};

const CAPTION_PREVIEW_CHARACTERS = 160;

function formatWhen(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(date)
    : "—";
}

function captionPreview(caption: string) {
  const characters = Array.from(caption);
  return characters.length > CAPTION_PREVIEW_CHARACTERS ? `${characters.slice(0, CAPTION_PREVIEW_CHARACTERS).join("")}…` : caption;
}

export function PublicationReceipt({ job, account }: { job: PublicationJob; account: string }) {
  const view = describeJob(job);
  return (
    <p role="status" data-publication-receipt="" className={cn("rounded-lg border px-3 py-2 text-sm leading-6", TONE_CLASSES[view.tone])}>
      <strong>{view.busy ? `Pedido recibido para ${PUBLICATION_NETWORK_LABELS[job.platform]} · ${account}` : view.label}</strong>
      {" — "}{view.description}
    </p>
  );
}

function TikTokCaption({ caption }: { caption: string }) {
  const [message, setMessage] = useState("");
  const details = useRef<HTMLDetailsElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(caption);
      setMessage("Texto copiado.");
    } catch {
      setMessage("No se pudo copiar automáticamente. Copiá el texto seleccionado.");
      if (details.current) details.current.open = true;
      text.current?.focus();
      text.current?.select();
    }
  };

  return (
    <div className="mt-2 space-y-2 text-xs text-muted-foreground">
      <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>Copiar texto</Button>
      <details ref={details}>
        <summary className="cursor-pointer underline underline-offset-4">Ver texto completo</summary>
        <textarea ref={text} aria-label="Texto completo para TikTok" readOnly rows={4} value={caption} className="mt-2 w-full rounded-md border border-line bg-background p-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-focus" />
      </details>
      <p role="status">{message}</p>
    </div>
  );
}

export type PublicationHistoryProps = {
  unlinked?: boolean;
  history: { status: "loading" | "ready" | "error"; message: string | null };
  jobs: readonly PublicationJob[];
  notes: Readonly<Record<string, string>>;
  refreshing: readonly string[];
  /** Nombre de la cuenta de un trabajo; las cuentas desconectadas ya no figuran entre las conexiones activas. */
  accountLabelFor: (connectionId: string) => string | null;
  onReload: () => void;
  onRefresh: (jobId: string) => void;
};

/**
 * Historial de publicaciones del guion o sin guion, una fila por trabajo y cuenta. Cada fila dice qué pasó y qué sigue en
 * palabras de la persona; `sent_to_tiktok` nunca se presenta como «Publicado».
 */
export function PublicationHistory({ unlinked = false, history, jobs, notes, refreshing, accountLabelFor, onReload, onRefresh }: PublicationHistoryProps) {
  const loading = history.status === "loading";
  const anyRefreshing = refreshing.length > 0;

  return (
    <section aria-labelledby="publication-history-title" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 id="publication-history-title" className="text-sm font-semibold text-foreground">{unlinked ? "Historial de publicaciones sin guion" : "Historial de este guion"}</h3>
        <Button type="button" variant="ghost" size="sm" onClick={onReload} disabled={loading}>
          {loading ? <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
          Actualizar historial
        </Button>
      </div>

      {history.status === "error" ? (
        <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-destructive">
          {history.message ?? "No pudimos cargar el historial."} Mientras tanto no se puede publicar desde acá.
        </p>
      ) : null}

      {loading && !jobs.length ? <p role="status" className="text-sm text-muted-foreground">Cargando el historial…</p> : null}

      {history.status === "ready" && !jobs.length ? (
        <p className="rounded-lg border border-dashed border-line px-3 py-4 text-sm text-muted-foreground">
          {unlinked ? "Todavía no hay publicaciones sin guion." : "Este guion todavía no se publicó ni se envió a ninguna red."}
        </p>
      ) : null}

      {jobs.length ? (
        <ul className="space-y-2">
          {jobs.map((job) => {
            const view = describeJob(job);
            const isRefreshing = refreshing.includes(job.id);
            const note = notes[job.id];
            return (
              <li key={job.id} data-job-id={job.id} data-job-status={job.status} className="rounded-lg border border-line bg-background p-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <PlatformIcon platform={job.platform} className="size-3.5 text-muted-foreground" />
                  <span className="text-sm font-medium text-foreground">
                    {PUBLICATION_NETWORK_LABELS[job.platform]} · {accountLabelFor(job.connectionId) ?? "Cuenta ya no conectada"}
                  </span>
                  <span className={cn("inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium", TONE_CLASSES[view.tone])}>
                    {view.busy ? <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                    {view.label}
                  </span>
                </div>
                <p className="mt-2 text-sm leading-6 text-secondary-foreground">{view.description}</p>
                {view.problem ? <p className="mt-1 text-xs leading-5 text-warning">{view.problem}</p> : null}
                {note ? <p role="status" className="mt-1 text-xs leading-5 text-muted-foreground">{note}</p> : null}
                {job.caption ? (
                  <p className="mt-2 line-clamp-2 whitespace-pre-line text-xs leading-5 text-muted-foreground">
                    <span className="font-medium text-secondary-foreground">Texto: </span>{captionPreview(job.caption)}
                  </p>
                ) : null}
                {job.platform === "tiktok" && job.caption ? <TikTokCaption caption={job.caption} /> : null}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    Actualizado {formatWhen(job.updatedAt)} · Ref. <span className="font-mono">{shortReference(job.id)}</span>
                  </p>
                  {canManualRefresh(job) ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => onRefresh(job.id)} disabled={isRefreshing || anyRefreshing} aria-label={`Actualizar estado de la publicación en ${PUBLICATION_NETWORK_LABELS[job.platform]} ${shortReference(job.id)}`}>
                      {isRefreshing ? <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
                      Actualizar estado
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
