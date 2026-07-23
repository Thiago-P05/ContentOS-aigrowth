"use client";

import { useId, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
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

type TrendTooltipProps = {
  active?: boolean;
  payload?: Array<{
    payload: {
      date: number;
      value: number | null;
    };
  }>;
  color: string;
  metricKey: DashboardTrendMetricKey;
  metricLabel: string;
};

function TrendTooltip({
  active,
  payload,
  color,
  metricKey,
  metricLabel,
}: TrendTooltipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;

  const title = new Date(point.date).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  return (
    <div className="min-w-[140px] rounded-lg bg-popover px-3 py-2.5 text-popover-foreground shadow-lg backdrop-blur-md">
      <div className="mb-2 font-medium text-chart-tooltip-foreground text-xs">
        {title}
      </div>
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
          <span className="text-chart-tooltip-muted text-sm">{metricLabel}</span>
        </div>
        <span className="font-medium text-chart-tooltip-foreground text-sm tabular-nums">
          {formatDashboardMetricValue(metricKey, point.value)}
        </span>
      </div>
    </div>
  );
}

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
  const gradientId = `trend-area-${useId().replaceAll(":", "")}`;

  const activeKey = observedKeys.has(selectedKey)
    ? selectedKey
    : (visibleOptions[0]?.key ?? selectedKey);

  const activeDef = getDashboardMetricDefinition(activeKey);

  const chartData = points.map((p) => {
    const observed = p.observedMetrics.includes(activeKey);
    return {
      date: new Date(p.publishedAt).getTime(),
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
        <div className="aspect-[3/1] min-h-[200px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartData}
              margin={{ top: 20, right: 20, bottom: 10, left: 0 }}
            >
              <defs>
                <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={activeDef.color}
                    stopOpacity={0.25}
                  />
                  <stop
                    offset="100%"
                    stopColor={activeDef.color}
                    stopOpacity={0}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid
                stroke="var(--chart-grid)"
                strokeDasharray="4 4"
                vertical={false}
              />
              <XAxis
                axisLine={false}
                dataKey="date"
                domain={["dataMin", "dataMax"]}
                scale="time"
                tick={{ fill: "var(--chart-label)", fontSize: 12 }}
                tickCount={5}
                tickFormatter={(value: number) =>
                  new Date(value).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  })
                }
                tickLine={false}
                tickMargin={12}
                type="number"
              />
              <YAxis
                axisLine={false}
                domain={[0, (dataMax: number) => (dataMax === 0 ? 100 : dataMax * 1.1)]}
                tick={{ fill: "var(--chart-label)", fontSize: 12 }}
                tickCount={4}
                tickFormatter={(value: number) =>
                  formatDashboardAxisValue(activeKey, value)
                }
                tickLine={false}
                tickMargin={8}
                width={56}
              />
              <Tooltip
                content={
                  <TrendTooltip
                    color={activeDef.color}
                    metricKey={activeKey}
                    metricLabel={activeDef.shortLabel}
                  />
                }
                cursor={{ stroke: "var(--chart-crosshair)", strokeWidth: 1 }}
              />
              <Area
                activeDot={{
                  fill: activeDef.color,
                  r: 5,
                  stroke: "var(--chart-background)",
                  strokeWidth: 2,
                }}
                connectNulls
                dataKey="value"
                dot={false}
                fill={`url(#${gradientId})`}
                stroke={activeDef.color}
                strokeLinecap="round"
                strokeWidth={2}
                type="monotone"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
