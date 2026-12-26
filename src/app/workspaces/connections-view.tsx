import { LoaderCircle, Plus } from "lucide-react";
import type { Ref } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  OAUTH_PLATFORMS,
  buildOAuthStartHref,
  connectionHandle,
  connectionLabel,
  groupByPlatform,
  platformName,
  type ConnectionsPayload,
  type OAuthPlatform,
  type WorkspaceConnection,
} from "./connections-model";

export type ConnectionsPhase = "loading" | "refreshing" | "ready" | "error";

export type ConnectionsViewProps = {
  /** Used only to build the OAuth start links (validated there). */
  workspaceId: string;
  phase: ConnectionsPhase;
  /** What the API returned for THIS workspace. Never filled from the URL. */
  payload: ConnectionsPayload | null;
  error: string | null;
  notice: { tone: "info" | "error"; message: string } | null;
  /** Spoken, not shown. */
  announcement: string;
  headingRef?: Ref<HTMLHeadingElement>;
  onRetry: () => void;
  onDisconnect: (connection: WorkspaceConnection, opener: HTMLElement) => void;
};

function joinNames(platforms: readonly OAuthPlatform[]) {
  const names = platforms.map(platformName);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}` : names[0];
}

function AccountRow({
  connection,
  providerAvailable,
  workspaceId,
  onDisconnect,
}: {
  connection: WorkspaceConnection;
  providerAvailable: boolean;
  workspaceId: string;
  onDisconnect: ConnectionsViewProps["onDisconnect"];
}) {
  const provider = platformName(connection.platform);
  const label = connectionLabel(connection);
  const handle = connectionHandle(connection);
  const isActive = connection.status === "active";
  const reconnectHref = providerAvailable ? buildOAuthStartHref(connection.platform, workspaceId) : null;

  return (
    <li
      data-connection-id={connection.id}
      data-status={connection.status}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5"
    >
      <div className="flex min-w-0 flex-1 basis-40 flex-col">
        <span className="truncate text-sm font-medium" title={label}>{label}</span>
        {handle ? <span className="truncate text-xs text-muted-foreground">{handle}</span> : null}
      </div>
      <Badge variant={isActive ? "secondary" : "outline"}>{isActive ? "Conectada" : "Desconectada"}</Badge>
      <div className="flex flex-wrap items-center gap-2">
        {reconnectHref ? (
          // Reconnecting starts OAuth directly on the provider: a plain <a>, never next/link
          // (it would prefetch) or fetch, and it never disconnects the existing account first.
          <Button asChild variant="outline" size="sm">
            <a href={reconnectHref} aria-label={`Reconectar cuenta ${label} de ${provider}`}>Reconectar cuenta</a>
          </Button>
        ) : !isActive ? (
          <span className="text-xs text-muted-foreground">Reconectar no disponible</span>
        ) : null}
        {isActive ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`Desconectar ${label} de ${provider}`}
            onClick={(event) => onDisconnect(connection, event.currentTarget)}
          >
            Desconectar
          </Button>
        ) : null}
      </div>
    </li>
  );
}

function PlatformGroup({
  platform,
  accounts,
  providerAvailable,
  workspaceId,
  onDisconnect,
}: {
  platform: OAuthPlatform;
  accounts: WorkspaceConnection[];
  providerAvailable: boolean;
  workspaceId: string;
  onDisconnect: ConnectionsViewProps["onDisconnect"];
}) {
  const provider = platformName(platform);
  const startHref = buildOAuthStartHref(platform, workspaceId);
  const hasAccounts = accounts.length > 0;

  return (
    <div data-platform={platform} className="rounded-lg border border-border">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5">
        <h3 className="text-sm font-semibold">{provider}</h3>
        {providerAvailable && startHref ? (
          <Button asChild variant="outline" size="sm">
            <a href={startHref} aria-label={hasAccounts ? `Añadir otra cuenta de ${provider}` : `Conectar una cuenta de ${provider}`}>
              <Plus data-icon="inline-start" aria-hidden="true" />
              {hasAccounts ? "Añadir otra cuenta" : "Conectar cuenta"}
            </a>
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">No disponible por ahora</span>
        )}
      </div>
      {hasAccounts ? (
        <ul className="divide-y divide-border border-t border-border">
          {accounts.map((connection) => (
            <AccountRow
              key={connection.id}
              connection={connection}
              providerAvailable={providerAvailable}
              workspaceId={workspaceId}
              onDisconnect={onDisconnect}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ReadyBody({
  payload,
  refreshing,
  workspaceId,
  onDisconnect,
}: {
  payload: ConnectionsPayload;
  refreshing: boolean;
  workspaceId: string;
  onDisconnect: ConnectionsViewProps["onDisconnect"];
}) {
  const groups = groupByPlatform(payload.connections);
  // A provider that is not configured gets no button at all; it only shows up if the workspace already has accounts on it.
  const visible = OAUTH_PLATFORMS.filter((platform) => payload.providers[platform] || groups[platform].length > 0);
  const unavailable = OAUTH_PLATFORMS.filter((platform) => !visible.includes(platform));

  return (
    <div aria-busy={refreshing || undefined} className="flex flex-col gap-4">
      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">Por ahora no hay proveedores disponibles para conectar cuentas.</p>
      ) : payload.connections.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no conectaste ninguna cuenta a este espacio de trabajo.</p>
      ) : null}
      {visible.map((platform) => (
        <PlatformGroup
          key={platform}
          platform={platform}
          accounts={groups[platform]}
          providerAvailable={payload.providers[platform]}
          workspaceId={workspaceId}
          onDisconnect={onDisconnect}
        />
      ))}
      {visible.length > 0 && unavailable.length > 0 ? (
        <p className="text-xs text-muted-foreground">No disponible por ahora: {joinNames(unavailable)}.</p>
      ) : null}
    </div>
  );
}

/**
 * Stateless view of a workspace's social accounts. It renders exactly what it
 * is given; the container owns fetching, stale-response protection and the
 * disconnect flow.
 */
export function ConnectionsView({
  workspaceId,
  phase,
  payload,
  error,
  notice,
  announcement,
  headingRef,
  onRetry,
  onDisconnect,
}: ConnectionsViewProps) {
  return (
    <section aria-labelledby="workspace-connections-heading" data-slot="workspace-connections" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="workspace-connections-heading" ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
          Cuentas conectadas
        </h2>
        <p className="text-sm text-muted-foreground">Cuentas de redes sociales vinculadas a este espacio de trabajo.</p>
      </div>

      <p role="status" className="sr-only">{announcement}</p>

      {notice ? (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={notice.tone === "error" ? "rounded-md bg-danger-bg px-3 py-2 text-sm text-destructive" : "rounded-md bg-muted px-3 py-2 text-sm"}
        >
          {notice.message}
        </p>
      ) : null}

      {phase === "loading" || (phase !== "error" && !payload) ? (
        <p role="status" aria-busy="true" className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
          Cargando cuentas conectadas…
        </p>
      ) : phase === "error" ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-md bg-danger-bg px-3 py-3 text-sm text-destructive">
          <p>{error ?? "No pudimos cargar las cuentas conectadas. Probá de nuevo."}</p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>Reintentar</Button>
        </div>
      ) : payload ? (
        <ReadyBody payload={payload} refreshing={phase === "refreshing"} workspaceId={workspaceId} onDisconnect={onDisconnect} />
      ) : null}
    </section>
  );
}
