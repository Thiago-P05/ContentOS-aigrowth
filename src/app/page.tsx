import {
  Bookmark,
  Eye,
  Heart,
  MessageCircle,
  Sparkles,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import {
  DASHBOARD_RANGE_OPTIONS,
  normalizeDashboardAnchor,
  normalizeDashboardRange,
} from "@/lib/dashboard-range";
import { DashboardDateFilter } from "@/components/dashboard-date-filter";
import { MetricCard } from "@/components/metric-card";
import { MonthGoalsCard } from "@/components/month-goals-card";
import { PlatformIcon } from "@/components/platform-icon";
import { SetupChecklist } from "@/components/setup-checklist";
import { SyncButton } from "@/components/sync-button";
import { TrendChart } from "@/components/trend-chart";
import { formatDashboardMetricValue } from "@/lib/dashboard-metrics";
import { formatRelative } from "@/lib/format";
import { getPlatformLabel, PLATFORM_OPTIONS } from "@/lib/platforms";
import { getDashboardOverview } from "@/lib/supabase/repository";
import type { DashboardTrendMetricKey, Platform } from "@/lib/types";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{
    range?: string;
    platform?: string;
    connection?: string;
    anchor?: string;
  }>;
};

function getDashboardHref({
  range,
  platform,
  connectionId,
  anchor,
}: {
  range: string;
  platform: string;
  connectionId?: string | null;
  anchor?: string | null;
}) {
  const params = new URLSearchParams();
  if (range !== "all") params.set("range", range);
  params.set("platform", platform);
  if (platform !== "all" && connectionId) params.set("connection", connectionId);
  if (range !== "all" && anchor) params.set("anchor", anchor);
  const query = params.toString();
  return query ? `/?${query}` : "/";
}

const METRIC_ACCENT: Partial<Record<DashboardTrendMetricKey, string>> = {
  views: "#4ADE80",
  likes: "#C084FC",
  saves: "#FB923C",
  comments: "#34D399",
  shares: "#F87171",
  reach: "#34D399",
  follows: "#2DD4BF",
  engagementRate: "#818CF8",
};

const INTERACTION_CHART_COLORS = {
  likes: "var(--color-profile)",
  interactions: "var(--color-reach)",
  comments: "var(--color-follows)",
} as const;

const TOP_METRIC_ICON: Partial<Record<DashboardTrendMetricKey, LucideIcon>> = {
  views: Eye,
  saves: Bookmark,
  likes: Heart,
  comments: MessageCircle,
  shares: Sparkles,
};

const PLATFORM_DOT: Record<string, string> = {
  instagram: "#e1306c",
  tiktok: "#00f2ea",
};

const TOP_METRICS: Record<
  Platform,
  Array<{ key: DashboardTrendMetricKey; label: string; hint: string }>
> = {
  instagram: [
    { key: "views", label: "Vistas totales", hint: "vs anterior" },
    { key: "reach", label: "Alcance", hint: "vs anterior" },
    { key: "saves", label: "Guardados", hint: "vs anterior" },
    { key: "likes", label: "Me gusta", hint: "vs anterior" },
    { key: "comments", label: "Comentarios", hint: "vs anterior" },
  ],
  tiktok: [
    { key: "views", label: "Vistas totales", hint: "vs anterior" },
    { key: "likes", label: "Me gusta", hint: "vs anterior" },
    { key: "comments", label: "Comentarios", hint: "vs anterior" },
    { key: "shares", label: "Compartidos", hint: "vs anterior" },
  ],
};

export default async function HomePage({ searchParams }: PageProps) {
  const params = await searchParams;
  const selectedRange = normalizeDashboardRange(params.range);
  const selectedPlatform = params.platform === "tiktok" ? params.platform : "instagram";
  const selectedAnchor = normalizeDashboardAnchor(params.anchor);
  const [overview, monthGoalsOverview] = await Promise.all([
    getDashboardOverview(
      selectedRange,
      selectedPlatform,
      params.connection ?? null,
      selectedAnchor,
    ),
    getDashboardOverview(
      "month",
      selectedPlatform,
      params.connection ?? null,
      selectedAnchor,
    ),
  ]);
  const hasSetupIssues = overview.missingEnv.length > 0 || overview.setupIssues.length > 0;
  const activePlatform = (
    overview.selectedPlatform === "all" ? "instagram" : overview.selectedPlatform
  ) as Platform;
  const topMetricCards = TOP_METRICS[activePlatform];
  const latestRun = overview.lastSyncRuns[0] ?? null;
  const periodInteractionsTotal =
    typeof overview.performanceTotals.contentInteractions === "number"
      ? overview.performanceTotals.contentInteractions
      : 0;
  const overviewLikeRatio =
    periodInteractionsTotal > 0 && typeof overview.performanceTotals.likes === "number"
      ? Math.max(0, Math.min(1, overview.performanceTotals.likes / periodInteractionsTotal))
      : 0;
  const overviewCommentRatio =
    periodInteractionsTotal > 0 && typeof overview.performanceTotals.comments === "number"
      ? Math.max(0, Math.min(1, overview.performanceTotals.comments / periodInteractionsTotal))
      : 0;

  const observedLikeSum = overview.performanceSeries.reduce((sum, point) => {
    if (
      point.observedMetrics.includes("likes") &&
      typeof point.metrics.likes === "number" &&
      point.metrics.likes > 0
    ) {
      return sum + point.metrics.likes;
    }
    return sum;
  }, 0);
  const observedCommentSum = overview.performanceSeries.reduce((sum, point) => {
    if (
      point.observedMetrics.includes("comments") &&
      typeof point.metrics.comments === "number" &&
      point.metrics.comments > 0
    ) {
      return sum + point.metrics.comments;
    }
    return sum;
  }, 0);
  const observedInteractionSum = overview.performanceSeries.reduce((sum, point) => {
    if (typeof point.metrics.contentInteractions === "number" && point.metrics.contentInteractions > 0) {
      return sum + point.metrics.contentInteractions;
    }
    return sum;
  }, 0);
  const observedLikeRatio =
    observedInteractionSum > 0
      ? Math.max(0, Math.min(1, observedLikeSum / observedInteractionSum))
      : 0;
  const observedCommentRatio =
    observedInteractionSum > 0
      ? Math.max(0, Math.min(1, observedCommentSum / observedInteractionSum))
      : 0;
  const estimatedLikeRatio = overviewLikeRatio > 0 ? overviewLikeRatio : observedLikeRatio > 0 ? observedLikeRatio : 0.72;
  const estimatedCommentRatio =
    overviewCommentRatio > 0 ? overviewCommentRatio : observedCommentRatio > 0 ? observedCommentRatio : 0.12;

  const interactionsSeries = overview.performanceSeries.slice(-24).map((point) => {
    const likesObserved = point.observedMetrics.includes("likes") && typeof point.metrics.likes === "number";
    const commentsObserved =
      point.observedMetrics.includes("comments") && typeof point.metrics.comments === "number";
    const interactionsObserved =
      point.observedMetrics.includes("contentInteractions") &&
      typeof point.metrics.contentInteractions === "number";
    const interactions =
      typeof point.metrics.contentInteractions === "number"
        ? point.metrics.contentInteractions
        : likesObserved || commentsObserved
          ? (typeof point.metrics.likes === "number" ? point.metrics.likes : 0) +
            (typeof point.metrics.comments === "number" ? point.metrics.comments : 0)
        : 0;
    const likes =
      likesObserved
        ? point.metrics.likes
        : interactions > 0
          ? Math.round(interactions * estimatedLikeRatio)
          : 0;
    const comments =
      commentsObserved
        ? point.metrics.comments
        : interactions > 0
          ? Math.round(interactions * estimatedCommentRatio)
          : 0;

    return {
      label: point.label,
      likes,
      comments,
      interactions: interactionsObserved ? interactions : Math.max(interactions, likes + comments),
    };
  });
  const maxLikes = Math.max(...interactionsSeries.map((point) => point.likes), 1);
  const maxComments = Math.max(...interactionsSeries.map((point) => point.comments), 1);
  const maxInteractionBars = Math.max(...interactionsSeries.map((point) => point.interactions), 1);

  const quickSummary = [
    {
      label: "Alcance total",
      value: formatDashboardMetricValue("reach", overview.performanceTotals.reach),
    },
    {
      label: "Tasa de engagement",
      value: formatDashboardMetricValue("engagementRate", overview.performanceTotals.engagementRate),
    },
    {
      label: "Mejor pieza",
      value: overview.topContent[0]?.title ?? "Sin datos",
    },
    {
      label: "Seguidores ganados",
      value: formatDashboardMetricValue("follows", overview.performanceTotals.follows),
    },
  ];

  const viewsValue = monthGoalsOverview.performanceTotals.views ?? 0;
  const followersValue = monthGoalsOverview.performanceTotals.follows ?? 0;
  const viewsTarget = Math.max(10000, Math.round(viewsValue * 1.4));
  const followersTarget = Math.max(10, Math.round(followersValue * 2.1));

  return (
    <div className="space-y-4 py-1">
      <section className="animate-in flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-[2rem] font-extrabold leading-none tracking-tight text-white">
            Dashboard
          </h1>
          <p className="mt-1 text-[12px] text-muted">Resumen global de tu marca personal.</p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <div className="flex flex-wrap gap-1.5">
            {DASHBOARD_RANGE_OPTIONS.map((option) => {
              const isActive = option.value === selectedRange;
              return (
                <Link
                  key={option.value}
                  href={getDashboardHref({
                    range: option.value,
                    platform: overview.selectedPlatform,
                    connectionId: overview.selectedConnectionId,
                    anchor: selectedAnchor,
                  })}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all ${
                    isActive
                      ? "border-line-strong bg-surface-elevated text-foreground"
                      : "border-line text-secondary hover:border-line-strong hover:text-foreground"
                  }`}
                >
                  {option.label}
                </Link>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <SyncButton
              enabled={overview.configured}
              platform={selectedPlatform}
              connectionId={overview.selectedConnectionId}
              label="Sincronizar"
            />
          </div>
          {latestRun ? (
            <p className="text-[11px] text-muted">Ultimo sync {formatRelative(latestRun.startedAt)}</p>
          ) : null}
        </div>
      </section>

      <section className="animate-in delay-1 flex flex-wrap gap-1.5">
        {PLATFORM_OPTIONS.filter((option) => option.value !== "all").map((option) => {
          const isActive = option.value === overview.selectedPlatform;
          return (
            <Link
              key={option.value}
              href={getDashboardHref({
                range: selectedRange,
                platform: option.value,
                connectionId: null,
                anchor: selectedAnchor,
              })}
              className={`inline-flex items-center gap-2 rounded-[10px] border px-3 py-1.5 text-[12px] font-medium transition-all ${
                isActive
                  ? "border-line-strong bg-surface-elevated text-foreground"
                  : "border-line text-secondary hover:border-line-strong hover:text-foreground"
              }`}
            >
              <span
                className="size-1.5 rounded-full"
                style={{
                  background: PLATFORM_DOT[option.value] ?? "var(--muted)",
                  opacity: isActive ? 1 : 0.35,
                }}
              />
              <PlatformIcon platform={option.value} />
              {option.label}
            </Link>
          );
        })}
      </section>

      <DashboardDateFilter range={selectedRange} selectedAnchor={selectedAnchor} />

      {overview.availableConnections.length > 1 ? (
        <section className="animate-in delay-1 glass-panel rounded-[12px] p-3.5">
          <div className="flex flex-col gap-2">
            <span
              className="text-[10px] font-semibold uppercase"
              style={{ color: "#52525B", letterSpacing: "0.12em" }}
            >
              Cuenta de {getPlatformLabel(overview.selectedPlatform)}
            </span>
            <div className="flex flex-wrap gap-1.5">
              <Link
                href={getDashboardHref({
                  range: selectedRange,
                  platform: overview.selectedPlatform,
                  connectionId: null,
                  anchor: selectedAnchor,
                })}
                className={`rounded-[8px] border px-2.5 py-1 text-[11px] font-medium transition-all ${
                  !overview.selectedConnectionId
                    ? "border-line-strong bg-surface-elevated text-foreground"
                    : "border-line text-secondary hover:border-line-strong hover:text-foreground"
                }`}
              >
                Todas
              </Link>
              {overview.availableConnections.map((connection) => {
                const isActive = connection.id === overview.selectedConnectionId;
                return (
                  <Link
                    key={connection.id}
                    href={getDashboardHref({
                      range: selectedRange,
                      platform: overview.selectedPlatform,
                      connectionId: connection.id,
                      anchor: selectedAnchor,
                    })}
                    className={`rounded-[8px] border px-2.5 py-1 text-[11px] font-medium transition-all ${
                      isActive
                        ? "border-line-strong bg-surface-elevated text-foreground"
                        : "border-line text-secondary hover:border-line-strong hover:text-foreground"
                    }`}
                  >
                    {connection.accountUsername ??
                      connection.displayName ??
                      connection.accountExternalId}
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      ) : null}

      {hasSetupIssues ? (
        <SetupChecklist missingEnv={overview.missingEnv} setupIssues={overview.setupIssues} />
      ) : null}

      <section className="animate-in delay-2 grid gap-3 xl:grid-cols-[repeat(5,minmax(0,1fr))_280px]">
        {topMetricCards.map((card) => (
          <MetricCard
            key={card.key}
            label={card.label}
            value={formatDashboardMetricValue(card.key, overview.performanceTotals[card.key])}
            hint={card.hint}
            accentColor={METRIC_ACCENT[card.key]}
            icon={TOP_METRIC_ICON[card.key]}
          />
        ))}
        <article className="glass-panel rounded-[16px] p-4">
          <p
            className="text-[10px] font-semibold uppercase tracking-wide"
            style={{ color: "#71717A", letterSpacing: "0.11em" }}
          >
            Resumen rapido
          </p>
          <div className="mt-3 space-y-2.5">
            {quickSummary.map((item) => (
              <div key={item.label} className="flex items-start justify-between gap-3 text-[11px]">
                <span className="text-muted">{item.label}</span>
                <span className="max-w-[120px] truncate text-right font-medium text-secondary">
                  {item.value}
                </span>
              </div>
            ))}
          </div>
        </article>
      </section>

      <section className="animate-in delay-3 grid gap-3 xl:grid-cols-[minmax(0,1fr)_280px] xl:items-start">
        <div className="min-w-0 space-y-3">
          <TrendChart
            platform={activePlatform}
            points={overview.performanceSeries}
            availability={overview.performanceAvailability}
          />
          <article className="glass-panel rounded-[16px] p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold text-white">Interacciones</h3>
              <div className="flex items-center gap-3 text-[10px] text-muted">
                <span className="inline-flex items-center gap-1">
                  <span
                    className="size-1.5 rounded-full"
                    style={{ background: INTERACTION_CHART_COLORS.likes }}
                  />
                  Me gustas
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className="size-1.5 rounded-full"
                    style={{ background: INTERACTION_CHART_COLORS.interactions }}
                  />
                  Interacciones
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className="size-1.5 rounded-full"
                    style={{ background: INTERACTION_CHART_COLORS.comments }}
                  />
                  Comentarios
                </span>
              </div>
            </div>
            <div className="mt-3 rounded-[12px] border border-line bg-[#090b0e] px-3 pb-2 pt-3">
              {interactionsSeries.length > 0 ? (
                <>
                  <div className="flex h-[215px] items-end gap-0.5">
                    {interactionsSeries.map((point, index) => {
                      const likesHeight =
                        point.likes > 0 ? Math.max(4, (point.likes / maxLikes) * 100) : 0;
                      const commentsHeight =
                        point.comments > 0 ? Math.max(4, (point.comments / maxComments) * 100) : 0;
                      const interactionsHeight =
                        point.interactions > 0
                          ? Math.max(4, (point.interactions / maxInteractionBars) * 100)
                          : 0;
                      const tooltipPositionClass =
                        index <= 1
                          ? "left-0"
                          : index >= interactionsSeries.length - 2
                            ? "right-0"
                            : "left-1/2 -translate-x-1/2";
                      return (
                        <div
                          key={`${point.label}-${index}`}
                          className="group relative flex h-full flex-1 items-end gap-[2px]"
                          tabIndex={0}
                        >
                          <div
                            className={`pointer-events-none absolute bottom-[calc(100%+8px)] z-20 rounded-[10px] border border-line-strong bg-[#0b0f14]/95 px-2.5 py-2 text-[10px] text-secondary opacity-0 shadow-[0_12px_24px_rgba(0,0,0,0.35)] transition-opacity duration-150 group-hover:opacity-100 group-focus:opacity-100 ${tooltipPositionClass}`}
                          >
                            <div className="mb-1.5 text-[10px] font-semibold text-white">{point.label}</div>
                            <div className="flex items-center justify-between gap-3">
                              <span className="inline-flex items-center gap-1">
                                <span
                                  className="size-1.5 rounded-full"
                                  style={{ background: INTERACTION_CHART_COLORS.likes }}
                                />
                                Me gustas
                              </span>
                              <span className="font-semibold text-white">
                                {formatDashboardMetricValue("likes", point.likes)}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-3">
                              <span className="inline-flex items-center gap-1">
                                <span
                                  className="size-1.5 rounded-full"
                                  style={{ background: INTERACTION_CHART_COLORS.interactions }}
                                />
                                Interacciones
                              </span>
                              <span className="font-semibold text-white">
                                {formatDashboardMetricValue("contentInteractions", point.interactions)}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-3">
                              <span className="inline-flex items-center gap-1">
                                <span
                                  className="size-1.5 rounded-full"
                                  style={{ background: INTERACTION_CHART_COLORS.comments }}
                                />
                                Comentarios
                              </span>
                              <span className="font-semibold text-white">
                                {formatDashboardMetricValue("comments", point.comments)}
                              </span>
                            </div>
                          </div>
                          <div
                            className="w-1/3 rounded-t-[2px]"
                            style={{
                              height: `${likesHeight}%`,
                              background: INTERACTION_CHART_COLORS.likes,
                              opacity: 0.9,
                            }}
                          />
                          <div
                            className="w-1/3 rounded-t-[2px]"
                            style={{
                              height: `${interactionsHeight}%`,
                              background: INTERACTION_CHART_COLORS.interactions,
                              opacity: 0.85,
                            }}
                          />
                          <div
                            className="w-1/3 rounded-t-[2px]"
                            style={{
                              height: `${commentsHeight}%`,
                              background: INTERACTION_CHART_COLORS.comments,
                              opacity: 0.85,
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10px] text-muted">
                    <span>{interactionsSeries[0]?.label ?? "-"}</span>
                    <span>{interactionsSeries[interactionsSeries.length - 1]?.label ?? "-"}</span>
                  </div>
                </>
              ) : (
                <div className="flex h-[215px] items-center justify-center text-[12px] text-muted">
                  Sin datos para interacciones.
                </div>
              )}
            </div>
          </article>
        </div>

        <MonthGoalsCard
          key={`${overview.selectedPlatform}:${overview.selectedConnectionId ?? "all"}`}
          viewsValue={viewsValue}
          followersValue={followersValue}
          defaultViewsTarget={viewsTarget}
          defaultFollowersTarget={followersTarget}
          storageKey={`${overview.selectedPlatform}:${overview.selectedConnectionId ?? "all"}`}
        />
      </section>
    </div>
  );
}
