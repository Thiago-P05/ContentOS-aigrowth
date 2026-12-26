"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { SegmentedSelector } from "@/components/segmented-selector";
import { DashboardFilterSelector } from "@/components/dashboard-filter-selector";
import { DashboardSectionCards } from "@/components/dashboard-section-cards";
import { SyncButton } from "@/components/sync-button";
import { SetupChecklist } from "@/components/setup-checklist";
import { loadDashboardView } from "./actions";
import { buildDashboardCards } from "@/lib/dashboard-cards";
import { buildDashboardHref } from "@/lib/dashboard-links";
import {
  createDashboardOverviewCache,
  type DashboardOverviewCache,
  type DashboardOverviewRequest,
} from "@/lib/dashboard-overview-cache";
import {
  DASHBOARD_SYNC_REFRESH_PARAM,
  stripDashboardSyncRefreshParam,
} from "@/lib/dashboard-refresh";
import type { DashboardView } from "@/lib/dashboard-view";
import { YOUTUBE_CHANNEL_TOTALS_NOTE } from "@/lib/content-media";
import { formatAccountName } from "@/lib/format";
import { getPlatformLabel, PLATFORM_OPTIONS } from "@/lib/platforms";
import type { DashboardRange, DashboardTrendMetricKey, Platform } from "@/lib/types";

function ChartSkeleton({ className }: { className: string }) {
  return (
    <div
      className={`animate-pulse bg-surface-elevated/30 ${className}`}
      aria-hidden
    />
  );
}

const MetricAreaChart = dynamic(
  () =>
    import("@/components/metric-area-chart").then((mod) => mod.MetricAreaChart),
  {
    loading: () => (
      <ChartSkeleton className="h-[280px] border-t border-border" />
    ),
  },
);

const PlatformSplitChart = dynamic(
  () =>
    import("@/components/platform-split-chart").then(
      (mod) => mod.PlatformSplitChart,
    ),
  {
    loading: () => <ChartSkeleton className="h-[200px]" />,
  },
);

const FollowersSparklineCard = dynamic(
  () =>
    import("@/components/followers-sparkline-card").then(
      (mod) => mod.FollowersSparklineCard,
    ),
  {
    loading: () => <ChartSkeleton className="h-[200px]" />,
  },
);

const AccountViewsChart = dynamic(
  () =>
    import("@/components/account-views-chart").then(
      (mod) => mod.AccountViewsChart,
    ),
  {
    loading: () => <ChartSkeleton className="h-[200px]" />,
  },
);

const ContentFormatPerformanceChart = dynamic(
  () =>
    import("@/components/content-format-performance-chart").then(
      (mod) => mod.ContentFormatPerformanceChart,
    ),
  {
    loading: () => <ChartSkeleton className="h-[200px]" />,
  },
);

const ContentDataTable = dynamic(
  () =>
    import("@/components/content-data-table").then(
      (mod) => mod.ContentDataTable,
    ),
  {
    loading: () => (
      <ChartSkeleton className="h-[320px] border-t border-border" />
    ),
  },
);

type Props = {
  view: DashboardView;
  activePlatform: Platform;
  selectedRange: DashboardRange;
  requestedAnchor: string | null;
  requestedConnectionId: string | null;
};

const PERIOD_OPTIONS: { label: string; value: DashboardRange }[] = [
  { label: "30 Dias", value: "last30" },
  { label: "60 Dias", value: "last60" },
  { label: "90 Dias", value: "last90" },
];

export function DashboardClient({
  view,
  activePlatform: initialPlatform,
  selectedRange,
  requestedAnchor,
  requestedConnectionId,
}: Props) {
  // Stable for the lifetime of this dashboard; useState runs its initializer
  // once and keeps the cache out of render-time ref access.
  const [cache] = useState<DashboardOverviewCache>(() =>
    createDashboardOverviewCache(loadDashboardView),
  );

  const [currentView, setCurrentView] = useState<DashboardView>(view);
  const [activePlatform, setActivePlatform] = useState<Platform>(initialPlatform);
  const [selectedMetric, setSelectedMetric] = useState<DashboardTrendMetricKey>(
    () => buildDashboardCards(view, initialPlatform)[0]?.key ?? "views",
  );
  const [pendingPlatform, setPendingPlatform] = useState<Platform | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const activePlatformRef = useRef<Platform>(initialPlatform);
  const requestIdRef = useRef(0);
  const platformAtLastServerViewRef = useRef<Platform>(initialPlatform);

  // The sync refresh navigates with an internal marker so Next cannot reuse
  // the already-streamed payload (vercel/next.js#99028). Remove it from the
  // address bar only after the fresh overview has been committed.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const cleanHref = stripDashboardSyncRefreshParam(window.location.href);
    if (cleanHref === window.location.href) return;
    window.history.replaceState(null, "", cleanHref);
  }, [view]);

  // A server render (sync, range, account, first load) is authoritative: it
  // resets local state and re-seeds the client cache for its exact request.
  // The first mount already starts from the server props, so it only seeds the
  // cache; clearing/invalidating on mount would swallow an immediate click.
  const hasAppliedServerViewRef = useRef(false);
  useEffect(() => {
    const serverRequest: DashboardOverviewRequest = {
      range: selectedRange,
      platform: initialPlatform,
      connectionId: requestedConnectionId,
      anchor: requestedAnchor,
    };

    if (!hasAppliedServerViewRef.current) {
      hasAppliedServerViewRef.current = true;
      cache.prime(serverRequest, view);
      return;
    }

    cache.clear();
    cache.prime(serverRequest, view);

    const platformChanged =
      platformAtLastServerViewRef.current !== initialPlatform;
    platformAtLastServerViewRef.current = initialPlatform;

    requestIdRef.current += 1;
    activePlatformRef.current = initialPlatform;
    setCurrentView(view);
    setActivePlatform(initialPlatform);
    setPendingPlatform(null);
    setSwitchError(null);

    if (platformChanged) {
      setSelectedMetric(
        buildDashboardCards(view, initialPlatform)[0]?.key ?? "views",
      );
    }
  }, [
    cache,
    initialPlatform,
    requestedAnchor,
    requestedConnectionId,
    selectedRange,
    view,
  ]);

  function requestForPlatform(platform: Platform): DashboardOverviewRequest {
    // Switching platform keeps the range and resets the account filter, the
    // same URL contract the server navigation used before.
    return { range: selectedRange, platform, connectionId: null, anchor: null };
  }

  function commitPlatform(platform: Platform, nextView: DashboardView) {
    const changed = activePlatformRef.current !== platform;
    activePlatformRef.current = platform;
    platformAtLastServerViewRef.current = platform;
    setActivePlatform(platform);
    setCurrentView(nextView);
    setPendingPlatform(null);
    setSwitchError(null);

    if (changed) {
      setSelectedMetric(
        buildDashboardCards(nextView, platform)[0]?.key ?? "views",
      );
    }

    if (typeof window !== "undefined") {
      // A post-sync navigation owns the address bar until its fresh payload
      // commits; don't overwrite the marker with a switch that is about to be
      // replaced by the server render.
      const params = new URLSearchParams(window.location.search);
      if (!params.has(DASHBOARD_SYNC_REFRESH_PARAM)) {
        const href = buildDashboardHref({
          range: selectedRange,
          platform,
          connectionId: null,
        });
        window.history.replaceState(null, "", href);
      }
    }
  }

  function selectPlatform(platform: Platform) {
    if (platform === activePlatformRef.current) {
      // Clicking the current platform cancels a pending switch back to it.
      requestIdRef.current += 1;
      setPendingPlatform(null);
      return;
    }

    const request = requestForPlatform(platform);
    const cached = cache.peek(request);

    if (cached) {
      requestIdRef.current += 1;
      commitPlatform(platform, cached);
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setPendingPlatform(platform);
    setSwitchError(null);

    void cache
      .load(request)
      .then((nextView) => {
        if (requestIdRef.current !== requestId) {
          return;
        }
        commitPlatform(platform, nextView);
      })
      .catch(() => {
        if (requestIdRef.current !== requestId) {
          return;
        }
        setPendingPlatform(null);
        setSwitchError(
          `No se pudo cargar ${getPlatformLabel(platform)}. Reintenta.`,
        );
      });
  }

  function prefetchPlatform(platform: Platform) {
    if (platform === activePlatformRef.current) {
      return;
    }

    const request = requestForPlatform(platform);
    if (cache.peek(request)) {
      return;
    }

    // Intent only (hover/focus): at most the two non-active platforms can be
    // warmed, never an automatic sweep of every platform on mount.
    void cache.load(request).catch(() => {});
  }

  const cards = buildDashboardCards(currentView, activePlatform);
  const hasSetupIssues =
    currentView.missingEnv.length > 0 || currentView.setupIssues.length > 0;

  const platformOptions = PLATFORM_OPTIONS.filter(
    (option) => option.value !== "all",
  ).map((option) => ({ label: option.label, value: option.value }));

  // Account options for the active platform — only shown when multiple exist.
  const platformConnections = currentView.availableConnections.filter(
    (connection) => connection.platform === activePlatform,
  );
  const accountOptions: { label: string; value: string }[] =
    platformConnections.length > 1
      ? [
          { label: "Todas", value: "all" },
          ...platformConnections.map((connection) => ({
            label: formatAccountName(
              connection.accountUsername ?? connection.displayName,
              connection.accountExternalId,
            ),
            value: connection.id,
          })),
        ]
      : [];

  const activeConnectionId = currentView.selectedConnectionId ?? "all";

  return (
    <div
      className="flex w-full flex-col gap-0"
      aria-busy={pendingPlatform !== null}
      data-dashboard-platform={activePlatform}
    >
      {hasSetupIssues ? (
        <div className="mb-4">
          <SetupChecklist
            missingEnv={currentView.missingEnv}
            setupIssues={currentView.setupIssues}
          />
        </div>
      ) : null}

      {/* ── Filter bar ── */}
      <div className="mb-6 flex items-center justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <DashboardFilterSelector
            options={platformOptions}
            active={activePlatform}
            pendingValue={pendingPlatform}
            buildHref={(value) =>
              buildDashboardHref({
                range: selectedRange,
                platform: value as Platform,
                connectionId: null,
              })
            }
            onIntent={(value) => prefetchPlatform(value as Platform)}
            onSelect={(value) => selectPlatform(value as Platform)}
          />

          {accountOptions.length > 0 ? (
            <SegmentedSelector
              options={accountOptions}
              active={activeConnectionId}
              buildHref={(value) =>
                buildDashboardHref({
                  range: selectedRange,
                  platform: activePlatform,
                  connectionId: value,
                })
              }
            />
          ) : null}

          <SegmentedSelector
            options={PERIOD_OPTIONS}
            active={selectedRange}
            buildHref={(value) =>
              buildDashboardHref({
                range: value as DashboardRange,
                platform: activePlatform,
                connectionId: activeConnectionId,
              })
            }
          />

          {switchError ? (
            <p role="status" className="text-body-sm text-danger">
              {switchError}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center [&_button]:shadow-float">
          <SyncButton
            enabled={currentView.configured}
            platform={activePlatform}
            connectionId={currentView.selectedConnectionId}
            mode="dashboard"
            label="Sync"
          />
        </div>
      </div>

      {activePlatform === "youtube" ? (
        <p
          className="mb-4 text-caption leading-5 text-muted-foreground"
          data-testid="youtube-channel-totals-note"
        >
          {YOUTUBE_CHANNEL_TOTALS_NOTE}
        </p>
      ) : null}

      {/* ── Stitched slab: stat cards, chart, secondary charts and table share
             their edges, so the radius belongs to the outer silhouette. ── */}
      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-float">
        <DashboardSectionCards
          cards={cards}
          selectedMetric={selectedMetric}
          onMetricChange={setSelectedMetric}
        />

        <MetricAreaChart
          metric={selectedMetric}
          points={currentView.performanceSeries}
          platform={activePlatform}
        />

        <div className="grid grid-cols-1 border-t border-border md:grid-cols-4">
          <PlatformSplitChart
            performanceTotals={currentView.performanceTotals}
            platform={activePlatform}
            platformBreakdown={currentView.platformBreakdown}
          />
          <FollowersSparklineCard
            follows={currentView.performanceTotals.follows}
            previousFollows={currentView.previousPeriodTotals.follows}
            series={currentView.performanceSeries}
          />
          <AccountViewsChart
            performanceTotals={currentView.performanceTotals}
            platform={activePlatform}
            availableConnections={currentView.availableConnections}
            selectedConnectionId={currentView.selectedConnectionId}
            connectionViewTotals={currentView.connectionViewTotals}
          />
          <ContentFormatPerformanceChart
            performance={currentView.contentFormatPerformance}
          />
        </div>

        <ContentDataTable items={currentView.topContent} />
      </div>
    </div>
  );
}
