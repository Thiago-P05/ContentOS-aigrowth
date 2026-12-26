import { ConnectionBriefForm } from "@/components/connection-brief-form";
﻿import { StatusBadge } from "@/components/status-badge";
import {
  hasPublishingScope,
  isOAuthConfiguredForPlatform,
  YOUTUBE_CAPTIONS_SCOPE,
} from "@/lib/oauth";
import { getPlatformOAuthMissingKeys } from "@/lib/env";
import { formatAccountName, formatDateTime, formatRelative } from "@/lib/format";
import { getPlatformLabel } from "@/lib/platforms";
import {
  getAccountErrorMessage,
  PublishingPermissionAction,
  PublishingPermissionNote,
  PublishingPermissionStatus,
} from "./publishing-permissions";
import { DashboardSyncSchedule } from "./dashboard-sync-schedule";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getRecentSyncRuns, listPlatformConnections } from "@/lib/supabase/repository";
import type { Platform, PlatformConnection, SyncRun } from "@/lib/types";
import { ChevronDown } from "lucide-react";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{
    connected?: string;
    disconnected?: string;
    briefSaved?: string;
    error?: string;
  }>;
};

function getConnectionLabel(connection: PlatformConnection) {
  return connection.accountUsername ?? connection.displayName ?? connection.accountExternalId;
}

function getLastSyncMap(syncRuns: SyncRun[]) {
  const map = new Map<string, SyncRun>();

  for (const run of syncRuns) {
    if (!run.connectionId) {
      continue;
    }

    if (!map.has(run.connectionId)) {
      map.set(run.connectionId, run);
    }
  }

  return map;
}

function PlatformCard({
  platform,
  connections,
  syncRunsMap,
}: {
  platform: Platform;
  connections: PlatformConnection[];
  syncRunsMap: Map<string, SyncRun>;
}) {
  const oauthReady = isOAuthConfiguredForPlatform(platform);
  const allowsMultipleConnections = true;
  const activeConnections = connections.filter((connection) => connection.status === "active");
  const missingKeys = getPlatformOAuthMissingKeys(platform);

  return (
    <article className="glass-panel rounded-lg p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="font-mono text-micro uppercase tracking-caps-wide text-muted-foreground">
            {getPlatformLabel(platform)}
          </p>
          <p className="mt-2 text-[1.2rem] font-semibold tracking-display text-foreground">
            {allowsMultipleConnections ? "Multi-cuenta habilitada" : "Una conexion activa en v1"}
          </p>
          <p className="mt-2 max-w-xl text-body leading-7 text-muted-foreground">
            {allowsMultipleConnections
              ? `Conecta todas las cuentas de ${getPlatformLabel(platform)} que quieras usar en el dashboard.`
              : "Esta plataforma usa una sola conexion activa por ahora; una reconexion reemplaza la anterior."}
          </p>
          {platform === "youtube" && oauthReady ? (
            <p className="mt-2 max-w-xl text-body-sm text-muted-foreground">
              Para descargar subtítulos, Google pide un permiso que también permite editar y borrar videos.
              ContentOS lo usa solo para consultar y descargar subtítulos.
            </p>
          ) : null}
          <PublishingPermissionNote platform={platform} oauthReady={oauthReady} />

          {!oauthReady ? (
            <p className="mt-2 max-w-2xl text-body-sm leading-6 text-warning">
              Falta configurar OAuth para {getPlatformLabel(platform)}. Carga en .env.local:{" "}
              {missingKeys.join(", ")}.
            </p>
          ) : null}
        </div>

        {oauthReady ? (
          <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 sm:flex-col sm:items-end sm:flex-nowrap">
            <a
              href={`/api/oauth/${platform}/start`}
              className="shrink-0 rounded-sm border border-line px-4 py-2 text-body font-medium text-muted-foreground transition hover:border-line-strong hover:text-foreground"
            >
              {allowsMultipleConnections
                ? "Conectar otra cuenta"
                : activeConnections.length > 0
                  ? "Reconectar"
                  : "Conectar"}
            </a>
            <PublishingPermissionAction platform={platform} oauthReady={oauthReady} />
          </div>
        ) : (
          <button
            type="button"
            disabled
            aria-disabled="true"
            className="shrink-0 cursor-not-allowed rounded-sm border border-warning/20 bg-warning/[0.05] px-4 py-2 text-body-sm text-warning opacity-90"
            title={`Falta configurar: ${missingKeys.join(", ")}`}
          >
            Configurar OAuth
          </button>
        )}
      </div>

      {connections.length === 0 ? (
        <div className="mt-5 rounded-md border border-dashed border-line px-5 py-10 text-center text-body text-muted-foreground">
          No hay cuentas conectadas todavia.
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {connections.map((connection) => {
            const latestRun = syncRunsMap.get(connection.id);
            const reconnectPurpose = hasPublishingScope(connection.platform, connection.scopes) ? "?purpose=publishing" : "";
            const reconnectHref = `/api/oauth/${connection.platform}/start${reconnectPurpose}`;

            return (
              <details
                key={connection.id}
                className="group rounded-md border border-line bg-surface-elevated"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 outline-none transition-colors duration-150 hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-lead font-medium text-foreground">
                        {getConnectionLabel(connection)}
                      </p>
                      <StatusBadge status={connection.status} />
                    </div>
                    <p className="mt-1 text-body-sm text-muted-foreground">
                      {formatAccountName(connection.accountUsername, connection.accountExternalId)}
                    </p>
                  </div>
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180" aria-hidden="true" />
                </summary>

                <div className="border-t border-line p-4">
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {oauthReady ? (
                      <a
                        href={reconnectHref}
                        aria-label={`Reconectar cuenta ${getConnectionLabel(connection)} de ${getPlatformLabel(connection.platform)}`}
                        className="rounded-sm border border-line px-3.5 py-2 text-body-sm text-muted-foreground transition hover:border-line-strong hover:text-foreground"
                      >
                        Reconectar cuenta
                      </a>
                    ) : null}
                    {connection.status === "active" ? (
                      <form
                        action={`/api/account/connections/${connection.id}/disconnect`}
                        method="post"
                      >
                        <button
                          type="submit"
                          className="rounded-sm border border-line px-3.5 py-2 text-body-sm text-muted-foreground transition hover:border-line-strong hover:text-foreground"
                        >
                          Desconectar
                        </button>
                      </form>
                    ) : null}
                  </div>

                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div>
                      <p className="font-mono text-micro uppercase tracking-caps text-muted-foreground">
                        Estado
                      </p>
                      <p className="mt-1 text-body text-foreground">
                        {connection.status === "active" ? "Lista para sync" : "Sincronizacion detenida"}
                      </p>
                    </div>
                    <div>
                      <p className="font-mono text-micro uppercase tracking-caps text-muted-foreground">
                        Ultimo sync
                      </p>
                      <p className="mt-1 text-body text-foreground">
                        {latestRun ? formatRelative(latestRun.startedAt) : "Sin ejecuciones"}
                      </p>
                    </div>
                    <div>
                      <p className="font-mono text-micro uppercase tracking-caps text-muted-foreground">
                        Token
                      </p>
                      <p className="mt-1 text-body text-foreground">
                        {connection.tokenExpiresAt
                          ? `vence ${formatDateTime(connection.tokenExpiresAt)}`
                          : "sin vencimiento expuesto"}
                      </p>
                    </div>
                  </div>

                  {platform === "youtube" && oauthReady && connection.status === "active" &&
                    !connection.scopes?.includes(YOUTUBE_CAPTIONS_SCOPE) ? (
                      <a className="text-body-sm underline" href="/api/oauth/youtube/start">
                        Reconectar este canal para acceder a los subtítulos
                      </a>
                    ) : null}
                  <PublishingPermissionStatus connection={connection} oauthReady={oauthReady} />

                  <ConnectionBriefForm
                    connectionId={connection.id}
                    brief={connection.brief}
                  />
                </div>
              </details>
            );
          })}
        </div>
      )}
    </article>
  );
}

export default async function AccountPage({ searchParams }: PageProps) {
  await requireAllowedPageUser();

  const params = await searchParams;
  const [connections, syncRuns] = await Promise.all([
    listPlatformConnections({ includeDisconnected: true }),
    getRecentSyncRuns(30),
  ]);
  const syncRunsMap = getLastSyncMap(syncRuns);

  return (
    <div className="space-y-4 py-1">
      <section className="ds-animate-in flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono text-micro uppercase tracking-caps-wide text-muted-foreground">Settings</p>
          <h1 className="mt-2 text-[1.6rem] font-semibold tracking-display text-foreground">
            Conexiones OAuth
          </h1>
          <p className="mt-2 max-w-3xl text-body leading-7 text-muted-foreground">
            Desde aca conectas Instagram, TikTok y YouTube. Las cuentas desconectadas conservan su historial, pero no sus credenciales.
          </p>
        </div>
      </section>

      {params.connected ? (
        <section className="ds-animate-in ds-delay-1 rounded-md border border-secondary/20 bg-secondary/[0.06] px-5 py-4 text-body text-muted-foreground">
          Conexion {params.connected} guardada correctamente.
        </section>
      ) : null}

      {params.disconnected ? (
        <section className="ds-animate-in ds-delay-1 rounded-md border border-warning/20 bg-warning/[0.06] px-5 py-4 text-body text-warning">
          La cuenta se desconecto correctamente.
        </section>
      ) : null}

      {params.briefSaved ? (
        <section className="ds-animate-in ds-delay-1 rounded-md border border-secondary/20 bg-secondary/[0.06] px-5 py-4 text-body text-muted-foreground">
          Brief de la cuenta actualizado correctamente.
        </section>
      ) : null}

      {params.error ? (
        <section
          role="alert"
          className="ds-animate-in ds-delay-1 rounded-md border border-danger/20 bg-danger/[0.06] px-5 py-4 text-body text-danger"
        >
          {getAccountErrorMessage(params.error)}
        </section>
      ) : null}

      <section className="ds-animate-in ds-delay-2 space-y-4">
        {(["instagram", "tiktok", "youtube"] as Platform[]).map((platform) => (
          <PlatformCard
            key={platform}
            platform={platform}
            connections={connections.filter((connection) => connection.platform === platform)}
            syncRunsMap={syncRunsMap}
          />
        ))}
      </section>

      <DashboardSyncSchedule />
    </div>
  );
}
