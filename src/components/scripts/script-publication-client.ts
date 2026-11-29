/**
 * Cliente HTTP del panel «Publicar». Sin React ni estado: cada función hace una petición, la valida y devuelve datos
 * tipados o lanza un `PublicationRequestError` que dice si el resultado es *definitivo* (no pasó nada) o *ambiguo*
 * (el servidor pudo haber actuado: no se debe asumir que falló).
 *
 * - Los bytes del video van directo a Storage con una URL firmada: sin cookies, sin Authorization, sin seguir redirecciones.
 * - La URL firmada nunca se guarda, ni se escribe en mensajes de error ni en logs: vive solo dentro de `putVideo`.
 */
import {
  PUBLICATION_VIDEO_MIME,
  parsePublicationJob,
  parsePublicationJobResponse,
  parsePublicationJobs,
  parseUploadResponse,
  type PublicationJob,
} from "./script-publication-model";

/** Tiempos conservadores: cortar antes de tiempo solo genera incertidumbre, no ahorra nada. */
export const PUBLICATION_TIMEOUTS_MS = { list: 20_000, sign: 20_000, upload: 300_000, start: 60_000, refresh: 45_000 } as const;

export type PublicationErrorKind = "definitive" | "ambiguous";

export class PublicationRequestError extends Error {
  constructor(readonly kind: PublicationErrorKind, message: string, readonly status: number | null = null) {
    super(message);
    this.name = "PublicationRequestError";
  }
}

/** La petición se canceló desde afuera (cierre del panel o cambio de guion): no es un error para mostrar. */
export class PublicationAbortError extends Error {
  constructor() {
    super("aborted");
    this.name = "PublicationAbortError";
  }
}

export type PublicationFetch = (input: string, init: RequestInit) => Promise<Response>;

export type PublicationApi = {
  list(signal: AbortSignal): Promise<{ jobs: PublicationJob[]; tiktokTransferEnabled: boolean }>;
  requestUpload(size: number, signal: AbortSignal): Promise<{ uploadId: string; signedUrl: string }>;
  putVideo(signedUrl: string, file: Blob, signal: AbortSignal): Promise<void>;
  start(input: { connectionId: string; uploadId: string; caption: string }, signal: AbortSignal): Promise<{ job: PublicationJob; created: boolean }>;
  refresh(jobId: string, signal: AbortSignal): Promise<PublicationJob>;
};

const STATUS_MESSAGES: Record<number, string> = {
  400: "Los datos de la publicación no son válidos.",
  401: "Tu sesión venció. Volvé a iniciar sesión e intentá de nuevo.",
  403: "No tenés permiso para publicar desde este espacio.",
  404: "No se encontró el guion o la publicación.",
  409: "La cuenta necesita volver a conectarse para publicar. Revisá Configuración.",
  429: "Hiciste demasiados intentos seguidos. Esperá un minuto y volvé a intentar.",
};

function serverMessage(payload: unknown, status: number, scriptId: string | null) {
  const message = typeof payload === "object" && payload !== null ? (payload as { error?: unknown }).error : undefined;
  if (typeof message === "string" && message.trim() && message.length <= 300) return message.trim();
  if (status === 404 && scriptId === null) return "No se encontró la publicación.";
  return STATUS_MESSAGES[status] ?? (status >= 500 ? "El servicio de publicación no está disponible en este momento." : "No se pudo completar la operación.");
}

/** Combina la cancelación externa con un timeout propio y avisa cuál de los dos cortó la petición. */
function withTimeout(external: AbortSignal, ms: number) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, ms);
  const onAbort = () => controller.abort();
  if (external.aborted) controller.abort();
  else external.addEventListener("abort", onAbort, { once: true });
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    done: () => { clearTimeout(timer); external.removeEventListener("abort", onAbort); },
  };
}

export function createPublicationApi(scriptId: string | null, fetcher: PublicationFetch = (input, init) => fetch(input, init)): PublicationApi {
  const base = scriptId === null ? "/api/publications" : `/api/scripts/${encodeURIComponent(scriptId)}/publications`;

  /** Petición al propio servidor. Un corte de red o un 5xx son ambiguos; un 4xx es definitivo. */
  async function call(
    path: string,
    init: { method: "GET" | "POST"; body?: unknown },
    timeoutMs: number,
    external: AbortSignal,
    networkMessage: string,
  ) {
    const timeout = withTimeout(external, timeoutMs);
    try {
      let response: Response;
      try {
        response = await fetcher(`${base}${path}`, {
          method: init.method,
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
          signal: timeout.signal,
          headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
        });
      } catch {
        if (external.aborted) throw new PublicationAbortError();
        throw new PublicationRequestError("ambiguous", timeout.timedOut() ? "El servidor tardó demasiado en responder." : networkMessage);
      }
      const payload: unknown = await response.json().catch(() => null);
      if (external.aborted) throw new PublicationAbortError();
      if (!response.ok) {
        throw new PublicationRequestError(response.status >= 500 ? "ambiguous" : "definitive", serverMessage(payload, response.status, scriptId), response.status);
      }
      return { payload, status: response.status };
    } finally {
      timeout.done();
    }
  }

  const malformed = () => new PublicationRequestError("ambiguous", "La respuesta del servidor no es válida.");

  return {
    async list(signal) {
      const { payload } = await call("", { method: "GET" }, PUBLICATION_TIMEOUTS_MS.list, signal, "No pudimos cargar el historial. Revisá tu conexión.");
      const parsed = parsePublicationJobs(payload);
      if (!parsed) throw malformed();
      return parsed;
    },

    async requestUpload(size, signal) {
      const { payload } = await call("/upload", { method: "POST", body: { size, mime: PUBLICATION_VIDEO_MIME } }, PUBLICATION_TIMEOUTS_MS.sign, signal, "No pudimos preparar la carga del video. Revisá tu conexión.");
      const parsed = parseUploadResponse(payload);
      if (!parsed) throw malformed();
      return parsed;
    },

    async putVideo(signedUrl, file, signal) {
      const timeout = withTimeout(signal, PUBLICATION_TIMEOUTS_MS.upload);
      // Si falla, no hay ningún trabajo asociado a esta carga: el llamador empieza de cero con una carga nueva.
      const failure = () => new PublicationRequestError("definitive", "No se pudo subir el video. Revisá tu conexión e intentá de nuevo.");
      try {
        let response: Response;
        try {
          response = await fetcher(signedUrl, {
            method: "PUT",
            body: file,
            headers: { "Content-Type": PUBLICATION_VIDEO_MIME },
            // Storage es un tercero: nada de cookies, ni referrer, ni redirecciones que reenvíen el video a otro lado.
            credentials: "omit",
            redirect: "error",
            referrerPolicy: "no-referrer",
            cache: "no-store",
            mode: "cors",
            signal: timeout.signal,
          });
        } catch {
          if (signal.aborted) throw new PublicationAbortError();
          throw failure();
        }
        void response.body?.cancel().catch(() => undefined);
        if (signal.aborted) throw new PublicationAbortError();
        if (!response.ok) throw failure();
      } finally {
        timeout.done();
      }
    },

    async start({ connectionId, uploadId, caption }, signal) {
      const { payload, status } = await call("", { method: "POST", body: { connectionId, uploadId, caption, confirmed: true } }, PUBLICATION_TIMEOUTS_MS.start, signal, "No pudimos confirmar si se inició la publicación.");
      const job = parsePublicationJobResponse(payload);
      // 2xx sin un trabajo legible: el servidor pudo haberlo creado, así que es ambiguo y no definitivo.
      if (!job) throw malformed();
      return { job, created: status === 202 };
    },

    async refresh(jobId, signal) {
      const { payload } = await call(`/${encodeURIComponent(jobId)}/refresh`, { method: "POST" }, PUBLICATION_TIMEOUTS_MS.refresh, signal, "No pudimos actualizar el estado. Revisá tu conexión.");
      const job = parsePublicationJob((payload as { job?: unknown } | null)?.job);
      if (!job || job.id !== jobId) throw malformed();
      return job;
    },
  };
}
