"use client";

import { Dialog as DialogPrimitive } from "radix-ui";
import { Copy, Download, LoaderCircle, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from "react";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { createPublicationApi } from "./script-publication-client";
import { PublicationHistory, PublicationReceipt } from "./script-publication-history";
import {
  PUBLICATION_MAX_CAPTION_CHARACTERS,
  PUBLICATION_MAX_VIDEO_BYTES,
  PUBLICATION_NETWORK_LABELS,
  PUBLICATION_SETTINGS_HREF,
  accountBlockMessage,
  accountLabel,
  blockingJob,
  captionProblemMessage,
  checkCaption,
  checkVideoFile,
  countCaptionCharacters,
  deliveredJob,
  formatVideoSize,
  hasMp4Signature,
  listPublicationAccounts,
  shortReference,
  videoProblemMessage,
  type PublicationAccount,
  type PublicationAccountSource,
  type PublicationPlatform,
} from "./script-publication-model";
import { createPublicationSession, type PendingPublicationAttempts, type PublicationSession } from "./script-publication-session";

export type ScriptPublicationDialogProps = {
  script: { id: string; title: string; targetConnectionIds: readonly string[] } | null;
  /** Conexiones activas; solo se usan `id`, plataforma, usuario, estado y los scopes ya concedidos (nunca tokens). */
  connections: readonly PublicationAccountSource[];
  pendingAttempts: PendingPublicationAttempts;
  onClose: () => void;
  /** Radix no tiene un Trigger al que devolver el foco: el llamador lo manda a donde abrió el panel. */
  onCloseAutoFocus?: (event: Event) => void;
};

type Video = { file: File; url: string };
type Attempt = { platform: PublicationPlatform; accountLabel: string; fileName: string; fileSize: number; caption: string };

const FIELD = "w-full rounded-xl border border-line bg-background px-3 py-2 text-sm text-foreground outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive";
const SECTION_TITLE = "text-sm font-semibold text-foreground";
const NOTICE = "rounded-lg px-3 py-2 text-sm leading-6";
const LINK = "font-medium text-foreground underline underline-offset-4 hover:text-primary";

const formatCount = (value: number) => value.toLocaleString("es-AR");

function SettingsLink({ children = "Ir a Configuración" }: { children?: ReactNode }) {
  return <a href={PUBLICATION_SETTINGS_HREF} className={LINK}>{children}</a>;
}

/** Cuentas de destino: nunca hay una preseleccionada; las de Instagram sin permiso no se pueden elegir, las de TikTok sí (camino manual). */
function AccountPicker({
  accounts, value, onChange, historyFailed, disabled,
}: {
  accounts: PublicationAccount[]; value: string | null; onChange: (id: string) => void; historyFailed: boolean; disabled: boolean;
}) {
  if (!accounts.length) {
    return (
      <p className="rounded-lg border border-dashed border-line px-3 py-4 text-sm leading-6 text-muted-foreground">
        No hay cuentas activas de Instagram o TikTok. <SettingsLink>Conectá una en Configuración</SettingsLink>. Si querés subir el video a TikTok a mano, podés usar las opciones de más abajo.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {accounts.map((account) => {
        const blocked = accountBlockMessage(account, historyFailed);
        const unavailable = account.platform === "instagram" && account.block !== null;
        return (
          <label
            key={account.id}
            className={cn(
              "flex items-start gap-3 rounded-xl border border-line bg-background p-3 transition-colors has-[:checked]:border-ring has-[:checked]:bg-surface has-focus-visible:ring-3 has-focus-visible:ring-ring/30",
              unavailable || disabled ? "cursor-not-allowed opacity-70" : "cursor-pointer hover:bg-surface-hover",
            )}
          >
            <input
              type="radio"
              name="publication-account"
              value={account.id}
              checked={value === account.id}
              disabled={unavailable || disabled}
              onChange={() => onChange(account.id)}
              className="mt-1 size-4 shrink-0 accent-primary"
            />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-foreground">
                <PlatformIcon platform={account.platform} className="size-3.5 text-muted-foreground" />
                {PUBLICATION_NETWORK_LABELS[account.platform]} · <span className="break-all">{account.label}</span>
                {account.isTarget ? <span className="rounded-full border border-line px-2 text-xs font-normal text-muted-foreground">Destino del guion</span> : null}
              </span>
              <span className={cn("mt-1 block text-xs leading-5", blocked && account.block !== "transfer_unknown" ? "text-warning" : "text-muted-foreground")}>
                {blocked ?? (account.platform === "instagram"
                  ? "Lista para publicar un Reel."
                  : "Lista para enviar a TikTok. El video llega a tu bandeja y lo terminás de publicar en la app.")}
                {account.block === "missing_scope" ? <> <SettingsLink /></> : null}
              </span>
            </span>
          </label>
        );
      })}
    </div>
  );
}

/** Camino local que siempre existe para TikTok: no depende de permisos, de la migración ni del envío desde ContentOS. */
function TikTokManualFallback({
  video, caption, copyNote, onCopy,
}: {
  video: Video | null; caption: string; copyNote: string | null; onCopy: () => void;
}) {
  return (
    <section aria-labelledby="publication-manual-title" className="rounded-xl border border-line bg-surface p-3">
      <h3 id="publication-manual-title" className={SECTION_TITLE}>Subida manual a TikTok</h3>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        Si preferís no enviarlo desde acá, descargá el video y copiá el texto para subirlos vos desde la app de TikTok. Esto no usa ningún permiso ni sube nada a ContentOS.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {video ? (
          <Button asChild variant="outline" size="lg">
            <a href={video.url} download={video.file.name}><Download aria-hidden="true" />Descargar video</a>
          </Button>
        ) : (
          <Button type="button" variant="outline" size="lg" disabled><Download aria-hidden="true" />Descargar video</Button>
        )}
        <Button type="button" variant="outline" size="lg" onClick={onCopy} disabled={!caption}><Copy aria-hidden="true" />Copiar texto</Button>
      </div>
      <p role="status" className="mt-2 min-h-4 text-xs text-muted-foreground">
        {copyNote ?? (!video ? "Elegí un video para poder descargarlo." : !caption ? "Escribí el texto para poder copiarlo." : "")}
      </p>
    </section>
  );
}

function SummaryRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[110px_1fr] sm:gap-3">
      <dt className="text-xs font-medium text-muted-foreground">{term}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </div>
  );
}

function AttemptSummary({ attempt }: { attempt: Attempt }) {
  return (
    <dl className="space-y-3 rounded-xl border border-line bg-surface p-3">
      <SummaryRow term="Red">
        <span className="inline-flex items-center gap-1.5"><PlatformIcon platform={attempt.platform} className="size-3.5 text-muted-foreground" />{PUBLICATION_NETWORK_LABELS[attempt.platform]}</span>
      </SummaryRow>
      <SummaryRow term="Cuenta"><span className="break-all font-medium">{attempt.accountLabel}</span></SummaryRow>
      <SummaryRow term="Video">{attempt.fileName} · {formatVideoSize(attempt.fileSize)}</SummaryRow>
      <SummaryRow term="Texto">
        {attempt.caption
          ? <span className="whitespace-pre-wrap break-words">{attempt.caption}</span>
          : <span className="text-muted-foreground">Sin texto</span>}
        {attempt.platform === "tiktok" ? <span className="mt-1 block text-xs text-muted-foreground">Este texto no se envía a TikTok.</span> : null}
      </SummaryRow>
    </dl>
  );
}

export function ScriptPublicationDialog({ script, connections, pendingAttempts, onClose, onCloseAutoFocus }: ScriptPublicationDialogProps) {
  const ids = { file: useId(), caption: useId(), counter: useId(), hint: useId(), account: useId() };
  const scriptId = script?.id ?? null;
  const targetConnectionIds = script?.targetConnectionIds;
  const session = useMemo<PublicationSession>(() => createPublicationSession({ api: createPublicationApi(scriptId), scriptId, pendingAttempts }), [scriptId, pendingAttempts]);
  useEffect(() => {
    session.start();
    return () => session.dispose();
  }, [session]);
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);

  const [video, setVideo] = useState<Video | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const [inputEpoch, setInputEpoch] = useState(0);
  const [handledJobId, setHandledJobId] = useState<string | null>(null);
  const alive = useRef(true);
  const chooseToken = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // El preview vive solo mientras su archivo es el elegido: se revoca al reemplazarlo, quitarlo o cerrar el panel.
  const videoUrl = video?.url ?? null;
  useEffect(() => {
    if (!videoUrl) return;
    return () => URL.revokeObjectURL(videoUrl);
  }, [videoUrl]);

  const { submit, history, jobs } = state;
  const accounts = useMemo(
    () => listPublicationAccounts(connections, { tiktokTransferEnabled: state.tiktokTransferEnabled, targetConnectionIds }),
    [connections, state.tiktokTransferEnabled, targetConnectionIds],
  );
  const selected = accounts.find((account) => account.id === accountId) ?? null;
  const captionProblem = checkCaption(caption);
  const busyJob = script && selected ? blockingJob(jobs, selected.id) : null;
  const alreadyDelivered = script && selected ? deliveredJob(jobs, selected.id) : null;
  const labelFor = useCallback((connectionId: string) => {
    const connection = connections.find((item) => item.id === connectionId);
    return connection ? accountLabel(connection) : null;
  }, [connections]);

  // Tras iniciar una publicación, el formulario vuelve a vacío: la siguiente tiene que elegirse otra vez, de forma explícita.
  if (submit.phase === "accepted" && handledJobId !== submit.jobId) {
    setHandledJobId(submit.jobId);
    setVideo(null);
    setCaption("");
    setAccountId(null);
    setFileError(null);
    setConfirming(false);
    setInputEpoch((value) => value + 1);
  }

  const reasonDisabled = history.status !== "ready"
    ? history.status === "loading" ? "Esperá a que cargue el historial." : "Actualizá el historial: sin él no se puede publicar."
    : !video ? "Elegí un video MP4."
    : !selected ? "Elegí la cuenta de destino."
    : selected.block ? accountBlockMessage(selected, history.status !== "ready")
    : captionProblem ? captionProblemMessage(captionProblem)
    : busyJob ? "Esta cuenta ya tiene una publicación en curso o sin confirmar para este guion. Esperá el resultado o revisá la red social antes de publicar de nuevo."
    : null;
  const canContinue = reasonDisabled === null && video !== null && selected !== null;
  // Si lo que se estaba revisando deja de ser válido (p. ej. el historial trae una publicación en curso), se vuelve al formulario.
  if (confirming && !canContinue) setConfirming(false);
  const primaryLabel = selected?.platform === "tiktok" ? "Enviar a TikTok" : "Publicar Reel";
  const showManual = selected?.platform === "tiktok" || accounts.length === 0;

  const touch = () => session.resetSubmit();

  const chooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    const token = ++chooseToken.current;
    touch();
    setVideo(null);
    setFileError(null);
    if (!file) return;
    const problem = checkVideoFile(file);
    if (problem) { setFileError(videoProblemMessage(problem)); return; }
    let isMp4 = false;
    try {
      isMp4 = hasMp4Signature(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
    } catch {
      isMp4 = false;
    }
    if (!alive.current || token !== chooseToken.current) return;
    if (!isMp4) { setFileError(videoProblemMessage("not_mp4")); return; }
    setVideo({ file, url: URL.createObjectURL(file) });
  };

  const removeVideo = () => {
    chooseToken.current += 1;
    touch();
    setVideo(null);
    setFileError(null);
    setInputEpoch((value) => value + 1);
    window.setTimeout(() => fileInput.current?.focus(), 0);
  };

  const copyCaption = async () => {
    try {
      await navigator.clipboard.writeText(caption);
      if (alive.current) setCopyNote("Texto copiado.");
    } catch {
      if (alive.current) setCopyNote("No se pudo copiar automáticamente. Seleccioná el texto y copialo a mano.");
    }
  };

  const review = () => {
    if (!canContinue) return;
    setConfirming(true);
  };

  const confirm = () => {
    // Falla cerrado: se vuelve a comprobar todo en el momento de confirmar, no solo al habilitar el botón.
    if (!canContinue || !video || !selected) return;
    setAttempt({ platform: selected.platform, accountLabel: selected.label, fileName: video.file.name, fileSize: video.file.size, caption });
    setConfirming(false);
    void session.submit({ file: video.file, connectionId: selected.id, platform: selected.platform, accountLabel: selected.label, caption, confirmed: true });
  };

  // Al pasar a la revisión el foco va a la acción segura («Volver»), no a la que publica.
  useEffect(() => {
    if (confirming) backButton.current?.focus();
  }, [confirming]);

  const network = selected ? PUBLICATION_NETWORK_LABELS[selected.platform] : "";
  const acceptedJob = submit.phase === "accepted" ? jobs.find((job) => job.id === submit.jobId) ?? null : null;

  let body: ReactNode;
  if (submit.phase === "uploading" || submit.phase === "starting") {
    const label = submit.phase === "starting" ? "Enviando el pedido…" : submit.step === "sign" ? "Preparando la carga…" : "Subiendo el video…";
    body = (
      <div className="space-y-3">
        {attempt ? <AttemptSummary attempt={attempt} /> : null}
        <div role="status" aria-live="polite" className={cn(NOTICE, "flex items-start gap-2 border border-line bg-surface text-secondary-foreground")}>
          <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <div>
            <p className="font-medium text-foreground">{label}</p>
            <p className="text-xs leading-5 text-muted-foreground">
              {submit.phase === "starting"
                ? "No cierres ni repitas el envío: si esta ventana se cierra, el pedido puede completarse igual y lo vas a ver en el historial."
                : "Mantené esta ventana abierta hasta que termine. Todavía no se publicó nada."}
              {submit.phase === "starting" ? <> Referencia de carga: <span className="font-mono">{shortReference(submit.uploadId)}</span>.</> : submit.reference ? <> Referencia de carga: <span className="font-mono">{shortReference(submit.reference)}</span>.</> : null}
            </p>
          </div>
        </div>
      </div>
    );
  } else if (submit.phase === "needs_retry") {
    body = (
      <div className="space-y-3">
        <div role="alert" className={cn(NOTICE, "flex items-start gap-2 bg-warning-bg text-warning")}>
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium">Hay un pedido sin confirmar</p>
            <p className="text-sm leading-6">{submit.message}</p>
            <p className="text-xs leading-5">Referencia de carga: <span className="font-mono">{shortReference(submit.attempt.uploadId)}</span>.</p>
          </div>
        </div>
        <AttemptSummary attempt={submit.attempt} />
        <p className="text-xs leading-5 text-muted-foreground">El reintento usa la misma carga, cuenta y texto. Si el acceso falla, recuperalo antes de reintentar; no inicies otro envío en la red sin revisar qué pasó. El intento se conserva si cerrás y volvés a abrir este panel sin salir de la página. Si salís o recargás, revisá el historial y la red antes de confirmar de nuevo.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="lg" onClick={() => void session.retryStart()}>Reintentar con el mismo video</Button>
        </div>
      </div>
    );
  } else if (confirming && selected && video) {
    const when = alreadyDelivered ? new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long" }).format(new Date(alreadyDelivered.updatedAt)) : null;
    body = (
      <div className="space-y-4">
        <div>
          <h3 className={SECTION_TITLE}>Revisá antes de confirmar</h3>
          <p className="text-xs leading-5 text-muted-foreground">Todavía no se subió ni se publicó nada.</p>
        </div>
        <AttemptSummary attempt={{ platform: selected.platform, accountLabel: selected.label, fileName: video.file.name, fileSize: video.file.size, caption }} />
        <p className="text-sm leading-6 text-secondary-foreground">
          {selected.platform === "instagram"
            ? <>Al confirmar, el video se sube y se publica como Reel en <strong className="break-all">{selected.label}</strong>. Desde ContentOS no se puede deshacer: para borrarlo hay que hacerlo en Instagram.</>
            : <>Al confirmar, el video se sube y se envía a la bandeja de TikTok de <strong className="break-all">{selected.label}</strong>. El texto no viaja: lo escribís en la app de TikTok, donde también editás y publicás. ContentOS no publica en TikTok.</>}
        </p>
        {when ? <p role="note" className={cn(NOTICE, "bg-warning-bg text-warning")}>Este guion ya se {alreadyDelivered?.status === "sent_to_tiktok" ? "envió a TikTok" : "publicó"} en esta cuenta el {when}. Confirmá solo si querés hacerlo otra vez.</p> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button ref={backButton} type="button" variant="outline" size="lg" onClick={() => setConfirming(false)}>Volver</Button>
          <Button type="button" size="lg" onClick={confirm}>{selected.platform === "instagram" ? "Confirmar y publicar en Instagram" : "Confirmar y enviar a TikTok"}</Button>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="space-y-5">
        {submit.phase === "failed" ? (
          <p role="alert" className={cn(NOTICE, "flex items-start gap-2 bg-danger-bg text-destructive")}>
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{submit.message}
          </p>
        ) : null}
        {acceptedJob ? <PublicationReceipt job={acceptedJob} account={labelFor(acceptedJob.connectionId) ?? "la cuenta"} /> : null}

        <fieldset className="space-y-2">
          <legend className={SECTION_TITLE}>Video</legend>
          <p id={`${ids.file}-help`} className="text-xs text-muted-foreground">MP4, hasta {PUBLICATION_MAX_VIDEO_BYTES / (1024 * 1024)} MB. Se elige desde tu dispositivo y no se sube hasta que lo confirmes.</p>
          <input
            key={inputEpoch}
            ref={fileInput}
            id={ids.file}
            type="file"
            accept="video/mp4,.mp4"
            onChange={(event) => void chooseFile(event)}
            aria-label="Video MP4"
            aria-describedby={`${ids.file}-help`}
            aria-invalid={fileError ? true : undefined}
            className={cn(FIELD, "h-auto cursor-pointer file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1 file:text-sm file:font-medium file:text-secondary-foreground")}
          />
          {fileError ? <p role="alert" className="text-sm text-destructive">{fileError}</p> : null}
          {video ? (
            <div className="space-y-2">
              <video src={video.url} controls preload="metadata" playsInline aria-label="Vista previa del video" className="max-h-64 w-full rounded-xl bg-foreground/90" />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="min-w-0 break-all">{video.file.name} · {formatVideoSize(video.file.size)}</span>
                <Button type="button" variant="ghost" size="sm" onClick={removeVideo}><X aria-hidden="true" />Quitar video</Button>
              </div>
            </div>
          ) : null}
        </fieldset>

        <fieldset className="space-y-2" aria-describedby={ids.account}>
          <legend className={SECTION_TITLE}>Cuenta de destino</legend>
          <p id={ids.account} className="text-xs text-muted-foreground">Elegí a qué cuenta va. No se elige ninguna por vos.</p>
          <AccountPicker accounts={accounts} value={accountId} onChange={(id) => { touch(); setAccountId(id); }} historyFailed={history.status === "error"} disabled={false} />
        </fieldset>

        <div className="space-y-2">
          <label htmlFor={ids.caption} className={SECTION_TITLE}>Texto de la publicación</label>
          <textarea
            id={ids.caption}
            value={caption}
            rows={5}
            onChange={(event) => { touch(); setCaption(event.target.value); }}
            aria-invalid={captionProblem ? true : undefined}
            aria-describedby={`${ids.counter} ${ids.hint}`}
            placeholder="Escribí el texto que acompaña al video (podés dejarlo vacío)"
            className={cn(FIELD, "min-h-28 resize-y")}
          />
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p id={ids.hint} className="text-xs leading-5 text-muted-foreground">
              {selected?.platform === "tiktok"
                ? "TikTok no recibe este texto: el video llega a tu bandeja y lo escribís en la app de TikTok. Podés copiarlo con «Copiar texto»."
                : script ? "Es un texto independiente del guion: solo se publica lo que escribas acá." : "Solo se publica lo que escribas acá."}
            </p>
            <p id={ids.counter} className={cn("shrink-0 text-xs tabular-nums", captionProblem ? "font-medium text-destructive" : "text-muted-foreground")}>
              {formatCount(countCaptionCharacters(caption))} / {formatCount(PUBLICATION_MAX_CAPTION_CHARACTERS)}
            </p>
          </div>
          {captionProblem ? <p role="alert" className="text-sm text-destructive">{captionProblemMessage(captionProblem)}</p> : null}
        </div>

        {showManual ? <TikTokManualFallback video={video} caption={caption} copyNote={copyNote} onCopy={() => void copyCaption()} /> : null}

        <div className="space-y-2">
          <Button type="button" size="lg" onClick={review} disabled={!canContinue}>{primaryLabel}</Button>
          <p className="text-xs leading-5 text-muted-foreground">
            {reasonDisabled ?? (selected ? `Vas a revisar todo antes de confirmar. Se ${selected.platform === "instagram" ? "publicará en" : "enviará a"} ${network} recién después.` : "")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="modal-scrim fixed inset-0 z-[80] duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Content
          data-publication-dialog=""
          onOpenAutoFocus={(event) => { if (fileInput.current) { event.preventDefault(); fileInput.current.focus(); } }}
          onCloseAutoFocus={onCloseAutoFocus}
          // En la revisión, Escape vuelve al formulario en vez de cerrar todo: es la forma natural de cancelar la confirmación.
          onEscapeKeyDown={(event) => { if (confirming) { event.preventDefault(); setConfirming(false); } }}
          className="fixed top-1/2 left-1/2 z-[80] flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-sm ring-1 ring-foreground/10 outline-hidden duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div className="min-w-0 flex flex-col gap-1">
              <DialogPrimitive.Title className="break-words text-lg font-semibold">{script ? `Publicar «${script.title || "Sin título"}»` : "Publicar sin guion"}</DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-sm text-muted-foreground">
                Cargá el video, elegí la cuenta y revisá el texto. No se publica nada hasta que lo confirmes.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close asChild>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Cerrar"><X aria-hidden="true" /></Button>
            </DialogPrimitive.Close>
          </header>
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
            {body}
            <PublicationHistory
              unlinked={script === null}
              history={history}
              jobs={jobs}
              notes={state.notes}
              refreshing={state.refreshing}
              accountLabelFor={labelFor}
              onReload={() => void session.loadHistory()}
              onRefresh={(jobId) => void session.refreshJob(jobId)}
            />
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
