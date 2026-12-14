"use client";

import {
  AudioLines,
  ExternalLink,
  LoaderCircle,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

export const TAB_AUDIO_MIME_TYPE = "audio/webm;codecs=opus";
export const TAB_AUDIO_BITS_PER_SECOND = 48_000;
export const MAX_TAB_AUDIO_BYTES = 4_000_000;
export const MIN_TAB_AUDIO_DURATION_MS = 1_000;
export const MAX_TAB_AUDIO_DURATION_MS = 9 * 60_000;

const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const RECORDER_TIMESLICE_MS = 1_000;
const CLOCK_INTERVAL_MS = 250;
const UNSUPPORTED_MESSAGE =
  "Este navegador no puede grabar audio WebM/Opus de una pestaña. Usá Chrome o Edge de escritorio.";
const SAFE_SEND_ERROR =
  "No se pudo enviar el audio. La grabación sigue disponible para reintentar o descartar.";

export type YouTubeTabCaptureProps = {
  videoId: string;
  onSubmit: (audio: Blob) => Promise<boolean>;
  disabled: boolean;
};

type CapturePhase = "idle" | "requesting" | "recording" | "review" | "submitting";
type StopReason = "manual" | "time" | "size" | "ended" | "error";
type Compatibility = "checking" | "supported" | "unsupported";
type Preview = { url: string; size: number; durationMs: number };

type TabAudioStreamFailureCode =
  | "denied"
  | "unsupported"
  | "not-tab"
  | "no-audio"
  | "error";

export type TabAudioStreamResult =
  | { ok: true; stream: MediaStream }
  | { ok: false; code: TabAudioStreamFailureCode; message: string };

export type TabAudioRecorderConstructor = {
  new (stream: MediaStream, options?: MediaRecorderOptions): MediaRecorder;
  isTypeSupported?: (mimeType: string) => boolean;
};

export function normalizeYouTubeVideoId(videoId: string) {
  const normalized = videoId.trim();
  return YOUTUBE_VIDEO_ID_PATTERN.test(normalized) ? normalized : null;
}

export function getYouTubeWatchUrl(videoId: string) {
  const normalized = normalizeYouTubeVideoId(videoId);
  return normalized ? `https://www.youtube.com/watch?v=${normalized}` : null;
}

export function formatCaptureTime(durationMs: number) {
  const totalSeconds = Math.max(
    0,
    Math.min(Math.floor(durationMs / 1_000), MAX_TAB_AUDIO_DURATION_MS / 1_000),
  );
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatAudioSize(bytes: number) {
  if (bytes < 1_000) return `${Math.max(0, bytes)} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(1)} kB`;
  return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

export function getTabAudioStopReason(
  bytes: number,
  elapsedMs: number,
): "size" | "time" | null {
  if (bytes > MAX_TAB_AUDIO_BYTES) return "size";
  if (elapsedMs >= MAX_TAB_AUDIO_DURATION_MS) return "time";
  return null;
}

export function validateTabAudio(blob: Blob, durationMs: number) {
  if (blob.size <= 0) {
    return { ok: false as const, message: "No se grabó audio. Intentá nuevamente." };
  }
  if (blob.size > MAX_TAB_AUDIO_BYTES) {
    return {
      ok: false as const,
      message:
        "La grabación supera el límite de 4 MB y no se puede enviar. Grabá un tramo más corto.",
    };
  }
  if (!blob.type.toLowerCase().startsWith("audio/webm")) {
    return {
      ok: false as const,
      message:
        "El formato grabado no es WebM de audio. Usá Chrome o Edge de escritorio.",
    };
  }
  if (durationMs < MIN_TAB_AUDIO_DURATION_MS) {
    return {
      ok: false as const,
      message:
        "La grabación dura menos de 1 segundo. Grabá al menos un tramo breve del video.",
    };
  }
  if (durationMs > MAX_TAB_AUDIO_DURATION_MS) {
    return {
      ok: false as const,
      message: "La grabación supera los 9 minutos. Grabá un tramo más corto.",
    };
  }
  return { ok: true as const };
}

function isErrorNamed(error: unknown, name: string) {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === name
  );
}

function stopMediaStream(stream: MediaStream | null) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // The browser may already have ended the track.
    }
  }
}

function clearCaptureTimers(
  clockRef: { current: ReturnType<typeof setInterval> | null },
  limitRef: { current: ReturnType<typeof setTimeout> | null },
) {
  if (clockRef.current !== null) {
    clearInterval(clockRef.current);
    clockRef.current = null;
  }
  if (limitRef.current !== null) {
    clearTimeout(limitRef.current);
    limitRef.current = null;
  }
}

const subscribeToCompatibility = () => () => {};

function getCompatibilitySnapshot(): Compatibility {
  return isTabAudioCaptureSupported() ? "supported" : "unsupported";
}

function getCompatibilityServerSnapshot(): Compatibility {
  return "checking";
}

export function isTabAudioCaptureSupported({
  mediaDevices,
  RecorderCtor,
}: {
  mediaDevices?: Pick<MediaDevices, "getDisplayMedia"> | null;
  RecorderCtor?: TabAudioRecorderConstructor | null;
} = {}) {
  const devices =
    mediaDevices === undefined
      ? typeof navigator === "undefined"
        ? undefined
        : navigator.mediaDevices
      : mediaDevices;
  const recorder =
    RecorderCtor === undefined
      ? typeof globalThis.MediaRecorder === "undefined"
        ? undefined
        : globalThis.MediaRecorder
      : RecorderCtor;

  try {
    return Boolean(
      devices &&
        typeof devices.getDisplayMedia === "function" &&
        recorder?.isTypeSupported?.(TAB_AUDIO_MIME_TYPE),
    );
  } catch {
    return false;
  }
}

export async function requestTabAudioStream(
  mediaDevices: Pick<MediaDevices, "getDisplayMedia">,
  createAudioOnlyStream: (tracks: MediaStreamTrack[]) => MediaStream = (tracks) =>
    new MediaStream(tracks),
): Promise<TabAudioStreamResult> {
  if (typeof mediaDevices?.getDisplayMedia !== "function") {
    return { ok: false, code: "unsupported", message: UNSUPPORTED_MESSAGE };
  }

  let stream: MediaStream | null = null;
  try {
    stream = await mediaDevices.getDisplayMedia({
      video: true,
      audio: true,
      selfBrowserSurface: "exclude",
      surfaceSwitching: "exclude",
      systemAudio: "exclude",
      monitorTypeSurfaces: "exclude",
    } as unknown as DisplayMediaStreamOptions);

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      stopMediaStream(stream);
      stream = null;
      return {
        ok: false,
        code: "no-audio",
        message:
          "No se compartió el audio. Volvé a intentar, elegí la pestaña de YouTube y activá «Compartir audio de la pestaña».",
      };
    }

    const videoTrack = stream.getVideoTracks()[0];
    const displaySurface = videoTrack?.getSettings?.().displaySurface;
    if (!videoTrack || displaySurface !== "browser") {
      stopMediaStream(stream);
      stream = null;
      return {
        ok: false,
        code: "not-tab",
        message:
          "Solo se puede grabar una pestaña. No se aceptan ventanas ni la pantalla completa.",
      };
    }

    const audioOnlyStream = createAudioOnlyStream(audioTracks);
    // Video is never recorded or sent. Stop it before the recorder starts.
    videoTrack.stop();
    stream = null;
    return { ok: true, stream: audioOnlyStream };
  } catch (error) {
    stopMediaStream(stream);
    if (isErrorNamed(error, "NotAllowedError")) {
      return {
        ok: false,
        code: "denied",
        message:
          "No se compartió ninguna pestaña. Elegí la pestaña de YouTube y activá «Compartir audio de la pestaña».",
      };
    }
    if (
      isErrorNamed(error, "NotSupportedError") ||
      isErrorNamed(error, "TypeError")
    ) {
      return { ok: false, code: "unsupported", message: UNSUPPORTED_MESSAGE };
    }
    return {
      ok: false,
      code: "error",
      message:
        "No se pudo acceder al audio de la pestaña. Cerrá el selector e intentá de nuevo.",
    };
  }
}

export function createTabAudioRecorder(
  stream: MediaStream,
  RecorderCtor: TabAudioRecorderConstructor | undefined = typeof globalThis
    .MediaRecorder === "undefined"
    ? undefined
    : globalThis.MediaRecorder,
): MediaRecorder {
  if (stream.getVideoTracks().length > 0) {
    throw new Error("La grabación es solo de audio: no se puede incluir video.");
  }
  if (
    !RecorderCtor ||
    typeof RecorderCtor.isTypeSupported !== "function" ||
    !RecorderCtor.isTypeSupported(TAB_AUDIO_MIME_TYPE)
  ) {
    throw new Error(UNSUPPORTED_MESSAGE);
  }
  return new RecorderCtor(stream, {
    mimeType: TAB_AUDIO_MIME_TYPE,
    audioBitsPerSecond: TAB_AUDIO_BITS_PER_SECOND,
  });
}

export function YouTubeTabCapture({
  videoId,
  onSubmit,
  disabled,
}: YouTubeTabCaptureProps) {
  const watchUrl = getYouTubeWatchUrl(videoId);
  const compatibility = useSyncExternalStore(
    subscribeToCompatibility,
    getCompatibilitySnapshot,
    getCompatibilityServerSnapshot,
  );
  const [phase, setPhase] = useState<CapturePhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const mountedRef = useRef(true);
  const attemptRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const bytesRef = useRef(0);
  const clockTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const limitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const blobRef = useRef<Blob | null>(null);
  const startedAtRef = useRef(0);
  const endedHandlerRef = useRef<(() => void) | null>(null);
  const startingRef = useRef(false);
  const sendingRef = useRef(false);
  const stopReasonRef = useRef<StopReason>("manual");

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Invalidate pending getDisplayMedia() calls; their streams are stopped
      // when the promise settles in startCapture().
      attemptRef.current += 1;
      clearCaptureTimers(clockTimerRef, limitTimerRef);

      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        try {
          if (recorder.state !== "inactive") recorder.stop();
        } catch {
          // The browser already stopped the recorder.
        }
      }

      const stream = streamRef.current;
      streamRef.current = null;
      if (stream) {
        const handler = endedHandlerRef.current;
        if (handler) {
          for (const track of stream.getAudioTracks()) {
            track.removeEventListener("ended", handler);
          }
        }
        stopMediaStream(stream);
      }
      endedHandlerRef.current = null;
      chunksRef.current = [];
      bytesRef.current = 0;

      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
      blobRef.current = null;
    };
  }, []);

  function clearTimers() {
    clearCaptureTimers(clockTimerRef, limitTimerRef);
  }

  function clearPreview() {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    blobRef.current = null;
    setPreview(null);
  }

  function detachAudioEnded(stream: MediaStream | null) {
    const handler = endedHandlerRef.current;
    if (!stream || !handler) return;
    for (const track of stream.getAudioTracks()) {
      track.removeEventListener("ended", handler);
    }
    endedHandlerRef.current = null;
  }

  function handleRecorderStop() {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    clearTimers();

    const stream = streamRef.current;
    streamRef.current = null;
    detachAudioEnded(stream);
    stopMediaStream(stream);

    const chunks = chunksRef.current;
    const bytes = bytesRef.current;
    chunksRef.current = [];
    bytesRef.current = 0;

    if (!mountedRef.current) return;

    const reason = stopReasonRef.current;
    const rawElapsed = startedAtRef.current
      ? Date.now() - startedAtRef.current
      : 0;
    startedAtRef.current = 0;
    const durationMs = Math.max(
      0,
      Math.min(rawElapsed, MAX_TAB_AUDIO_DURATION_MS),
    );
    setElapsedMs(durationMs);

    if (reason === "error") {
      setPhase("idle");
      setError(
        "La grabación se interrumpió por un error del navegador. Intentá nuevamente.",
      );
      return;
    }
    if (reason === "size" || bytes > MAX_TAB_AUDIO_BYTES) {
      setPhase("idle");
      setError(
        "La grabación superó el límite de 4 MB y se descartó. Grabá un tramo más corto.",
      );
      return;
    }
    if (chunks.length === 0) {
      setPhase("idle");
      setError(
        "No se grabó audio. Revisá que hayas compartido el audio de la pestaña.",
      );
      return;
    }

    const blob = new Blob(chunks, {
      type: recorder?.mimeType || TAB_AUDIO_MIME_TYPE,
    });
    const validation = validateTabAudio(blob, durationMs);
    if (!validation.ok) {
      setPhase("idle");
      setError(validation.message);
      return;
    }

    let url: string;
    try {
      url = URL.createObjectURL(blob);
    } catch {
      setPhase("idle");
      setError(
        "No se pudo preparar la preescucha de la grabación. Intentá nuevamente.",
      );
      return;
    }
    previewUrlRef.current = url;
    blobRef.current = blob;
    setPreview({ url, size: blob.size, durationMs });
    setPhase("review");
    if (reason === "time") {
      setNotice(
        "Se alcanzó el máximo de 9 minutos. Revisá la preescucha y enviá solo si está completo.",
      );
    } else if (reason === "ended") {
      setNotice(
        "La pestaña dejó de compartir audio. Revisá la preescucha antes de enviarla.",
      );
    } else {
      setNotice(null);
    }
  }

  function startRecorder(stream: MediaStream) {
    let recorder: MediaRecorder;
    try {
      recorder = createTabAudioRecorder(stream);
    } catch (cause) {
      detachAudioEnded(stream);
      stopMediaStream(stream);
      streamRef.current = null;
      setPhase("idle");
      setError(cause instanceof Error ? cause.message : UNSUPPORTED_MESSAGE);
      return;
    }

    recorderRef.current = recorder;
    chunksRef.current = [];
    bytesRef.current = 0;
    stopReasonRef.current = "manual";

    recorder.ondataavailable = (event) => {
      if (!mountedRef.current || !event.data || event.data.size === 0) return;
      chunksRef.current.push(event.data);
      bytesRef.current += event.data.size;
      const elapsed = startedAtRef.current
        ? Date.now() - startedAtRef.current
        : 0;
      const stopReason = getTabAudioStopReason(bytesRef.current, elapsed);
      if (stopReason) stopRecording(stopReason);
    };
    recorder.onerror = () => {
      stopReasonRef.current = "error";
      clearTimers();
      try {
        if (recorder.state !== "inactive") recorder.stop();
        else handleRecorderStop();
      } catch {
        handleRecorderStop();
      }
    };
    recorder.onstop = handleRecorderStop;

    try {
      recorder.start(RECORDER_TIMESLICE_MS);
    } catch {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      recorderRef.current = null;
      detachAudioEnded(stream);
      stopMediaStream(stream);
      streamRef.current = null;
      setPhase("idle");
      setError(UNSUPPORTED_MESSAGE);
      return;
    }

    startedAtRef.current = Date.now();
    setElapsedMs(0);
    setNotice(null);
    setError(null);
    setPhase("recording");

    // Background tabs throttle timers, so the recorder chunks also check the
    // elapsed time and the byte cap. The timer remains a foreground fallback.
    clockTimerRef.current = setInterval(() => {
      if (!mountedRef.current || !startedAtRef.current) return;
      const elapsed = Date.now() - startedAtRef.current;
      const stopReason = getTabAudioStopReason(bytesRef.current, elapsed);
      if (stopReason) {
        stopRecording(stopReason);
        return;
      }
      setElapsedMs(Math.min(elapsed, MAX_TAB_AUDIO_DURATION_MS));
    }, CLOCK_INTERVAL_MS);
    limitTimerRef.current = setTimeout(
      () => stopRecording("time"),
      MAX_TAB_AUDIO_DURATION_MS,
    );
  }

  function stopRecording(reason: StopReason) {
    stopReasonRef.current = reason;
    clearTimers();
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    try {
      recorder.stop();
    } catch {
      recorderRef.current = null;
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      stopReasonRef.current = "error";
      handleRecorderStop();
    }
  }

  function cancelCapture() {
    const wasRequesting = phase === "requesting";
    attemptRef.current += 1;
    startingRef.current = false;
    clearTimers();

    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      try {
        if (recorder.state !== "inactive") recorder.stop();
      } catch {
        // The browser already stopped the recorder.
      }
    }

    const stream = streamRef.current;
    streamRef.current = null;
    detachAudioEnded(stream);
    stopMediaStream(stream);
    chunksRef.current = [];
    bytesRef.current = 0;
    startedAtRef.current = 0;
    clearPreview();
    setElapsedMs(0);
    setPhase("idle");
    setError(null);
    setNotice(
      wasRequesting
        ? "Se canceló la captura. Si el navegador todavía muestra el selector, cerralo."
        : "Grabación descartada. No se envió nada.",
    );
  }

  function discardReview() {
    clearPreview();
    setElapsedMs(0);
    setPhase("idle");
    setError(null);
    setNotice("Grabación descartada. No se envió nada.");
  }

  async function startCapture() {
    if (disabled || startingRef.current || phase !== "idle" || !watchUrl) return;
    if (!isTabAudioCaptureSupported()) {
      setError(UNSUPPORTED_MESSAGE);
      return;
    }
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.getDisplayMedia) {
      setError(UNSUPPORTED_MESSAGE);
      return;
    }

    startingRef.current = true;
    const attempt = ++attemptRef.current;
    stopReasonRef.current = "manual";
    setError(null);
    setNotice(null);
    setPhase("requesting");

    let result: TabAudioStreamResult;
    try {
      result = await requestTabAudioStream(mediaDevices);
    } catch {
      result = {
        ok: false,
        code: "error",
        message:
          "No se pudo acceder al audio de la pestaña. Cerrá el selector e intentá de nuevo.",
      };
    }
    if (attempt === attemptRef.current) startingRef.current = false;

    if (!mountedRef.current || attempt !== attemptRef.current) {
      if (result.ok) stopMediaStream(result.stream);
      return;
    }
    if (!result.ok) {
      setPhase("idle");
      setError(result.message);
      return;
    }

    const stream = result.stream;
    streamRef.current = stream;
    const onEnded = () => {
      if (!mountedRef.current || attempt !== attemptRef.current) return;
      stopRecording("ended");
    };
    endedHandlerRef.current = onEnded;
    for (const track of stream.getAudioTracks()) {
      track.addEventListener("ended", onEnded);
    }
    startRecorder(stream);
  }

  async function sendRecording() {
    const blob = blobRef.current;
    if (!blob || disabled || sendingRef.current || phase !== "review") return;
    const validation = validateTabAudio(blob, preview?.durationMs ?? 0);
    if (!validation.ok) {
      setError(validation.message);
      return;
    }

    sendingRef.current = true;
    setPhase("submitting");
    setError(null);
    setNotice(null);

    let accepted = false;
    try {
      accepted = await onSubmit(blob);
    } catch {
      accepted = false;
    } finally {
      sendingRef.current = false;
    }

    if (!mountedRef.current) return;
    if (accepted) {
      clearPreview();
      setElapsedMs(0);
      setPhase("idle");
      setNotice("Audio enviado. La transcripción se está procesando.");
    } else {
      setPhase("review");
      setError(SAFE_SEND_ERROR);
      setNotice(null);
    }
  }

  if (!watchUrl) {
    return (
      <div
        role="alert"
        className="mt-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-3 text-label text-destructive"
      >
        No pudimos validar el identificador del video de YouTube. La grabación
        de audio no está disponible.
      </div>
    );
  }

  const previewVisible = phase === "review" || phase === "submitting";

  return (
    <section
      aria-label="Grabar audio de la pestaña de YouTube"
      className="mt-3 space-y-3 rounded-2xl border border-border bg-muted/30 p-3 text-left"
    >
      <div className="flex flex-wrap items-start gap-2">
        <AudioLines
          aria-hidden="true"
          className="mt-0.5 size-4 text-muted-foreground"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-label font-medium">Grabar audio de YouTube</p>
          <p className="text-caption text-muted-foreground">
            Para videos sin subtítulos disponibles. Se graba solo el audio de la
            pestaña, nunca el micrófono ni el video.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm">
          <a
            href={watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
          >
            <ExternalLink data-icon="inline-start" aria-hidden="true" />
            Abrir video en YouTube
          </a>
        </Button>
        {phase === "idle" ? (
          <Button
            type="button"
            size="sm"
            disabled={disabled || compatibility === "unsupported"}
            onClick={startCapture}
          >
            <AudioLines data-icon="inline-start" aria-hidden="true" />
            Compartir pestaña y grabar audio
          </Button>
        ) : null}
      </div>

      <ol className="list-decimal space-y-1 pl-5 text-caption text-muted-foreground">
        <li>
          Abrí el video en otra pestaña y pausalo en 0:00, después de los
          anuncios.
        </li>
        <li>
          Iniciá la captura, elegí la pestaña de YouTube y activá «Compartir
          audio de la pestaña».
        </li>
        <li>
          Reproducí el video. Al terminar, volvé a esta pestaña y presioná
          «Detener».
        </li>
      </ol>

      {compatibility === "unsupported" ? (
        <p role="alert" className="text-caption text-destructive">
          {UNSUPPORTED_MESSAGE}
        </p>
      ) : null}

      {phase === "requesting" ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background/60 p-2">
          <LoaderCircle
            className="size-4 animate-spin text-muted-foreground"
            aria-hidden="true"
          />
          <span className="text-label">Esperando a que elijas la pestaña…</span>
          <Button type="button" size="sm" variant="ghost" onClick={cancelCapture}>
            Cancelar
          </Button>
        </div>
      ) : null}

      {phase === "recording" ? (
        <div className="space-y-2 rounded-xl border border-border bg-background/60 p-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-label font-medium tabular-nums">
              <span
                className="size-2 animate-pulse rounded-full bg-red-500"
                aria-hidden="true"
              />
              Grabando {formatCaptureTime(elapsedMs)} / 9:00
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => stopRecording("manual")}
            >
              <Square data-icon="inline-start" aria-hidden="true" />
              Detener
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={cancelCapture}
            >
              <Trash2 data-icon="inline-start" aria-hidden="true" />
              Descartar
            </Button>
          </div>
          <p className="text-caption text-muted-foreground">
            Reproducí el video en la otra pestaña. El audio se graba localmente y
            no se envía nada hasta que lo confirmes.
          </p>
        </div>
      ) : null}

      {previewVisible && preview ? (
        <div className="space-y-2 rounded-xl border border-border bg-background/60 p-2">
          <p className="text-label font-medium">Preescuchá antes de enviar</p>
          <audio
            controls
            src={preview.url}
            preload="metadata"
            className="w-full"
            aria-label="Preescucha de la grabación de audio"
          >
            Tu navegador no puede reproducir esta preescucha.
          </audio>
          <p className="text-caption text-muted-foreground">
            {formatCaptureTime(preview.durationMs)} ·{" "}
            {formatAudioSize(preview.size)} · audio WebM/Opus. No se envió nada
            todavía.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={disabled || phase === "submitting"}
              onClick={sendRecording}
            >
              {phase === "submitting" ? (
                <LoaderCircle
                  data-icon="inline-start"
                  className="animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Upload data-icon="inline-start" aria-hidden="true" />
              )}
              {phase === "submitting"
                ? "Enviando..."
                : "Enviar a transcripción"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={phase === "submitting"}
              onClick={discardReview}
            >
              <Trash2 data-icon="inline-start" aria-hidden="true" />
              Descartar
            </Button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-caption text-muted-foreground">
          {notice}
        </p>
      ) : null}

      <div className="space-y-1 border-t border-border pt-2">
        <p className="flex items-start gap-1.5 text-caption text-muted-foreground">
          <ShieldCheck
            className="mt-0.5 size-3.5 shrink-0"
            aria-hidden="true"
          />
          <span>
            <strong className="font-medium">Privacidad:</strong> se graba solo el
            audio de la pestaña elegida, nunca el micrófono ni el video. El audio
            permanece en tu equipo hasta que lo envíes explícitamente a
            Whisper/OpenRouter para transcribirlo.
          </span>
        </p>
        <p className="text-caption text-muted-foreground">
          <strong className="font-medium">Compatibilidad:</strong> Chrome o Edge
          de escritorio con «Compartir audio de la pestaña». Firefox y Safari
          pueden no ofrecer audio de pestaña.
        </p>
        <p className="text-caption text-muted-foreground">
          Máximo 4 MB o 9 minutos. La grabación se detiene automáticamente y
          nunca se envía un audio parcial sin tu confirmación.
        </p>
      </div>
    </section>
  );
}