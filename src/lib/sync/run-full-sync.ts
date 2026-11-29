import { fetchInstagramComments, fetchInstagramContent } from "@/lib/clients/instagram";
import { resolveAutomaticAgentSettings } from "@/lib/agent-settings";
import { createLegacyOpenRouterConfigResolver, type OpenRouterConfigResolver } from "@/lib/ai/legacy-openrouter-config";
import { fetchInstagramDailyInsights } from "@/lib/clients/instagram-daily";
import { fetchTikTokVideos } from "@/lib/clients/tiktok";
import { fetchTikTokDailyInsights } from "@/lib/clients/tiktok-daily";
import { fetchYouTubeVideos } from "@/lib/clients/youtube";
import { fetchYouTubeDailyInsights } from "@/lib/clients/youtube-daily";
import { randomUUID } from "node:crypto";
import {
  createContentAnalysisStats,
  maybeAnalyzeContentItem,
  updateContentAnalysisStats,
} from "@/lib/content-analysis-agent";
import { createReelTranscriptionStats, maybeTranscribeReel, updateReelTranscriptionStats } from "@/lib/reel-transcription";
import { refreshPlatformConnectionTokens } from "@/lib/oauth";
import {
  BACKFILL_START_ISO,
  INSTAGRAM_ACCOUNT_DAILY_LOOKBACK_DAYS,
} from "@/lib/constants";
import {
  acquireSyncExecutionLock,
  createSyncRun,
  deleteContentItemsByExternalIds,
  finishSyncRun,
  getActivePlatformConnections,
  getPlatformConnectionCredentials,
  releaseSyncExecutionLock,
  updatePlatformConnectionTokens,
  upsertPlatformComments,
  upsertContentItem,
  upsertMetricSnapshot,
  upsertTextAsset,
} from "@/lib/supabase/repository";
import { env, hasInstagramLegacyConfig, hasSupabaseConfig } from "@/lib/env";
import {
  getLatestPlatformDailyInsightDate,
  getPreviousPlatformDailyInsight,
  upsertPlatformDailyInsights,
} from "@/lib/supabase/platform-daily-insights";
import { withLangfuseTrace } from "@/lib/observability/langfuse";
import { SecurityError } from "@/lib/security-error";
import { claimDashboardSchedule, isDashboardScheduleEligible } from "@/lib/sync/dashboard-schedule";
import type {
  NormalizedContentInput,
  Platform,
  PlatformConnection,
  PlatformConnectionCredentials,
  PlatformFilter,
} from "@/lib/types";

const INSTAGRAM_DAILY_REFRESH_OVERLAP_DAYS = Math.min(
  INSTAGRAM_ACCOUNT_DAILY_LOOKBACK_DAYS,
  45,
);

type SyncExecutionMode = "full" | "dashboard";

type SyncExecutionOptions = {
  mode: SyncExecutionMode;
  resolveConfig?: OpenRouterConfigResolver;
  safeLogs?: boolean;
};

type FetchedConnectionContent = {
  items: NormalizedContentInput[];
  excludedYouTubeVideoIds?: string[];
  youtubeAnalytics?: {
    requestedVideoCount: number;
    reportedVideoCount: number;
    warning: string | null;
  };
};

export function formatSyncWarning(
  platform: Platform,
  accountExternalId: string,
  kind: "invalid-credentials" | "daily-insights" | "content",
) {
  const connection = `${platform}:${accountExternalId}`;

  if (kind === "invalid-credentials") {
    return `${connection}: credenciales invalidas o vencidas \u2014 reconecta la cuenta`;
  }

  return kind === "daily-insights"
    ? `${connection}: datos diarios no actualizados`
    : `${connection}: contenido no actualizado`;
}

export function formatAllConnectionsFailedMessage(warnings: string[]) {
  const details = warnings.length > 0 ? ` ${warnings.join(" · ")}` : "";
  return `No se pudo actualizar ninguna cuenta.${details}`;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unknown error";
}

function isConnectionSecretError(error: unknown) {
  const message = getErrorMessage(error);
  return (
    message.includes("Unsupported state or unable to authenticate data") ||
    message.includes("Encrypted secret has an invalid format")
  );
}

function toConnectionSecretError(connection: PlatformConnection, error: unknown, safeLogs = false) {
  const connectionLabel = connection.accountUsername
    ? `@${connection.accountUsername}`
    : connection.displayName ?? connection.accountExternalId;

  if (safeLogs) console.error({ event: "scheduled_dashboard_sync", phase: "credential_decryption_failed" });
  else console.error(
    `[sync-connection-secret:${connection.id}] No se pudieron descifrar las credenciales de ${connection.platform}:${connectionLabel}`,
    error,
  );

  return new SecurityError(
    400,
    `La conexion ${connection.platform} ${connectionLabel} no se puede descifrar con la configuracion actual. Desconectala y volvela a conectar, o revisa CONNECTION_ENCRYPTION_SECRET en Vercel.`,
  );
}

function startOfUtcDay(value: Date) {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

function getInstagramDailyRefreshStart(latestInsightDate: string | null) {
  if (!latestInsightDate) {
    return null;
  }

  const parsed = new Date(latestInsightDate + "T00:00:00.000Z");
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  parsed.setUTCDate(parsed.getUTCDate() - INSTAGRAM_DAILY_REFRESH_OVERLAP_DAYS);
  return startOfUtcDay(parsed);
}

async function persistItem(item: NormalizedContentInput) {
  const persisted = await upsertContentItem(item);
  const capturedAt = new Date().toISOString();

  await upsertMetricSnapshot(
    persisted.id,
    item.platform,
    capturedAt,
    item.metrics,
    item.rawPayload,
  );

  for (const textAsset of item.textAssets) {
    await upsertTextAsset(
      persisted.id,
      textAsset.sourceType,
      textAsset.content,
      textAsset.language ?? null,
      textAsset.rawPayload ?? {},
    );
  }

  return persisted;
}

async function updateTranscriptionWithoutBlockingSync(
  persisted: Awaited<ReturnType<typeof persistItem>>,
  transcriptionStats: ReturnType<typeof createReelTranscriptionStats>,
  resolveConfig?: OpenRouterConfigResolver,
) {
  try {
    const transcriptionResult = await maybeTranscribeReel(persisted, { resolveConfig });
    updateReelTranscriptionStats(transcriptionStats, persisted, transcriptionResult);
  } catch (error) {
    const message = getErrorMessage(error);
    transcriptionStats.failed += 1;
    if (transcriptionStats.errors.length < 5) {
      transcriptionStats.errors.push({
        contentItemId: persisted.id,
        externalId: persisted.externalId,
        error: message,
      });
    }
    console.warn(
      `No se pudo actualizar transcripcion para ${persisted.platform}:${persisted.externalId}: ${message}`,
    );
  }
}

async function updateAnalysisWithoutBlockingSync(
  persisted: Awaited<ReturnType<typeof persistItem>>,
  analysisStats: ReturnType<typeof createContentAnalysisStats>,
  resolveConfig?: OpenRouterConfigResolver,
) {
  try {
    const analysisResult = await maybeAnalyzeContentItem(persisted, { resolveConfig });
    updateContentAnalysisStats(analysisStats, persisted, analysisResult);

    if (analysisResult.outcome === "failed" && analysisResult.error) {
      console.warn(
        `No se pudo analizar contenido para ${persisted.platform}:${persisted.externalId}: ${analysisResult.error}`,
      );
    }
  } catch (error) {
    const message = getErrorMessage(error);
    analysisStats.failed += 1;
    if (analysisStats.errors.length < 5) {
      analysisStats.errors.push({
        contentItemId: persisted.id,
        externalId: persisted.externalId,
        error: message,
      });
    }
    console.warn(
      `No se pudo actualizar analisis para ${persisted.platform}:${persisted.externalId}: ${message}`,
    );
  }
}

async function getConnectionWithFreshTokens(connection: PlatformConnection, safeLogs = false) {
  if (connection.id === "legacy-instagram-env") {
    return connection as PlatformConnectionCredentials;
  }

  let fullConnection: PlatformConnectionCredentials | null;

  try {
    fullConnection = await getPlatformConnectionCredentials(connection.id);
  } catch (error) {
    if (isConnectionSecretError(error)) {
      throw toConnectionSecretError(connection, error, safeLogs);
    }

    throw error;
  }

  if (!fullConnection || fullConnection.status !== "active" ||
      fullConnection.id !== connection.id || fullConnection.platform !== connection.platform ||
      fullConnection.accountExternalId !== connection.accountExternalId) {
    throw new Error("La conexion ya no esta activa o cambio. Volve a sincronizar.");
  }

  const refreshedTokens = await refreshPlatformConnectionTokens(fullConnection);

  if (!refreshedTokens) {
    return fullConnection;
  }

  const { id, updatedAt } = fullConnection;
  if (!await updatePlatformConnectionTokens({ id, updatedAt }, refreshedTokens)) {
    throw new Error("La conexion cambio durante el refresh. Volve a sincronizar.");
  }

  return {
    ...fullConnection,
    ...refreshedTokens,
  } satisfies PlatformConnectionCredentials;
}

async function fetchConnectionContent(connection: PlatformConnectionCredentials) {
  switch (connection.platform) {
    case "instagram":
      return { items: await fetchInstagramContent(connection) } satisfies FetchedConnectionContent;
    case "tiktok":
      return { items: await fetchTikTokVideos(connection) } satisfies FetchedConnectionContent;
    case "youtube": {
      const result = await fetchYouTubeVideos(connection);
      return {
        items: result.items,
        excludedYouTubeVideoIds: result.excludedVideoIds,
        youtubeAnalytics: result.analytics,
      } satisfies FetchedConnectionContent;
    }
    default:
      throw new Error(`Unsupported platform: ${connection.platform satisfies never}`);
  }
}

async function refreshConnectionDailyInsights(connection: PlatformConnectionCredentials) {
  if (connection.platform === "instagram" && connection.id !== "legacy-instagram-env") {
    const latestInsightDate = await getLatestPlatformDailyInsightDate(
      "instagram",
      connection.id,
    );
    const dailyInsights = await fetchInstagramDailyInsights(connection, {
      since: getInstagramDailyRefreshStart(latestInsightDate),
    });
    await upsertPlatformDailyInsights(dailyInsights);
    return;
  }

  if (connection.platform === "youtube") {
    const latestInsightDate = await getLatestPlatformDailyInsightDate("youtube", connection.id);
    const dailyInsights = await fetchYouTubeDailyInsights(connection, {
      since: latestInsightDate,
    });
    await upsertPlatformDailyInsights(dailyInsights);
    return;
  }

  if (connection.platform === "tiktok") {
    const dailyInsights = await fetchTikTokDailyInsights(connection);
    const current = dailyInsights[0];

    if (current) {
      const previous = await getPreviousPlatformDailyInsight(
        "tiktok",
        connection.id,
        current.insightDate,
      );
      const previousFollowerCount = previous?.follower_count;
      current.follows =
        typeof current.followerCount === "number" && typeof previousFollowerCount === "number"
          ? current.followerCount - previousFollowerCount
          : null;
    }

    await upsertPlatformDailyInsights(dailyInsights);
  }
}

async function syncConnection(
  connection: PlatformConnectionCredentials,
  fetchedContent: FetchedConnectionContent,
  options: SyncExecutionOptions,
) {
  const { items, excludedYouTubeVideoIds = [], youtubeAnalytics = null } = fetchedContent;
  const backfillStart = BACKFILL_START_ISO;
  const isLegacy = connection.id === "legacy-instagram-env";
  const syncRun = await createSyncRun(connection.platform, isLegacy ? null : connection.id, {
    backfillStart: backfillStart,
    connectionId: isLegacy ? null : connection.id,
    accountExternalId: connection.accountExternalId,
    displayName: connection.displayName,
    syncMode: options.mode,
  });
  let itemsSucceeded = 0;
  let excludedItemsRemoved = 0;
  const transcriptionStats = createReelTranscriptionStats();
  const analysisStats = createContentAnalysisStats();
  const agentSettings = resolveAutomaticAgentSettings(connection);

  try {
    const runAi = options.mode === "full";

    if (connection.platform === "youtube") {
      excludedItemsRemoved = await deleteContentItemsByExternalIds(
        "youtube",
        connection.id,
        excludedYouTubeVideoIds,
      );
    }

    for (const item of items) {
      const persisted = await persistItem(item);

      // Dashboard refresh: content + metrics + daily insights only.
      // Transcription/analysis run on full sync and AI backfill paths.
      if (runAi) {
        if (agentSettings.autoTranscriptionEnabled) {
          await updateTranscriptionWithoutBlockingSync(persisted, transcriptionStats, options.resolveConfig);
        } else {
          transcriptionStats.disabled += 1;
        }

        if (agentSettings.autoAnalysisEnabled) {
          await updateAnalysisWithoutBlockingSync(persisted, analysisStats, options.resolveConfig);
        } else {
          analysisStats.disabled += 1;
        }
      }

      if (connection.platform === "instagram" && connection.id !== "legacy-instagram-env") {
        const commentCount = typeof item.metrics.comments === "number" ? item.metrics.comments : 0;
        if (commentCount > 0) {
          try {
            const comments = await fetchInstagramComments(connection, persisted.id, item.externalId);
            await upsertPlatformComments(comments);
          } catch (error) {
            if (options.safeLogs) console.warn({ event: "scheduled_dashboard_sync", phase: "comments_failed" });
            else console.warn(`No se pudieron sincronizar comentarios para instagram:${item.externalId}: ${getErrorMessage(error)}`);
          }
        }
      }

      itemsSucceeded += 1;
    }

    await finishSyncRun(syncRun.id, {
      status: "completed",
      itemsProcessed: items.length,
      itemsSucceeded,
      metadata: {
        backfillStart: backfillStart,
        syncMode: options.mode,
        connectionId: isLegacy ? null : connection.id,
        accountExternalId: connection.accountExternalId,
        displayName: connection.displayName,
        excludedItemsRemoved,
        youtubeAnalytics,
        transcription: transcriptionStats,
        analysis: analysisStats,
      },
    });

    return {
      platform: connection.platform,
      connectionId: connection.id,
      displayName: connection.displayName,
      itemsProcessed: items.length,
      itemsSucceeded,
      warnings: youtubeAnalytics?.warning ? [youtubeAnalytics.warning] : [],
    };
  } catch (error) {
    await finishSyncRun(syncRun.id, {
      status: "failed",
      itemsProcessed: items.length,
      itemsSucceeded,
      errorMessage: error instanceof Error ? error.message : "Unknown sync error",
      metadata: {
        backfillStart: backfillStart,
        syncMode: options.mode,
        connectionId: isLegacy ? null : connection.id,
        accountExternalId: connection.accountExternalId,
        displayName: connection.displayName,
        excludedItemsRemoved,
        youtubeAnalytics,
        transcription: transcriptionStats,
        analysis: analysisStats,
      },
    });

    throw error;
  }
}

async function recordConnectionFailure(
  connection: Pick<
    PlatformConnection,
    "id" | "platform" | "accountExternalId" | "displayName"
  >,
  options: SyncExecutionOptions,
  error: unknown,
) {
  const syncRun = await createSyncRun(connection.platform, connection.id, {
    accountExternalId: connection.accountExternalId,
    connectionId: connection.id,
    displayName: connection.displayName,
    syncMode: options.mode,
  });

  await finishSyncRun(syncRun.id, {
    status: "failed",
    itemsProcessed: 0,
    itemsSucceeded: 0,
    errorMessage: getErrorMessage(error),
    metadata: {
      accountExternalId: connection.accountExternalId,
      connectionId: connection.id,
      displayName: connection.displayName,
      syncMode: options.mode,
    },
  });
}

function getLegacyInstagramConnection() {
  if (!hasInstagramLegacyConfig()) {
    return null;
  }

  return {
    id: "legacy-instagram-env",
    platform: "instagram",
    accountExternalId: env.INSTAGRAM_USER_ID!,
    accountUsername: null,
    displayName: "Instagram manual",
    accessToken: env.INSTAGRAM_ACCESS_TOKEN!,
    refreshToken: null,
    tokenExpiresAt: null,
    refreshTokenExpiresAt: null,
    scopes: [],
    status: "active",
    autoAnalysisEnabled: true,
    autoTranscriptionEnabled: true,
    rawProfile: {},
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  } satisfies PlatformConnectionCredentials;
}

async function runSync(
  filters: {
    platform?: PlatformFilter;
    connectionId?: string | null;
  } | undefined,
  options: SyncExecutionOptions,
) {
  return withSyncExecutionLock(
    () => runSyncWithLockHeld(filters, options),
    () => { throw new SecurityError(409, "Ya hay una sincronizacion en curso. Esperá a que termine."); },
    false,
  );
}

async function withSyncExecutionLock<T>(run: () => Promise<T>, onBusy: () => T, safeLogs: boolean): Promise<T> {
  const lockOwnerId = randomUUID();
  const acquired = await acquireSyncExecutionLock(lockOwnerId);
  if (!acquired) return onBusy();
  try {
    return await run();
  } finally {
    try {
      await releaseSyncExecutionLock(lockOwnerId);
    } catch (error) {
      if (safeLogs) console.error({ event: "scheduled_dashboard_sync", phase: "lock_release_failed" });
      else console.error("No se pudo liberar el lock de sincronizacion.", error);
    }
  }
}

async function runSyncWithLockHeld(
  filters: { platform?: PlatformFilter; connectionId?: string | null } | undefined,
  options: SyncExecutionOptions,
) {
  options = { ...options, resolveConfig: createLegacyOpenRouterConfigResolver() };
  return await withLangfuseTrace(
      {
        name: options.mode === "dashboard" ? "content.dashboard_sync" : "content.full_sync",
        input: { filters, mode: options.mode },
        metadata: {
          agentType: "content_analysis",
          feature: "content_sync",
          mode: options.mode,
          platform: filters?.platform ?? "all",
          connectionId: filters?.connectionId ?? "all",
        },
        tags: ["agent:content_analysis", "feature:sync", `mode:${options.mode}`],
        output: (result) => ({
          results: result.results.length,
          filters: result.filters,
        }),
      },
      () => runSyncInternal(filters, options),
    );
}

async function runSyncInternal(
  filters: {
    platform?: PlatformFilter;
    connectionId?: string | null;
  } | undefined,
  options: SyncExecutionOptions,
) {
  const startedAt = new Date().toISOString();
  const connectionErrors: Error[] = [];
  const warnings: string[] = [];

  const normalizedFilters = {
    platform: filters?.platform ?? "all",
    connectionId: filters?.connectionId ?? null,
  } as const;

  if (!hasSupabaseConfig()) {
    throw new Error("Falta configurar Supabase antes de sincronizar.");
  }

  const activeConnections = await getActivePlatformConnections(normalizedFilters);

  if (activeConnections.length === 0) {
    const legacyConnection = getLegacyInstagramConnection();

    if (
      legacyConnection &&
      (normalizedFilters.platform === "all" || normalizedFilters.platform === "instagram") &&
      !normalizedFilters.connectionId
    ) {
      const items = await fetchInstagramContent(legacyConnection);
      const result = await syncConnection(legacyConnection, { items }, options);

      return {
        startedAt,
        filters: normalizedFilters,
        results: [result],
        warnings,
      };
    }

    throw new SecurityError(
      400,
      normalizedFilters.platform === "youtube"
        ? "No hay una cuenta de YouTube conectada. Conectala en Settings y volvé a sincronizar."
        : "No hay cuentas conectadas para sincronizar.",
    );
  }

  const results = [];

  for (const connection of activeConnections) {
    let hydratedConnection: PlatformConnectionCredentials;

    try {
      hydratedConnection = await getConnectionWithFreshTokens(connection, options.safeLogs);
    } catch (error) {
      connectionErrors.push(error instanceof Error ? error : new Error(getErrorMessage(error)));
      if (options.safeLogs) console.warn({ event: "scheduled_dashboard_sync", phase: "credentials_failed" });
      else console.warn(
        `Se omitio la conexion ${connection.platform}:${connection.accountExternalId} por error de credenciales: ${getErrorMessage(error)}`,
      );
      warnings.push(
        formatSyncWarning(connection.platform, connection.accountExternalId, "invalid-credentials"),
      );

      try {
        await recordConnectionFailure(connection, options, error);
      } catch (recordError) {
        if (options.safeLogs) console.warn({ event: "scheduled_dashboard_sync", phase: "failure_record_failed" });
        else console.warn(
          `No se pudo registrar el fallo de credenciales para ${connection.platform}:${connection.accountExternalId}: ${getErrorMessage(recordError)}`,
        );
      }
      continue;
    }

    try {
      await refreshConnectionDailyInsights(hydratedConnection);
    } catch (error) {
      if (options.safeLogs) console.warn({ event: "scheduled_dashboard_sync", phase: "daily_insights_failed" });
      else console.warn(
        `No se pudieron actualizar los datos diarios para ${hydratedConnection.platform}:${hydratedConnection.accountExternalId}: ${getErrorMessage(error)}`,
      );
      warnings.push(
        formatSyncWarning(
          hydratedConnection.platform,
          hydratedConnection.accountExternalId,
          "daily-insights",
        ),
      );
    }

    try {
      const fetchedContent = await fetchConnectionContent(hydratedConnection);
      const result = await syncConnection(hydratedConnection, fetchedContent, options);
      results.push(result);
      warnings.push(...result.warnings);
    } catch (error) {
      connectionErrors.push(error instanceof Error ? error : new Error(getErrorMessage(error)));
      if (options.safeLogs) console.warn({ event: "scheduled_dashboard_sync", phase: "content_failed" });
      else console.warn(
        `No se pudo sincronizar contenido para ${hydratedConnection.platform}:${hydratedConnection.accountExternalId}: ${getErrorMessage(error)}`,
      );
      warnings.push(
        formatSyncWarning(hydratedConnection.platform, hydratedConnection.accountExternalId, "content"),
      );

      try {
        await recordConnectionFailure(hydratedConnection, options, error);
      } catch (recordError) {
        if (options.safeLogs) console.warn({ event: "scheduled_dashboard_sync", phase: "failure_record_failed" });
        else console.warn(
          `No se pudo registrar el fallo de sync para ${hydratedConnection.platform}:${hydratedConnection.accountExternalId}: ${getErrorMessage(recordError)}`,
        );
      }
    }
  }

  if (results.length === 0 && connectionErrors.length > 0) {
    throw new SecurityError(502, formatAllConnectionsFailedMessage(warnings));
  }

  return {
    startedAt,
    filters: normalizedFilters,
    results,
    warnings,
  };
}

export async function runFullSync(filters?: {
  platform?: PlatformFilter;
  connectionId?: string | null;
}) {
  return runSync(filters, { mode: "full" });
}

export async function runDashboardSync(filters?: {
  platform?: PlatformFilter;
  connectionId?: string | null;
}) {
  return runSync(filters, { mode: "dashboard" });
}

/** An occupied manual lock is retried on a later tick, before any claim.
 * Once claimed, failures are intentionally not retried for this local date. */
export async function runScheduledDashboardSync() {
  if (!await isDashboardScheduleEligible()) return { status: "skipped" as const };
  return withSyncExecutionLock(async () => {
    if (!await claimDashboardSchedule()) return { status: "skipped" as const };
    const result = await runSyncWithLockHeld(
      { platform: "all", connectionId: null },
      { mode: "dashboard", safeLogs: true },
    );
    return { status: "completed" as const, warningCount: result.warnings.length };
  }, () => ({ status: "skipped" as const }), true);
}
