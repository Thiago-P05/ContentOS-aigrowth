/**
 * Modelo puro (sin React ni red) del panel «Publicar» de Guiones.
 *
 * Todo lo que decide qué se puede enviar, a qué cuenta y cómo se explica el resultado vive acá para poder
 * probarlo sin navegador. Es seguro para el cliente: no importa `@/lib/oauth` ni nada con secretos; el único
 * módulo compartido con el backend es `@/lib/social-publishing/types` (constantes y tipos, sin `server-only`).
 */
import {
  PUBLICATION_MAX_CAPTION_CHARACTERS,
  PUBLICATION_MAX_VIDEO_BYTES,
  type PublicationPlatform,
  type PublishJobStatus,
} from "@/lib/social-publishing/types";
import type { PlatformConnection } from "@/lib/types";

export { PUBLICATION_MAX_CAPTION_CHARACTERS, PUBLICATION_MAX_VIDEO_BYTES };
export type { PublicationPlatform, PublishJobStatus };

export const PUBLICATION_VIDEO_MIME = "video/mp4";
/** Destino de «falta el permiso»: Configuración histórica, donde se autoriza la publicación por cuenta. */
export const PUBLICATION_SETTINGS_HREF = "/account";
/** El servidor responde sin consultar al proveedor si el trabajo cambió hace menos de 60 s; el margen evita pedirlo antes. */
export const PUBLICATION_AUTO_REFRESH_MS = 62_000;
/** Tope de consultas automáticas por trabajo en una misma apertura del panel (≈40 min); después queda el botón manual. */
export const PUBLICATION_MAX_AUTO_REFRESHES = 40;
/** Separación mínima entre dos consultas manuales del mismo trabajo. */
export const PUBLICATION_MANUAL_REFRESH_COOLDOWN_MS = 5_000;

/**
 * Scopes reales del contrato OAuth (`hasPublishingScope` en `src/lib/oauth.ts`). Se repiten acá porque ese módulo
 * no se puede importar desde el navegador; `script-publication-model.test.ts` verifica que sigan siendo idénticos.
 */
export const PUBLICATION_SCOPES = {
  instagram: "instagram_business_content_publish",
  tiktok: "video.upload",
} as const satisfies Record<PublicationPlatform, string>;

export const PUBLICATION_NETWORK_LABELS: Record<PublicationPlatform, string> = { instagram: "Instagram", tiktok: "TikTok" };

const JOB_STATUSES: readonly PublishJobStatus[] = ["starting", "processing", "publishing", "sent_to_tiktok", "published", "failed", "uncertain"];
const PLATFORMS: readonly PublicationPlatform[] = ["instagram", "tiktok"];

export type PublicationJob = {
  id: string;
  connectionId: string;
  platform: PublicationPlatform;
  caption: string;
  status: PublishJobStatus;
  remotePostId: string | null;
  errorCode: string | null;
  updatedAt: string;
  createdAt: string;
  version: number;
};

export function hasPublicationScope(platform: string, scopes: readonly string[]) {
  return platform === "instagram" || platform === "tiktok" ? scopes.includes(PUBLICATION_SCOPES[platform]) : false;
}

// ---------------------------------------------------------------------------------------------------------------
// Respuestas del servidor: se validan antes de usarlas; ante cualquier duda se descarta (falla cerrado).
// ---------------------------------------------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const nullableString = (value: unknown): value is string | null => value === null || typeof value === "string";
const validDate = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));

export function parsePublicationJob(value: unknown): PublicationJob | null {
  const record = asRecord(value);
  if (!record) return null;
  const { id, connectionId, platform, caption, status, remotePostId, errorCode, updatedAt, createdAt, version } = record;
  if (!nonEmpty(id) || !nonEmpty(connectionId) || typeof caption !== "string" || !validDate(updatedAt) || !validDate(createdAt)) return null;
  if (!PLATFORMS.includes(platform as PublicationPlatform) || !JOB_STATUSES.includes(status as PublishJobStatus)) return null;
  if (!nullableString(remotePostId) || !nullableString(errorCode)) return null;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) return null;
  return {
    id, connectionId, caption, remotePostId, errorCode, updatedAt, createdAt, version,
    platform: platform as PublicationPlatform,
    status: status as PublishJobStatus,
  };
}

export function parsePublicationJobs(value: unknown): { jobs: PublicationJob[]; tiktokTransferEnabled: boolean } | null {
  const record = asRecord(value);
  if (!record || !Array.isArray(record.jobs) || typeof record.tiktokTransferEnabled !== "boolean") return null;
  const jobs: PublicationJob[] = [];
  for (const item of record.jobs) {
    const job = parsePublicationJob(item);
    if (!job) return null;
    jobs.push(job);
  }
  // Más reciente primero, sin depender del orden con que respondió el servidor.
  jobs.sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  return { jobs, tiktokTransferEnabled: record.tiktokTransferEnabled };
}

export function parsePublicationJobResponse(value: unknown): PublicationJob | null {
  return parsePublicationJob(asRecord(value)?.job);
}

const UPLOAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** La URL firmada solo se acepta si es https (o http a localhost en desarrollo) y sin credenciales embebidas. */
export function isSafeSignedUploadUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    return (url.protocol === "https:" || (url.protocol === "http:" && loopback)) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function parseUploadResponse(value: unknown): { uploadId: string; signedUrl: string } | null {
  const record = asRecord(value);
  if (!record || typeof record.uploadId !== "string" || !UPLOAD_ID.test(record.uploadId) || !isSafeSignedUploadUrl(record.signedUrl)) return null;
  return { uploadId: record.uploadId.toLowerCase(), signedUrl: record.signedUrl };
}

// ---------------------------------------------------------------------------------------------------------------
// Video y texto
// ---------------------------------------------------------------------------------------------------------------

export type VideoProblem = "empty" | "too_large" | "not_mp4";

export function checkVideoFile(file: { name: string; type: string; size: number }): VideoProblem | null {
  if (!Number.isFinite(file.size) || file.size <= 0) return "empty";
  if (file.size > PUBLICATION_MAX_VIDEO_BYTES) return "too_large";
  if (file.type !== PUBLICATION_VIDEO_MIME && !(file.type === "" && /\.mp4$/i.test(file.name))) return "not_mp4";
  return null;
}

/** Un MP4 empieza con una caja `ftyp`: `[tamaño:4]['ftyp']…`. */
export function hasMp4Signature(bytes: Uint8Array) {
  return bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
}

export function videoProblemMessage(problem: VideoProblem) {
  switch (problem) {
    case "empty":
      return "El archivo está vacío. Elegí otro video MP4.";
    case "too_large":
      return "El video pesa más de 50 MB. Comprimilo o elegí uno más corto.";
    case "not_mp4":
      return "El archivo no es un MP4 válido. Elegí un video en formato MP4.";
  }
}

export function formatVideoSize(bytes: number) {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toLocaleString("es-AR", { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("es-AR")} KB`;
}

/** El servidor cuenta puntos de código (no unidades UTF-16): un emoji vale 1. */
export function countCaptionCharacters(caption: string) {
  return Array.from(caption).length;
}

export type CaptionProblem = "too_long" | "invalid_characters";

export function checkCaption(caption: string): CaptionProblem | null {
  if (countCaptionCharacters(caption) > PUBLICATION_MAX_CAPTION_CHARACTERS) return "too_long";
  if (caption.includes("\0") || /[\uD800-\uDFFF]/u.test(caption)) return "invalid_characters";
  return null;
}

export function captionProblemMessage(problem: CaptionProblem) {
  return problem === "too_long"
    ? `El texto supera los ${PUBLICATION_MAX_CAPTION_CHARACTERS.toLocaleString("es-AR")} caracteres.`
    : "El texto tiene caracteres que no se pueden publicar. Revisalo y volvé a intentar.";
}

// ---------------------------------------------------------------------------------------------------------------
// Cuentas
// ---------------------------------------------------------------------------------------------------------------

export type PublicationAccountSource = Pick<PlatformConnection, "id" | "platform" | "accountUsername" | "displayName" | "status" | "scopes">;

/** Por qué no se puede enviar a esa cuenta. `missing_scope` = permiso de la cuenta; `transfer_*` = configuración del servidor. */
export type PublicationBlock = "missing_scope" | "transfer_disabled" | "transfer_unknown";

export type PublicationAccount = {
  id: string;
  platform: PublicationPlatform;
  /** `@usuario` cuando existe; si no, el nombre visible. */
  label: string;
  isTarget: boolean;
  block: PublicationBlock | null;
};

export function accountLabel(account: Pick<PublicationAccountSource, "platform" | "accountUsername" | "displayName">) {
  const username = account.accountUsername?.trim().replace(/^@+/, "");
  if (username) return `@${username}`;
  return account.displayName?.trim() || `Cuenta de ${account.platform === "tiktok" ? "TikTok" : "Instagram"}`;
}

/**
 * Cuentas activas de Instagram y TikTok. Las que no pueden enviar se conservan (con su motivo) para poder explicarlo y
 * para que TikTok siga ofreciendo el camino manual. `tiktokTransferEnabled === null` = todavía sin verificar: falla cerrado.
 */
export function listPublicationAccounts(
  connections: readonly PublicationAccountSource[],
  options: { tiktokTransferEnabled: boolean | null; targetConnectionIds?: readonly string[] },
): PublicationAccount[] {
  const targets = new Set(options.targetConnectionIds ?? []);
  return connections
    .filter((connection): connection is PublicationAccountSource & { platform: PublicationPlatform } =>
      connection.status === "active" && PLATFORMS.includes(connection.platform as PublicationPlatform))
    .map((connection): PublicationAccount => {
      let block: PublicationBlock | null = null;
      if (!hasPublicationScope(connection.platform, connection.scopes)) block = "missing_scope";
      else if (connection.platform === "tiktok") {
        block = options.tiktokTransferEnabled === true ? null : options.tiktokTransferEnabled === false ? "transfer_disabled" : "transfer_unknown";
      }
      return { id: connection.id, platform: connection.platform, label: accountLabel(connection), isTarget: targets.has(connection.id), block };
    })
    .sort((left, right) => Number(right.isTarget) - Number(left.isTarget) || left.platform.localeCompare(right.platform) || left.label.localeCompare(right.label, "es"));
}

export function accountBlockMessage(account: Pick<PublicationAccount, "platform" | "block">, historyFailed = false) {
  switch (account.block) {
    case "missing_scope":
      return account.platform === "instagram"
        ? "Esta cuenta todavía no autorizó la publicación de Reels."
        : "Esta cuenta todavía no autorizó el envío de videos a TikTok.";
    case "transfer_disabled":
      return "El envío a TikTok no está habilitado en este entorno. Todavía podés descargar el video y subirlo desde la app de TikTok.";
    case "transfer_unknown":
      return historyFailed
        ? "No pudimos verificar si el envío a TikTok está habilitado. Actualizá el historial para reintentar."
        : "Verificando si el envío a TikTok está habilitado…";
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Trabajos
// ---------------------------------------------------------------------------------------------------------------

/** Estados que todavía avanzan solos en el proveedor y justifican consultar cada ~60 s mientras el panel está visible. */
export function shouldAutoRefresh(job: Pick<PublicationJob, "status">) {
  return job.status === "starting" || job.status === "processing" || job.status === "publishing";
}

/** `published` y `failed` son definitivos: el servidor ya no consulta nada. */
export function canManualRefresh(job: Pick<PublicationJob, "status">) {
  return job.status !== "published" && job.status !== "failed";
}

/** Un trabajo que bloquea publicar de nuevo en la misma cuenta: en curso o con resultado sin confirmar. */
export function blockingJob(jobs: readonly PublicationJob[], connectionId: string) {
  return jobs.find((job) => job.connectionId === connectionId
    && (job.status === "starting" || job.status === "processing" || job.status === "publishing" || job.status === "uncertain")) ?? null;
}

/** Trabajos ya entregados a esa cuenta: no bloquean, pero la confirmación lo avisa. */
export function deliveredJob(jobs: readonly PublicationJob[], connectionId: string) {
  return jobs.find((job) => job.connectionId === connectionId && (job.status === "published" || job.status === "sent_to_tiktok")) ?? null;
}

export type JobTone = "progress" | "success" | "warning" | "danger" | "neutral";

export type JobPresentation = {
  label: string;
  tone: JobTone;
  description: string;
  busy: boolean;
  /** Motivo de la última consulta fallida cuando el estado sigue siendo el mismo. */
  problem: string | null;
};

export function jobErrorMessage(code: string | null, platform: PublicationPlatform) {
  const network = PUBLICATION_NETWORK_LABELS[platform];
  switch (code) {
    case null:
      return null;
    case "publication_failed":
      return "La publicación falló.";
    case "media_missing":
      return "No se encontró el video que se había cargado.";
    case "media_invalid":
      return "El video no es válido para publicar.";
    case "connection_unavailable":
      return "La conexión de la cuenta ya no está disponible. Reconectala en Configuración.";
    case "provider_rejected":
      return `${network} rechazó el contenido o la solicitud.`;
    case "provider_unavailable":
      return `${network} no respondió en esta consulta. Se vuelve a intentar en la próxima actualización.`;
    case "provider_rate_limited":
      return `${network} limitó las solicitudes. Esperá unos minutos antes de volver a intentar.`;
    case "provider_timeout":
      return `${network} tardó demasiado en responder.`;
    case "provider_result_unknown":
      return `No se pudo confirmar el resultado con ${network}.`;
    default:
      return "Ocurrió un error inesperado.";
  }
}

export function describeJob(job: Pick<PublicationJob, "platform" | "status" | "errorCode">): JobPresentation {
  const network = PUBLICATION_NETWORK_LABELS[job.platform];
  const error = jobErrorMessage(job.errorCode, job.platform);
  const base = (label: string, tone: JobTone, description: string, busy = false): JobPresentation =>
    ({ label, tone, description, busy, problem: job.status === "failed" ? null : error });

  switch (job.status) {
    case "starting":
      return base("Iniciando", "progress", `Estamos enviando el video a ${network}. Puede tardar unos segundos.`, true);
    case "processing":
      return job.platform === "instagram"
        ? base("Procesando en Instagram", "progress", "Instagram está procesando el video. Para completar la publicación, mantené esta ventana abierta o volvé a abrirla y actualizá el estado.", true)
        : base("Enviando a TikTok", "progress", "TikTok está recibiendo el video. Cuando llegue, lo vas a ver en la app de TikTok.", true);
    case "publishing":
      return base("Publicando", "progress", `${network} está publicando el contenido. Falta su confirmación final.`, true);
    case "sent_to_tiktok":
      return base("Enviado a TikTok", "success", "El video ya está en TikTok. Abrí la app de TikTok para escribir el texto, editarlo y publicarlo desde ahí. ContentOS no publica en TikTok ni confirma que lo hayas publicado.");
    case "published":
      return base("Publicado", "success", `${network} confirmó la publicación.`);
    case "failed":
      return base("No se publicó", "danger", `${error ?? "La publicación no se completó."} Como no se publicó, podés volver a intentarlo cargando el video de nuevo.`);
    case "uncertain":
      return base("Resultado incierto", "warning", job.platform === "instagram"
        ? "No pudimos confirmar si Instagram publicó el Reel. Antes de intentarlo de nuevo, revisá el perfil de la cuenta para no duplicar la publicación y actualizá el estado."
        : "No pudimos confirmar si TikTok recibió el video. Antes de intentarlo de nuevo, revisá la bandeja de la app de TikTok y actualizá el estado.");
  }
}

/** Referencia corta para correlacionar un trabajo o una carga con soporte; no es un secreto. */
export function shortReference(id: string) {
  return id.slice(0, 8);
}
