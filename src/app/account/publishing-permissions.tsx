import { hasPublishingScope } from "@/lib/oauth";
import { getPlatformLabel } from "@/lib/platforms";
import type { Platform, PlatformConnection } from "@/lib/types";

/**
 * Permisos de publicación del Settings histórico.
 *
 * Los permisos mostrados son los scopes reales guardados en cada conexión
 * (`hasPublishingScope`). Concederlos no implica que Meta o TikTok hayan
 * aprobado la app, ni que el envío de media de TikTok esté configurado.
 */
type PublishingPlatform = "instagram" | "tiktok";

type PublishingCopy = {
  /** Texto del enlace secundario que inicia `?purpose=publishing`. */
  action: string;
  /** Título del bloque por cuenta. */
  heading: string;
  /** Scope real del contrato; se muestra para poder cruzarlo con la app del proveedor. */
  scope: string;
  /** Explicación visible junto a la acción (también la describe para lectores de pantalla). */
  note: string;
  granted: string;
  missing: string;
  /** Qué hacer si el proveedor no ofrece el permiso en la pantalla de autorización. */
  hint: string;
};

const publishingCopy: Record<PublishingPlatform, PublishingCopy> = {
  instagram: {
    action: "Autorizar publicación",
    heading: "Permiso de publicación",
    scope: "instagram_business_content_publish",
    note:
      "Publicar requiere un permiso adicional que concede cada cuenta. Es una autorización aparte: las conexiones de lectura actuales no se desactivan.",
    granted:
      "Esta cuenta concedió el permiso para publicar contenido. Esto no confirma que tu app esté aprobada en Meta.",
    missing: "Esta cuenta no tiene registrado el permiso para publicar contenido.",
    hint: "Si Meta no lo ofrece, habilítalo antes en tu app de Meta y vuelve a autorizar.",
  },
  tiktok: {
    action: "Autorizar envío a TikTok",
    heading: "Envío a TikTok",
    scope: "video.upload",
    note:
      "Enviar a TikTok requiere un permiso adicional que concede cada cuenta. El video llega a TikTok y se termina de publicar desde su app; no es Direct Post. Es una autorización aparte: las conexiones de lectura actuales no se desactivan.",
    granted:
      "Esta cuenta concedió el permiso para enviar videos a TikTok, donde se terminan de publicar desde su app (no es Direct Post). Esto no confirma que tu app esté aprobada en TikTok ni que el envío de videos esté configurado.",
    missing: "Esta cuenta no tiene registrado el permiso para enviar videos a TikTok.",
    hint: "Si TikTok no lo ofrece, habilítalo antes en tu app de TikTok y vuelve a autorizar.",
  },
};

export const accountMessages: Record<string, string> = {
  brief: "No se pudo guardar el brief de la cuenta.",
  disconnect: "No se pudo desconectar la cuenta.",
  oauth: "No se pudo completar la conexion OAuth.",
  publish_permission:
    "No se concedió el permiso para publicar. Habilítalo en tu app de Instagram o TikTok y vuelve a autorizar. La conexión anterior no se modificó.",
};

export function getAccountErrorMessage(code: string) {
  return Object.hasOwn(accountMessages, code)
    ? accountMessages[code]
    : "No se pudo completar la operacion.";
}

export function isPublishingPlatform(platform: Platform): platform is PublishingPlatform {
  return platform === "instagram" || platform === "tiktok";
}

function getNoteId(platform: PublishingPlatform) {
  return `publishing-note-${platform}`;
}

/** Explicación visible bajo la descripción de la tarjeta; sólo si la acción está disponible. */
export function PublishingPermissionNote({
  platform,
  oauthReady,
}: {
  platform: Platform;
  oauthReady: boolean;
}) {
  if (!oauthReady || !isPublishingPlatform(platform)) {
    return null;
  }

  return (
    <p
      id={getNoteId(platform)}
      className="mt-2 max-w-2xl text-body-sm leading-6 text-muted-foreground"
    >
      {publishingCopy[platform].note}
    </p>
  );
}

/** Acción secundaria opt-in; no reemplaza ni desactiva la conexión de lectura. */
export function PublishingPermissionAction({
  platform,
  oauthReady,
}: {
  platform: Platform;
  oauthReady: boolean;
}) {
  if (!oauthReady || !isPublishingPlatform(platform)) {
    return null;
  }

  return (
    <a
      href={`/api/oauth/${platform}/start?purpose=publishing`}
      aria-describedby={getNoteId(platform)}
      className="shrink-0 rounded-sm px-3 py-2 text-body-sm text-muted-foreground underline decoration-line-strong underline-offset-4 outline-none transition hover:text-foreground hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-focus"
    >
      {publishingCopy[platform].action}
    </a>
  );
}

/** Estado del permiso por cuenta activa, derivado de los scopes concedidos. */
export function PublishingPermissionStatus({
  connection,
  oauthReady,
}: {
  connection: Pick<PlatformConnection, "platform" | "scopes" | "status">;
  oauthReady: boolean;
}) {
  const { platform } = connection;

  if (connection.status !== "active" || !isPublishingPlatform(platform)) {
    return null;
  }

  const copy = publishingCopy[platform];
  const granted = hasPublishingScope(platform, connection.scopes);

  return (
    <div className="mt-4 rounded-md border border-line px-4 py-3">
      <p className="font-mono text-micro uppercase tracking-caps text-muted-foreground">
        {copy.heading}
      </p>
      <p
        className={`mt-1 inline-flex items-center gap-1.5 text-body ${granted ? "text-foreground" : "text-warning"}`}
      >
        <span
          aria-hidden="true"
          className={`size-[5px] shrink-0 rounded-full ${granted ? "bg-secondary" : "bg-warning"}`}
        />
        {granted ? "Concedido" : "Falta el permiso"}
      </p>
      <p className="mt-1 text-body-sm leading-6 text-muted-foreground">
        {granted
          ? copy.granted
          : oauthReady
            ? `${copy.missing} Usa «${copy.action}» para concederlo. ${copy.hint} La conexión actual se conserva.`
            : `${copy.missing} Configura OAuth de ${getPlatformLabel(platform)} para poder autorizarlo.`}
      </p>
      <p className="mt-1 font-mono text-micro text-muted-foreground">{copy.scope}</p>
    </div>
  );
}
