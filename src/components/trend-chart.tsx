"use client";

import { useState } from "react";
import {
  AreaChart,
  Area,
  Grid,
  XAxis,
  YAxis,
  ChartTooltip,
} from "@/components/ui/area-chart";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  formatDashboardAxisValue,
  formatDashboardMetricValue,
  getDashboardMetricDefinition,
  getPlatformDashboardMetricOptions,
} from "@/lib/dashboard-metrics";
import type {
  DashboardPerformanceAvailabilityStatus,
  DashboardTrendMetricKey,
  Platform,
} from "@/lib/types";

type TrendPoint = {
  label: string;
  publishedAt: string;
  isPending: boolean;
  hasObservedData: boolean;
  observedMetrics: DashboardTrendMetricKey[];
  metrics: Record<DashboardTrendMetricKey, number>;
};

const METRIC_OPTIONS_EXCLUDE = new Set<DashboardTrendMetricKey>([
  "follows",
  "followConversion",
]);

export function TrendChart({
  platform,
  points,
  availability,
}: {
  platform: Platform;
  points: TrendPoint[];
  availability?: {
    status: DashboardPerformanceAvailabilityStatus;
    message: string;
  };
}) {
  const allOptions = getPlatformDashboardMetricOptions(platform).filter(
    (o) => !METRIC_OPTIONS_EXCLUDE.has(o.key),
  );

  const observedKeys = new Set(points.flatMap((p) => p.observedMetrics));
  const options = allOptions.filter((o) => observedKeys.has(o.key));
  const fallbackOptions = allOptions.length > 0 ? allOptions : [];
  const visibleOptions = options.length > 0 ? options : fallbackOptions;

  const [selectedKey, setSelectedKey] = useState<DashboardTrendMetricKey>(
    visibleOptions[0]?.key ?? "views",
  );

  const activeKey = observedKeys.has(selectedKey)
    ? selectedKey
    : (visibleOptions[0]?.key ?? selectedKey);

  const activeDef = getDashboardMetricDefinition(activeKey);

  const chartData = points.map((p) => {
    const observed = p.observedMetrics.includes(activeKey);
    return {
      date: new Date(p.publishedAt),
      value: observed ? (p.metrics[activeKey] ?? null) : null,
    };
  });

  /* ── empty state ── */
  if (points.length === 0) {
    return (
      <Card className="relative overflow-hidden pt-0">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-px"
          style={{ background: "linear-gradient(90deg, transparent 0%, var(--line-strong) 35%, var(--line-strong) 65%, transparent 100%)" }}
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(ellipse 90% 45% at 50% -5%, rgba(255,255,255,0.09) 0%, transparent 100%)" }}
        />
        <CardHeader className="relative z-[1] flex items-center gap-2 space-y-0 border-b py-5 sm:flex-row">
          <div className="grid flex-1 gap-1">
            <CardTitle>Rendimiento diario</CardTitle>
            <CardDescription>
              {availability?.message ?? "Sin datos para el periodo seleccionado."}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="relative z-[1] flex min-h-[200px] items-center justify-center px-2 pt-4 sm:px-6 sm:pt-6">
          <p className="text-[13px] text-muted-foreground">
            {availability?.message ?? "Sin datos observados."}
          </p>
        </CardContent>
      </Card>
    );
  }

  const description =
    availability?.status === "partial"
      ? availability.message
      : `${activeDef.label} — ${points.length} puntos`;

  return (
    <Card className="relative overflow-hidden pt-0">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-px"
        style={{ background: "linear-gradient(90deg, transparent 0%, var(--line-strong) 35%, var(--line-strong) 65%, transparent 100%)" }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: "radial-gradient(ellipse 90% 45% at 50% -5%, rgba(255,255,255,0.09) 0%, transparent 100%)" }}
      />
      <CardHeader className="relative z-[1] flex items-center gap-2 space-y-0 border-b py-5 sm:flex-row">
        <div className="grid flex-1 gap-1">
          <CardTitle>Rendimiento diario</CardTitle>
          <CardDescription className="line-clamp-1">{description}</CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:ml-auto">
          {visibleOptions.map((opt) => {
            const isActive = opt.key === activeKey;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSelectedKey(opt.key)}
                className={[
                  "relative pb-1 text-[12px] font-medium transition-colors",
                  isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                ].join(" ")}
              >
                {opt.label}
                {isActive && (
                  <span className="absolute inset-x-0 bottom-0 h-px bg-foreground" />
                )}
              </button>
            );
          })}
        </div>
      </CardHeader>

      <CardContent className="relative z-[1] px-2 pt-4 sm:px-6 sm:pt-6">
        <AreaChart
          data={chartData}
          xDataKey="date"
          aspectRatio="3 / 1"
          margin={{ top: 20, right: 20, bottom: 40, left: 56 }}
        >
          <Grid horizontal />
          <Area
            dataKey="value"
            fill={activeDef.color}
            stroke={activeDef.color}
            fillOpacity={0.25}
            strokeWidth={2}
          />
          <XAxis numTicks={5} />
          <YAxis
            numTicks={4}
            formatValue={(v) => formatDashboardAxisValue(activeKey, v)}
          />
          <ChartTooltip
            rows={(point) => [
              {
                color: activeDef.color,
                label: activeDef.shortLabel,
                value: formatDashboardMetricValue(
                  activeKey,
                  point.value as number | null,
                ),
              },
            ]}
          />
        </AreaChart>
      </CardContent>
    </Card>
  );
}
