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
  
  if (platform !== "all" && connectionId) {
    params.set("connection", connectionId);
  }
  if (range !== "all" && anchor) params.set("anchor", anchor);
  
  const query = params.toString();
  return query ? `/?${query}` : "/";
}




const PLATFORM_DOT: Record<string, string> = {
  instagram: "#e1306c",
  tiktok: "#00f2ea",
};

const TOP_METRICS: Record<
  Platform,
  Array<{ key: DashboardTrendMetricKey; label: string; hint: string }>
> = {
  instagram: [
    { key: "views", label: "Vistas totales", hint: "acumulado" },
    { key: "reach", label: "Alcance", hint: "acumulado" },
    { key: "contentInteractions", label: "Interacciones", hint: "acumulado" },
    { key: "comments", label: "Comentarios", hint: "acumulado" },
    { key: "follows", label: "Nuevos Seguidores", hint: "acumulado" },
    { key: "engagementRate", label: "Engagement", hint: "del periodo" },
  ],
  tiktok: [
    { key: "views", label: "Vistas totales", hint: "acumulado" },
    { key: "likes", label: "Me gusta", hint: "acumulado" },
    { key: "comments", label: "Comentarios", hint: "acumulado" },
    { key: "shares", label: "Compartidos", hint: "acumulado" },
    { key: "follows", label: "Nuevos Seguidores", hint: "acumulado" },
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



  const viewsValue = monthGoalsOverview.performanceTotals.views ?? 0;
  const followersValue = monthGoalsOverview.performanceTotals.follows ?? 0;
  const viewsTarget = Math.max(10000, Math.round(viewsValue * 1.4));
  const followersTarget = Math.max(10, Math.round(followersValue * 2.1));

  return (
    <div className="space-y-4 py-1">
      <section className="animate-in flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-[2rem] font-extrabold leading-none tracking-tight text-foreground">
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
                  connectionId: "all",
                  anchor: selectedAnchor,
                })}
                className={`rounded-[8px] border px-2.5 py-1 text-[11px] font-medium transition-all ${
                  overview.selectedConnectionId === "all"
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

      <section className="animate-in delay-2 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        {topMetricCards.map((card) => (
          <MetricCard
            key={card.key}
            label={card.label}
            value={formatDashboardMetricValue(card.key, overview.performanceTotals[card.key])}
            hint={card.hint}
          />
        ))}
      </section>

      <section className="animate-in delay-3 grid gap-3 xl:grid-cols-[minmax(0,1fr)_280px] xl:items-start">
        <div className="min-w-0 space-y-3">
          <TrendChart
            platform={activePlatform}
            points={overview.performanceSeries}
            availability={overview.performanceAvailability}
          />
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
