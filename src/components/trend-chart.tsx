"use client";

import { useState } from "react";
import {
  formatDashboardAxisValue,
  formatDashboardMetricValue,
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

type CoordinatePoint = {
  x: number;
  y: number;
  value: number;
  observed: boolean;
};

const X_TICK_LIMIT = 6;
const X_TICK_SHOW_ALL_LIMIT = 12;
const Y_TICK_STEPS = 4;

const METRIC_OPTIONS: Array<{
  key: DashboardTrendMetricKey;
  label: string;
  shortLabel: string;
  color: string;
}> = [
  { key: "views", label: "Views", shortLabel: "Views", color: "var(--color-views)" },
  { key: "reach", label: "Alcance", shortLabel: "Reach", color: "var(--color-reach)" },
  { key: "contentInteractions", label: "Interacciones", shortLabel: "Inter.", color: "var(--color-inter)" },
  { key: "profileVisits", label: "Visitas perfil", shortLabel: "Perfil", color: "var(--color-profile)" },
  { key: "linkClicks", label: "Clics link", shortLabel: "Clicks", color: "var(--color-links)" },
  { key: "comments", label: "Comentarios", shortLabel: "Com.", color: "var(--color-comments)" },
  { key: "likes", label: "Likes", shortLabel: "Likes", color: "var(--color-likes)" },
  { key: "shares", label: "Compartidos", shortLabel: "Share", color: "var(--color-shares)" },
  { key: "saves", label: "Guardados", shortLabel: "Save", color: "var(--color-saves)" },
  { key: "avgWatchTimeMs", label: "Retencion", shortLabel: "Ret.", color: "var(--color-retention)" },
  { key: "skipRate", label: "Omision", shortLabel: "Skip", color: "var(--color-skip)" },
];

function buildCurvedLine(points: CoordinatePoint[]) {
  if (points.length < 2) {
    return points.length === 1
      ? "M " + points[0]!.x + " " + points[0]!.y
      : "";
  }

  let path = "M " + points[0]!.x + " " + points[0]!.y;

  for (let index = 0; index < points.length - 1; index += 1) {
    const current = points[index]!;
    const next = points[index + 1]!;
    const controlX = (current.x + next.x) / 2;
    path +=
      " C " +
      controlX +
      " " +
      current.y +
      ", " +
      controlX +
      " " +
      next.y +
      ", " +
      next.x +
      " " +
      next.y;
  }

  return path;
}

function splitObservedSegments(points: CoordinatePoint[]) {
  const segments: CoordinatePoint[][] = [];
  let currentSegment: CoordinatePoint[] = [];

  for (const point of points) {
    if (point.observed) {
      currentSegment.push(point);
      continue;
    }

    if (currentSegment.length > 0) {
      segments.push(currentSegment);
      currentSegment = [];
    }
  }

  if (currentSegment.length > 0) {
    segments.push(currentSegment);
  }

  return segments;
}

function formatMetricValue(metricKey: DashboardTrendMetricKey, value: number) {
  return formatDashboardMetricValue(metricKey, value);
}

function pointValueText(point: TrendPoint, metricKey: DashboardTrendMetricKey) {
  if (point.observedMetrics.includes(metricKey)) {
    return formatMetricValue(metricKey, point.metrics[metricKey]);
  }

  return point.isPending ? "Pend." : "Sin dato";
}


function formatAxisTick(metricKey: DashboardTrendMetricKey, value: number) {
  return formatDashboardAxisValue(metricKey, value);
}













function buildTickIndices(total: number, limit = X_TICK_LIMIT) {
  if (total <= 0) {
    return [] as number[];
  }

  if (total <= limit) {
    return Array.from({ length: total }, (_, index) => index);
  }

  const step = (total - 1) / (limit - 1);
  const indices = Array.from({ length: limit }, (_, index) =>
    Math.round(index * step),
  );

  return [...new Set(indices)].sort((left, right) => left - right);
}

function formatDateLabelFromPublishedAt(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "Sin fecha";
  }

  const day = String(parsed.getUTCDate()).padStart(2, "0");
  const month = String(parsed.getUTCMonth() + 1).padStart(2, "0");
  return `${day}/${month}`;
}

function getPointAxisLabel(point: TrendPoint) {
  const label = point.label?.trim();
  if (label) {
    return label;
  }
  return formatDateLabelFromPublishedAt(point.publishedAt);
}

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
  const [selectedMetric, setSelectedMetric] =
    useState<DashboardTrendMetricKey>("views");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const metricOptions = getPlatformDashboardMetricOptions(platform);
  const displayOptions =
    platform === "instagram" && !metricOptions.some((option) => option.key === "comments")
      ? [...metricOptions, METRIC_OPTIONS.find((option) => option.key === "comments")!]
      : metricOptions.length > 0
        ? metricOptions
        : METRIC_OPTIONS;
  const filteredDisplayOptions = displayOptions.filter(
    (option) => option.key !== "follows" && option.key !== "followConversion",
  );
  const observedMetricKeys = filteredDisplayOptions.filter((option) =>
    points.some((point) => point.observedMetrics.includes(option.key)),
  ).map((option) => option.key);
  const activeMetricKey = observedMetricKeys.includes(selectedMetric)
    ? selectedMetric
    : observedMetricKeys[0] ?? filteredDisplayOptions[0]?.key ?? selectedMetric;

  if (points.length === 0) {
    return (
      <article className="glass-panel relative overflow-hidden rounded-[var(--r-lg)] p-5 sm:p-6">
        <p className="font-mono text-[9px] uppercase tracking-[0.32em] text-secondary">
          Alcance & Visibilidad
        </p>
        <p className="mt-2 text-[1.4rem] font-bold tracking-tight text-foreground">
          Evolucion del rendimiento
        </p>
        <div className="mt-5 flex min-h-56 items-center justify-center rounded-[var(--r-md)] border border-dashed border-line text-[13px] text-muted">
          {availability?.message ?? "Sin datos observados para este periodo."}
        </div>
      </article>
    );
  }
  const selectedOption = filteredDisplayOptions.find((option) => option.key === activeMetricKey) ?? filteredDisplayOptions[0] ?? METRIC_OPTIONS[0]!;
  const chartLeft = 1.5;
  const chartTop = 2;
  const chartBottom = 30;
  const chartRight = 90.5;
  const chartAxisLabelX = 98.8;
  const chartWidth = chartRight - chartLeft;
  const chartHeight = chartBottom - chartTop;

  const step =
    points.length === 1
      ? chartWidth
      : chartWidth / Math.max(points.length - 1, 1);

  const observedValues = points
    .filter((point) => point.observedMetrics.includes(selectedOption.key))
    .map((point) => point.metrics[selectedOption.key]);
  const rawMax = Math.max(...observedValues, 0);
  const yMax = rawMax > 0 ? rawMax * 1.15 : 1;

  const coordinates: CoordinatePoint[] = points.map((point, index) => {
    const isExplicitlyObserved = point.observedMetrics.includes(selectedOption.key);
    const observed = isExplicitlyObserved;
    const value = isExplicitlyObserved ? point.metrics[selectedOption.key] : 0;

    return {
      observed,
      x:
        points.length === 1
          ? chartLeft + chartWidth / 2
          : chartLeft + (index / (points.length - 1)) * chartWidth,
      y:
        observed && yMax > 0
          ? chartBottom - (value / yMax) * chartHeight
          : chartBottom,
      value,
    };
  });

  const segments = splitObservedSegments(coordinates);
  const hoveredPoint = hoveredIndex === null ? null : points[hoveredIndex] ?? null;
  const hoveredCoordinate =
    hoveredIndex === null ? null : coordinates[hoveredIndex] ?? null;
  const xTickIndices =
    points.length <= X_TICK_SHOW_ALL_LIMIT
      ? Array.from({ length: points.length }, (_, index) => index)
      : buildTickIndices(points.length);
  const xTicks = xTickIndices.map((index) => ({
    x: coordinates[index]!.x,
    label: getPointAxisLabel(points[index]!),
    index,
  }));
  const yTicks = Array.from({ length: Y_TICK_STEPS + 1 }, (_, index) => {
    const ratio = index / Y_TICK_STEPS;
    const value = yMax * (1 - ratio);

    return {
      value,
      y: chartTop + ratio * chartHeight,
    };
  });
  const gradientId = `chart-gradient-${selectedOption.key}`;

  const sparseHint =
    observedValues.length <= 1
      ? " Todavia hay pocos puntos observados para trazar una curva completa."
      : "";
  const description =
    (availability?.status === "partial"
      ? availability.message
      : "Cada punto representa un valor diario observado real.") + sparseHint;

  const firstPendingIndex = points.findIndex((point) => point.isPending);
  const pendingStartX =
    firstPendingIndex >= 0
      ? Math.max(chartLeft, coordinates[firstPendingIndex]!.x - step / 2)
      : null;

  return (
    <article className="glass-panel relative overflow-hidden rounded-[var(--r-lg)] p-5 sm:p-6">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <p className="font-mono text-[9px] uppercase tracking-[0.32em] text-secondary mb-1">
            Alcance & Visibilidad
          </p>
          <p className="mt-1 text-[1.4rem] font-bold tracking-tight text-foreground">
            Evolucion del rendimiento
          </p>
          <p className="mt-2 text-[12px] text-muted">{description}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {filteredDisplayOptions.map((option) => {
            const isActive = selectedOption.key === option.key;
            const isObserved = observedMetricKeys.includes(option.key);

            return (
              <button
                key={option.key}
                type="button"
                disabled={!isObserved}
                onClick={() => setSelectedMetric(option.key)}
                className={[
                  "px-1 py-1.5 text-[11.5px] transition-colors border-b-2 font-medium tracking-tight whitespace-nowrap",
                  isActive
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted hover:text-foreground",
                  !isObserved ? "cursor-not-allowed opacity-40 hover:text-muted" : "",
                ].join(" ")}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 rounded-[var(--r-md)] border border-line bg-surface px-0 pb-2 pt-2 sm:px-0 sm:pb-3 sm:pt-3">
        <div className="relative">
          {hoveredPoint && hoveredCoordinate ? (
            <div
              className="pointer-events-none absolute z-10 rounded-[12px] border px-3 py-2 shadow-[0_12px_36px_rgba(0,0,0,0.5)]"
              style={{
                left: String(hoveredCoordinate.x) + "%",
                top: "6%",
                transform: "translate(-50%, 0)",
                background: "#1A1A1A",
                borderColor: "rgba(255,255,255,0.08)",
              }}
            >
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-secondary/70">
                {hoveredPoint.label}
              </p>
              <div className="mt-2 flex items-center gap-2 text-[12px]">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: selectedOption.color }}
                />
                <span className="text-muted">{selectedOption.shortLabel}</span>
                <span
                  className={[
                    "ml-auto",
                    hoveredPoint.observedMetrics.includes(selectedOption.key)
                      ? "text-foreground"
                      : "text-muted",
                  ].join(" ")}
                >
                  {pointValueText(hoveredPoint, selectedOption.key)}
                </span>
              </div>
            </div>
          ) : null}

          <svg viewBox="0 0 100 32" className="h-[23rem] w-full overflow-visible">
            <defs>
              <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={selectedOption.color} stopOpacity="0.20" />
                <stop offset="85%" stopColor={selectedOption.color} stopOpacity="0.03" />
              </linearGradient>
            </defs>
            {yTicks.map((tick, index) => (
              <line
                key={`y-grid-${index}`}
                x1="0"
                x2={chartRight}
                y1={tick.y}
                y2={tick.y}
                stroke="rgba(255,255,255,0.03)"
                strokeWidth={index === Y_TICK_STEPS ? "0.2" : "0.16"}
              />
            ))}

            <line
              x1={chartRight}
              x2={chartRight}
              y1={chartTop}
              y2={chartBottom}
              stroke="rgba(255,255,255,0.07)"
              strokeWidth="0.16"
            />

            {yTicks.map((tick, index) => (
              <text
                key={`y-label-${index}`}
                x={chartAxisLabelX}
                y={tick.y + 0.35}
                textAnchor="end"
                className="fill-muted"
                fontSize="1.35"
              >
                {formatAxisTick(selectedOption.key, tick.value)}
              </text>
            ))}

            {pendingStartX !== null ? (
              <>
                <rect
                  x={pendingStartX}
                  y={chartTop}
                  width={chartRight - pendingStartX}
                  height={chartBottom - chartTop}
                  fill="rgba(255,255,255,0.015)"
                />
                <line
                  x1={pendingStartX}
                  x2={pendingStartX}
                  y1={chartTop}
                  y2={chartBottom}
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="0.18"
                  strokeDasharray="0.6 0.5"
                />
              </>
            ) : null}

            {segments.map((segment, segmentIndex) => {
              const linePath = buildCurvedLine(segment);

              if (!linePath) {
                return null;
              }

              const first = segment[0]!;
              const last = segment[segment.length - 1]!;
              const areaPath =
                linePath +
                " L " +
                last.x +
                " " +
                chartBottom +
                " L " +
                first.x +
                " " +
                chartBottom +
                " Z";

              return (
                <g key={selectedOption.key + "-segment-" + segmentIndex}>
                  {segment.length > 1 ? (
                    <path
                      d={areaPath}
                      fill={`url(#${gradientId})`}
                    />
                  ) : null}
                  <path
                    d={linePath}
                    fill="none"
                    stroke={selectedOption.color}
                    style={{ strokeWidth: "0.22" }}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              );
            })}

            {coordinates.map((point, index) => {
              if (!point.observed) {
                return null;
              }

              return (
                <circle
                  key={selectedOption.key + "-point-" + index}
                  cx={point.x}
                  cy={point.y}
                  r={hoveredIndex === index ? "0.42" : "0.3"}
                  fill={selectedOption.color}
                  stroke="rgba(0,0,0,0.35)"
                  strokeWidth="0.08"
                />
              );
            })}

            {hoveredCoordinate ? (
              <g>
                <line
                  x1={hoveredCoordinate.x}
                  x2={hoveredCoordinate.x}
                  y1={chartTop}
                  y2={chartBottom}
                  stroke="rgba(255,255,255,0.2)"
                  strokeWidth="0.18"
                />
                <circle
                  cx={hoveredCoordinate.x}
                  cy={hoveredCoordinate.y}
                  r="0.62"
                  fill="var(--background)"
                  stroke={selectedOption.color}
                  strokeWidth="0.14"
                />
                <circle
                  cx={hoveredCoordinate.x}
                  cy={hoveredCoordinate.y}
                  r="0.27"
                  fill={
                    hoveredCoordinate.observed
                      ? selectedOption.color
                      : "rgba(255,255,255,0.24)"
                  }
                />
              </g>
            ) : null}

            {points.map((point, index) => {
              const x =
                points.length === 1
                  ? chartLeft + chartWidth / 2
                  : chartLeft + (index / (points.length - 1)) * chartWidth;
              const rectWidth = points.length === 1 ? chartWidth : step;
              const rectX =
                points.length === 1
                  ? chartLeft
                  : Math.max(0, x - rectWidth / 2);

              return (
                <rect
                  key={point.publishedAt}
                  x={rectX}
                  y="0"
                  width={rectWidth}
                  height="32"
                  fill="transparent"
                  onMouseEnter={() => setHoveredIndex(index)}
                  onMouseLeave={() =>
                    setHoveredIndex((current) =>
                      current === index ? null : current,
                    )
                  }
                />
              );
            })}

            {xTicks.map((tick) => (
              <text
                key={`x-label-${tick.index}`}
                x={tick.x}
                y="31.45"
                textAnchor={
                  tick.index === 0
                    ? "start"
                    : tick.index === points.length - 1
                      ? "end"
                      : "middle"
                }
                className="fill-muted"
                fontSize="1.35"
              >
                {tick.label}
              </text>
            ))}
          </svg>
        </div>

      </div>
    </article>
  );
}
