/**
 * Sesión de publicación de un guion o sin guion mientras el panel está abierto. Es un contenedor de estado sin React
 * (se conecta con `useSyncExternalStore`) para poder probar con timers y red falsos las reglas que importan:
 *
 *  - Ninguna carga ni inicio llega a la red sin confirmación humana.
 *  - Una sola publicación a la vez: `submit` se ignora mientras hay otra en curso o pendiente de reintento.
 *  - El inicio es idempotente por `uploadId`: si es ambiguo se reintenta con el MISMO `uploadId`, nunca con una carga nueva.
 *  - Las consultas automáticas son seriales, ≥ 60 s por trabajo, solo con la pestaña visible y con tope.
 *  - `dispose()` cancela timers y peticiones; no borra el intento pendiente ni acepta respuestas tardías.
 */
import {
  PublicationAbortError,
  PublicationRequestError,
  type PublicationApi,
} from "./script-publication-client";
import {
  PUBLICATION_AUTO_REFRESH_MS,
  PUBLICATION_MANUAL_REFRESH_COOLDOWN_MS,
  PUBLICATION_MAX_AUTO_REFRESHES,
  PUBLICATION_NETWORK_LABELS,
  blockingJob,
  canManualRefresh,
  checkCaption,
  captionProblemMessage,
  checkVideoFile,
  shouldAutoRefresh,
  videoProblemMessage,
  type PublicationJob,
  type PublicationPlatform,
} from "./script-publication-model";

export type SubmitState =
  | { phase: "idle" }
  | { phase: "uploading"; step: "sign" | "upload"; reference: string | null }
  /** `uploadId` ya existe: se muestra como referencia y se reutiliza si hay que reintentar. */
  | { phase: "starting"; uploadId: string }
  /** El inicio no se pudo confirmar. Se conserva `uploadId`/cuenta/texto para reintentar sin cargar otro video. */
  | { phase: "needs_retry"; attempt: Retained; message: string }
  /** No hubo reserva: validación, carga o rechazo inicial anterior a la reserva. */
  | { phase: "failed"; message: string }
  | { phase: "accepted"; jobId: string };

export type PublicationSessionState = {
  history: { status: "loading" | "ready" | "error"; message: string | null };
  jobs: PublicationJob[];
  tiktokTransferEnabled: boolean | null;
  /** Trabajos con una consulta en curso. */
  refreshing: string[];
  /** Resultado de la última consulta por trabajo (solo cuando no trajo novedades o falló). */
  notes: Record<string, string>;
  submit: SubmitState;
};

export type SubmitRequest = {
  file: Blob;
  connectionId: string;
  platform: PublicationPlatform;
  caption: string;
  accountLabel?: string;
  /** La UI solo puede pasar `true` después de que la persona confirme; el tipo lo hace explícito. */
  confirmed: true;
};

export type SessionDeps = {
  api: PublicationApi;
  scriptId: string | null;
  pendingAttempts?: PendingPublicationAttempts;
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  isVisible?: () => boolean;
  onVisibilityChange?: (listener: () => void) => () => void;
};

type Retained = {
  uploadId: string;
  connectionId: string;
  platform: PublicationPlatform;
  caption: string;
  accountLabel: string;
  fileName: string;
  fileSize: number;
};

/** null es el ámbito sin guion, separado de todos los IDs. Nunca guarda el Blob, la URL firmada ni credenciales. */
export type PendingPublicationAttempts = Map<string | null, Retained>;

function resume(attempt: Retained, problem?: string): SubmitState {
  const network = PUBLICATION_NETWORK_LABELS[attempt.platform];
  return {
    phase: "needs_retry",
    attempt,
    message: `${problem ? `${problem} ` : ""}No sabemos si ${network} recibió el pedido. Revisá la cuenta y reintentá solo este mismo pedido para recuperar su estado. El historial no identifica por sí solo este intento.`,
  };
}

const INITIAL: PublicationSessionState = {
  history: { status: "loading", message: null },
  jobs: [],
  tiktokTransferEnabled: null,
  refreshing: [],
  notes: {},
  submit: { phase: "idle" },
};

const errorMessage = (error: unknown, fallback: string) => error instanceof PublicationRequestError ? error.message : fallback;
const isAbort = (error: unknown) => error instanceof PublicationAbortError;

export function createPublicationSession(deps: SessionDeps) {
  const { api, scriptId, pendingAttempts = new Map() as PendingPublicationAttempts } = deps;
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = deps.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const isVisible = deps.isVisible ?? (() => typeof document === "undefined" || document.visibilityState === "visible");
  const onVisibilityChange = deps.onVisibilityChange ?? ((listener) => {
    if (typeof document === "undefined") return () => undefined;
    document.addEventListener("visibilitychange", listener);
    return () => document.removeEventListener("visibilitychange", listener);
  });

  const pending = pendingAttempts.get(scriptId);
  let state: PublicationSessionState = pending ? { ...INITIAL, submit: resume(pending) } : INITIAL;
  const listeners = new Set<() => void>();
  let controller: AbortController | null = null;
  let generation = 0;
  let timer: unknown = null;
  let unsubscribeVisibility: (() => void) | null = null;
  let historyLoading = false;
  let refreshBusy = false;
  const lastAttempt = new Map<string, number>();
  const autoAttempts = new Map<string, number>();

  const getState = () => state;
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  const setState = (patch: Partial<PublicationSessionState>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };
  const setNote = (jobId: string, note: string | null) => {
    const notes = { ...state.notes };
    if (note) notes[jobId] = note;
    else delete notes[jobId];
    setState({ notes });
  };
  /** Un resultado solo vale si el panel sigue abierto y es de la misma apertura (StrictMode abre, cierra y vuelve a abrir). */
  const live = (token: number) => controller !== null && !controller.signal.aborted && token === generation;

  function mergeJobs(incoming: PublicationJob[]) {
    // Un snapshot GET puede haberse tomado antes de que se aplicara un POST.
    // La ausencia no es una baja y no hay endpoint de borrado de trabajos.
    const merged = new Map(state.jobs.map((job) => [job.id, job]));
    for (const job of incoming) {
      const previous = merged.get(job.id);
      if (previous && (previous.connectionId !== job.connectionId || previous.platform !== job.platform
        || previous.version >= job.version)) continue;
      merged.set(job.id, job);
    }
    return [...merged.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  function schedule() {
    if (timer !== null) { clearTimer(timer); timer = null; }
    if (controller === null || controller.signal.aborted || refreshBusy || !isVisible()) return;
    let next: { id: string; due: number } | null = null;
    for (const job of state.jobs) {
      if (!shouldAutoRefresh(job) || (autoAttempts.get(job.id) ?? 0) >= PUBLICATION_MAX_AUTO_REFRESHES) continue;
      const base = Math.max(Date.parse(job.updatedAt) || now(), lastAttempt.get(job.id) ?? 0);
      const due = base + PUBLICATION_AUTO_REFRESH_MS;
      if (!next || due < next.due) next = { id: job.id, due };
    }
    if (!next) return;
    const target = next;
    // Nunca menos de 1 s: si la pestaña vuelve tras mucho tiempo, se consulta una vez y luego se respeta el intervalo.
    timer = setTimer(() => { timer = null; void refreshJob(target.id, false); }, Math.max(target.due - now(), 1_000));
  }

  async function loadHistory() {
    if (controller === null || historyLoading) return;
    const token = generation;
    const signal = controller.signal;
    historyLoading = true;
    setState({ history: { status: "loading", message: null } });
    try {
      const { jobs, tiktokTransferEnabled } = await api.list(signal);
      if (!live(token)) return;
      setState({ jobs: mergeJobs(jobs), tiktokTransferEnabled, history: { status: "ready", message: null } });
    } catch (error) {
      if (!live(token) || isAbort(error)) return;
      setState({ history: { status: "error", message: errorMessage(error, "No pudimos cargar el historial.") } });
    } finally {
      if (token === generation) historyLoading = false;
      if (live(token)) schedule();
    }
  }

  async function refreshJob(jobId: string, manual: boolean) {
    if (controller === null || refreshBusy) return;
    const job = state.jobs.find((item) => item.id === jobId);
    if (!job || !canManualRefresh(job)) return;
    if (manual && now() - (lastAttempt.get(jobId) ?? 0) < PUBLICATION_MANUAL_REFRESH_COOLDOWN_MS) return;
    const token = generation;
    const signal = controller.signal;
    refreshBusy = true;
    lastAttempt.set(jobId, now());
    if (!manual) autoAttempts.set(jobId, (autoAttempts.get(jobId) ?? 0) + 1);
    setState({ refreshing: [...state.refreshing, jobId] });
    try {
      const next = await api.refresh(jobId, signal);
      if (!live(token)) return;
      const jobs = mergeJobs([next]);
      const effective = jobs.find((item) => item.id === jobId);
      // Compare with what was shown at dispatch: a concurrent GET may already have shown the change.
      const unchanged = effective?.status === job.status && effective.errorCode === job.errorCode
        && effective.remotePostId === job.remotePostId;
      setState({ jobs });
      setNote(jobId, unchanged && manual ? "Sin novedades por ahora. El proveedor se consulta como máximo una vez por minuto." : null);
    } catch (error) {
      if (!live(token) || isAbort(error)) return;
      // Una consulta fallida nunca cambia el estado conocido ni reinicia nada: solo se informa.
      setNote(jobId, `${errorMessage(error, "No pudimos actualizar el estado.")} El estado mostrado es el último conocido.`);
    } finally {
      if (token === generation) {
        refreshBusy = false;
        setState({ refreshing: state.refreshing.filter((id) => id !== jobId) });
      }
      if (live(token)) schedule();
    }
  }

  async function startPublication(attempt: Retained, replay: boolean) {
    if (controller === null) return;
    const token = generation;
    const signal = controller.signal;
    // Registrar ANTES del POST: abortar fetch al cerrar no cancela lo que ya recibió el servidor.
    pendingAttempts.set(scriptId, attempt);
    setState({ submit: { phase: "starting", uploadId: attempt.uploadId } });
    try {
      const { job } = await api.start({ connectionId: attempt.connectionId, uploadId: attempt.uploadId, caption: attempt.caption }, signal);
      if (!live(token)) return;
      if (job.connectionId !== attempt.connectionId || job.platform !== attempt.platform || job.caption !== attempt.caption) {
        throw new PublicationRequestError("ambiguous", "La respuesta no coincide con el pedido confirmado.");
      }
      pendingAttempts.delete(scriptId);
      setState({ jobs: mergeJobs([job]), submit: { phase: "accepted", jobId: job.id } });
    } catch (error) {
      if (!live(token) || isAbort(error)) return;
      // Estos rechazos ocurren antes de reservar. Un 409 también puede llegar después de reservar.
      // En un replay, ningún rechazo demuestra que el POST anterior no se reservó.
      if (!replay && error instanceof PublicationRequestError && error.kind === "definitive"
        && [400, 401, 403, 404, 429].includes(error.status ?? 0)) {
        pendingAttempts.delete(scriptId);
        setState({ submit: { phase: "failed", message: `${error.message} Corregí el problema antes de volver a confirmar.` } });
      } else {
        setState({ submit: resume(attempt, errorMessage(error, "No pudimos confirmar el inicio.")) });
        void loadHistory();
      }
    } finally {
      if (live(token)) schedule();
    }
  }

  async function submit(request: SubmitRequest) {
    if (controller === null || request.confirmed !== true) return;
    const phase = state.submit.phase;
    // Candado: una sola publicación a la vez, y con un reintento pendiente no se acepta otra carga.
    if (phase === "uploading" || phase === "starting" || pendingAttempts.has(scriptId)) return;
    const fail = (message: string) => setState({ submit: { phase: "failed", message } });

    const videoProblem = checkVideoFile({ name: (request.file as File).name ?? "video.mp4", type: request.file.type, size: request.file.size });
    if (videoProblem) return fail(videoProblemMessage(videoProblem));
    const captionProblem = checkCaption(request.caption);
    if (captionProblem) return fail(captionProblemMessage(captionProblem));
    if (state.history.status !== "ready") return fail("Todavía no pudimos cargar el historial. Actualizalo antes de publicar.");
    // Sin guion, un trabajo del historial puede ser de otro video. Solo el intento retenido arriba bloquea un nuevo envío.
    if (scriptId !== null && blockingJob(state.jobs, request.connectionId)) return fail("Esta cuenta ya tiene una publicación en curso o sin confirmar para este guion. Esperá el resultado o revisá la red social antes de publicar de nuevo.");
    if (request.platform === "tiktok" && state.tiktokTransferEnabled !== true) return fail("El envío a TikTok no está habilitado en este entorno.");

    const token = generation;
    const signal = controller.signal;
    setState({ submit: { phase: "uploading", step: "sign", reference: null } });
    let uploadId: string;
    try {
      const upload = await api.requestUpload(request.file.size, signal);
      if (!live(token)) return;
      uploadId = upload.uploadId;
      setState({ submit: { phase: "uploading", step: "upload", reference: uploadId } });
      await api.putVideo(upload.signedUrl, request.file, signal);
      if (!live(token)) return;
    } catch (error) {
      if (!live(token) || isAbort(error)) return;
      return fail(errorMessage(error, "No se pudo subir el video."));
    }
    await startPublication({
      uploadId, connectionId: request.connectionId, platform: request.platform, caption: request.caption,
      accountLabel: request.accountLabel ?? request.connectionId,
      fileName: (request.file as File).name ?? "video.mp4", fileSize: request.file.size,
    }, false);
  }

  return {
    getState,
    subscribe,
    submit,
    loadHistory,
    refreshJob: (jobId: string) => refreshJob(jobId, true),
    /** Reintenta el inicio con el mismo `uploadId`; solo existe tras un inicio sin confirmar. */
    retryStart() {
      if (state.submit.phase === "needs_retry") return startPublication(state.submit.attempt, true);
      return Promise.resolve();
    },
    /** Vuelve al formulario tras un resultado (aceptado o fallido); no toca un reintento pendiente. */
    resetSubmit() {
      if (state.submit.phase === "accepted" || state.submit.phase === "failed") setState({ submit: { phase: "idle" } });
    },
    start() {
      if (controller !== null && !controller.signal.aborted) return;
      generation += 1;
      controller = new AbortController();
      historyLoading = false;
      refreshBusy = false;
      // Un `dispose` previo pudo cortar una consulta o una subida a medias: no dejar botones trabados por eso.
      const interrupted = state.submit.phase === "uploading" || state.submit.phase === "starting";
      const saved = pendingAttempts.get(scriptId);
      setState({ refreshing: [], ...(saved ? { submit: resume(saved) } : interrupted ? { submit: { phase: "idle" } as SubmitState } : {}) });
      unsubscribeVisibility = onVisibilityChange(() => schedule());
      void loadHistory();
    },
    dispose() {
      controller?.abort();
      controller = null;
      generation += 1;
      if (timer !== null) { clearTimer(timer); timer = null; }
      unsubscribeVisibility?.();
      unsubscribeVisibility = null;
      historyLoading = false;
      refreshBusy = false;
    },
  };
}

export type PublicationSession = ReturnType<typeof createPublicationSession>;
