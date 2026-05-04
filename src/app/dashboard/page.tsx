import Link from "next/link";
import {
  DASHBOARD_RANGE_OPTIONS,
  normalizeDashboardAnchor,
  normalizeDashboardRange,
} from "@/lib/dashboard-range";
import { ContentDataTable } from "@/components/content-data-table";
import { DashboardDateFilter } from "@/components/dashboard-date-filter";
import { DashboardSectionCards } from "@/components/dashboard-section-cards";
import { PlatformIcon } from "@/components/platform-icon";
import { SetupChecklist } from "@/components/setup-checklist";
import { SyncButton } from "@/components/sync-button";
import { TrendChart } from "@/components/trend-chart";
import { Badge } from "@/components/ui/badge";
import {
  formatDashboardMetricValue,
  getDashboardMetricDefinition,
} from "@/lib/dashboard-metrics";
import { formatRelative } from "@/lib/format";
import { PLATFORM_OPTIONS } from "@/lib/platforms";
import { requireAllowedPageUser } from "@/lib/server-auth";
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
  return query ? `/dashboard?${query}` : "/dashboard";
}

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
    { key: "profileVisits", label: "Visitas Perfil", hint: "acumulado" },
    { key: "engagementRate", label: "Engagement", hint: "del periodo" },
    { key: "profileCtr", label: "CTR Perfil", hint: "% del alcance" },
    { key: "followConversion", label: "Conv. Seguidores", hint: "% de visitas" },
  ],
  tiktok: [
    { key: "views", label: "Vistas totales", hint: "acumulado" },
    { key: "likes", label: "Me gusta", hint: "acumulado" },
    { key: "comments", label: "Comentarios", hint: "acumulado" },
    { key: "shares", label: "Compartidos", hint: "acumulado" },
    { key: "follows", label: "Nuevos Seguidores", hint: "acumulado" },
  ],
};

const SIDEBAR_METRICS: Record<Platform, DashboardTrendMetricKey[]> = {
  instagram: ["engagementRate", "profileCtr", "followConversion"],
  tiktok: [],
};

function getFilterLinkClass(isActive: boolean) {
  return [
    "relative inline-flex items-center gap-1.5 pb-1 text-[12px] font-medium transition-colors",
    isActive ? "text-foreground" : "text-secondary hover:text-foreground",
  ].join(" ");
}

function ActiveUnderline() {
  return <span className="absolute inset-x-0 bottom-0 h-px bg-neutral-500" />;
}

export default async function DashboardPage({ searchParams }: PageProps) {
  await requireAllowedPageUser();

  const params = await searchParams;
  const selectedRange = normalizeDashboardRange(params.range);
  const selectedPlatform =
    params.platform === "tiktok" ? params.platform : "instagram";
  const selectedAnchor = normalizeDashboardAnchor(params.anchor);

  const overview = await getDashboardOverview(
    selectedRange,
    selectedPlatform,
    params.connection ?? null,
    selectedAnchor,
  );

  const hasSetupIssues =
    overview.missingEnv.length > 0 || overview.setupIssues.length > 0;
  const activeAnchor = overview.selectedAnchor ?? selectedAnchor;
  const currentDataAnchor = overview.latestDataAnchor ?? activeAnchor;
  const activePlatform = (
    overview.selectedPlatform === "all" ? "instagram" : overview.selectedPlatform
  ) as Platform;

  const sidebarKeys = new Set(SIDEBAR_METRICS[activePlatform]);

  const allCards = TOP_METRICS[activePlatform].map((card) => {
    const current = overview.performanceTotals[card.key];
    let comparison: { value: number; label?: string } | null = null;

    const isSidebarMetric = sidebarKeys.has(card.key);
    const isFollows = card.key === "follows";

    if (isFollows || isSidebarMetric) {
      // Month-over-month comparison for sidebar metrics and "Nuevos Seguidores"
      const previousMonth = overview.previousMonthTotals[card.key];
      if (
        typeof current === "number" &&
        Number.isFinite(current) &&
        current !== 0
      ) {
        if (typeof previousMonth === "number" && Number.isFinite(previousMonth)) {
          if (previousMonth === 0) {
            comparison = { value: 100, label: "vs. mes ant." };
          } else {
            const delta = ((current - previousMonth) / previousMonth) * 100;
            comparison = { value: delta, label: "vs. mes ant." };
          }
        } else {
          // No previous month data available
          comparison = { value: 0, label: "sin datos ant." };
        }
      }
    } else {
      const previous = overview.previousPeriodTotals[card.key];
      if (
        typeof current === "number" &&
        Number.isFinite(current) &&
        current !== 0
      ) {
        if (typeof previous === "number" && Number.isFinite(previous)) {
          if (previous === 0) {
            comparison = { value: 100, label: "vs. periodo ant." };
          } else {
            const delta = ((current - previous) / previous) * 100;
            comparison = { value: delta, label: "vs. periodo ant." };
          }
        } else {
          // No previous period data available
          comparison = { value: 0, label: "sin datos ant." };
        }
      }
    }

    return {
      ...card,
      value: formatDashboardMetricValue(card.key, current),
      accentColor: getDashboardMetricDefinition(card.key).color,
      comparison,
    };
  });

  const mainCards = allCards.filter((card) => !sidebarKeys.has(card.key));
  const sidebarCards = allCards.filter((card) => sidebarKeys.has(card.key));

  const latestRun = overview.lastSyncRuns[0] ?? null;

  return (
    <div className="@container/main flex w-full flex-col">
      <div className="flex flex-col gap-4 md:gap-6">
        {hasSetupIssues ? (
          <SetupChecklist
            missingEnv={overview.missingEnv}
            setupIssues={overview.setupIssues}
          />
        ) : null}

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <div className="flex items-center gap-4">
              {PLATFORM_OPTIONS.filter((o) => o.value !== "all").map((option) => {
                const isActive = option.value === overview.selectedPlatform;
                return (
                  <Link
                    key={option.value}
                    href={getDashboardHref({
                      range: selectedRange,
                      platform: option.value,
                      connectionId: null,
                      anchor: activeAnchor,
                    })}
                    className={getFilterLinkClass(isActive)}
                  >
                    <PlatformIcon platform={option.value} />
                    {option.label}
                    {isActive ? <ActiveUnderline /> : null}
                  </Link>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-4">
              {DASHBOARD_RANGE_OPTIONS.map((option) => {
                const isActive = option.value === selectedRange;
                return (
                  <Link
                    key={option.value}
                    href={getDashboardHref({
                      range: option.value,
                      platform: overview.selectedPlatform,
                      connectionId: overview.selectedConnectionId,
                      anchor: activeAnchor,
                    })}
                    className={getFilterLinkClass(isActive)}
                  >
                    {option.label}
                    {isActive ? <ActiveUnderline /> : null}
                  </Link>
                );
              })}
            </div>

            <div className="ml-auto flex items-center gap-2">
              {latestRun ? (
                <Badge variant="secondary" className="hidden sm:inline-flex">
                  {formatRelative(latestRun.startedAt)}
                </Badge>
              ) : null}
              <SyncButton
                enabled={overview.configured}
                platform={selectedPlatform}
                connectionId={overview.selectedConnectionId}
                label="Sync"
              />
            </div>
          </div>

          <DashboardDateFilter
            range={selectedRange}
            selectedAnchor={activeAnchor}
            currentAnchor={currentDataAnchor}
          />

          {overview.availableConnections.length > 1 ? (
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-[11px] font-medium text-secondary">
                Cuenta:
              </span>
              <Link
                href={getDashboardHref({
                  range: selectedRange,
                  platform: overview.selectedPlatform,
                  connectionId: "all",
                  anchor: activeAnchor,
                })}
                className={getFilterLinkClass(overview.selectedConnectionId === "all")}
              >
                Todas
                {overview.selectedConnectionId === "all" ? <ActiveUnderline /> : null}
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
                      anchor: activeAnchor,
                    })}
                    className={getFilterLinkClass(isActive)}
                  >
                    {connection.accountUsername ??
                      connection.displayName ??
                      connection.accountExternalId}
                    {isActive ? <ActiveUnderline /> : null}
                  </Link>
                );
              })}
            </div>
          ) : null}
        </div>

        <DashboardSectionCards cards={mainCards} />

        <div className="grid grid-cols-2 gap-8 px-3 @xl/main:grid-cols-3 @5xl/main:grid-cols-6">
          <div className="col-span-full @xl/main:col-span-2 @5xl/main:col-span-5">
            <TrendChart
              platform={activePlatform}
              points={overview.performanceSeries}
              availability={overview.performanceAvailability}
            />
          </div>
          {sidebarCards.length > 0 ? (
            <div className="col-span-full @xl/main:col-span-1 @5xl/main:col-span-1">
              <div className="relative h-full">
                <div className="relative h-full overflow-hidden rounded-xl bg-card shadow-[var(--shadow-card)]">
                  {/* Top glow border line */}
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 h-px"
                    style={{
                      background:
                        "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.75) 35%, rgba(255,255,255,0.75) 65%, transparent 100%)",
                    }}
                  />
                  {/* Radial spotlight from top */}
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        "radial-gradient(ellipse 90% 65% at 50% -5%, rgba(255,255,255,0.13) 0%, transparent 100%)",
                    }}
                  />
                  {/* Metrics */}
                  <div className="relative z-[1] flex h-full flex-col justify-evenly gap-4 px-5 py-8">
                    {sidebarCards.map((card) => {
                      const comp = card.comparison;
                      const compUp = comp && comp.value > 0;
                      const compDown = comp && comp.value < 0;
                      const compIsZero = comp && comp.value === 0;
                      const compLabel = comp
                        ? compIsZero && comp.label
                          ? comp.label
                          : `${compUp ? "+" : ""}${comp.value.toFixed(1)}%`
                        : null;

                      return (
                        <div key={card.key} className="flex flex-col items-center gap-2 text-center">
                          <p className="text-[12px] font-medium text-muted-foreground">{card.label}</p>
                          <p className="text-[2.25rem] font-bold leading-none tracking-[-0.04em] tabular-nums text-foreground/80">
                            {card.value}
                          </p>
                          {compLabel ? (
                            <span
                              className={`text-[11px] font-medium ${
                                compUp
                                  ? "text-emerald-400"
                                  : compDown
                                    ? "text-red-400"
                                    : "text-neutral-400"
                              }`}
                            >
                              {compLabel}
                            </span>
                          ) : card.hint ? (
                            <p className="text-[11px] text-muted-foreground/60">{card.hint}</p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {overview.topContent.length > 0 ? (
          <div>
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-secondary">
              Top contenido
            </p>
            <ContentDataTable items={overview.topContent} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
