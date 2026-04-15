import {
  computeDerivedMetrics,
  createNullableDashboardMetricRecord,
  formatDashboardMetricValue,
} from "@/lib/dashboard-metrics";
import type { DashboardTrendMetricKey, MetricMap, Platform } from "@/lib/types";

const DETAIL_METRIC_CONFIG: Record<
  Platform,
  Array<{ key: DashboardTrendMetricKey; label: string }>
> = {
  instagram: [
    { key: "engagementRate", label: "Engagement rate" },
    { key: "commentRate", label: "Comment rate" },
    { key: "shareRate", label: "Share rate" },
    { key: "saveRate", label: "Save rate" },
    { key: "avgWatchTimeMs", label: "Avg watch time" },
    { key: "skipRate", label: "Skip rate" },
  ],
  tiktok: [
    { key: "engagementRate", label: "Engagement rate" },
    { key: "likeRate", label: "Like rate" },
    { key: "commentRate", label: "Comment rate" },
    { key: "shareRate", label: "Share rate" },
  ],
};

function toDashboardMetricRecord(metrics: MetricMap) {
  const record = createNullableDashboardMetricRecord(null);
  record.views = metrics.views ?? metrics.viewCount ?? metrics.reach ?? null;
  record.reach = metrics.reach ?? null;
  record.likes = metrics.likes ?? null;
  record.comments = metrics.comments ?? null;
  record.shares = metrics.shares ?? null;
  record.saves = metrics.saves ?? null;
  record.contentInteractions =
    metrics.total_interactions ??
    [metrics.likes, metrics.comments, metrics.shares, metrics.saves].reduce(
      (sum: number, value) => sum + (typeof value === "number" ? value : 0),
      0,
    );
  record.avgWatchTimeMs = metrics.ig_reels_avg_watch_time ?? null;
  record.skipRate = metrics.reels_skip_rate ?? null;
  record.watchTimeMinutes = metrics.estimatedMinutesWatched ?? null;
  record.averageViewDurationSeconds = metrics.averageViewDuration ?? null;
  return record;
}

// Returns a CSS color variable based on whether the metric value is good/bad.
// `invert` = true means lower is better (e.g. skip rate).
function getMetricTone(
  key: DashboardTrendMetricKey,
  value: number | null,
): string | null {
  if (value === null) return null;

  switch (key) {
    case "engagementRate":
      return value >= 0.05 ? "var(--success)" : value >= 0.02 ? "var(--warning)" : "var(--danger)";
    case "skipRate":
      // lower is better
      return value <= 0.3 ? "var(--success)" : value <= 0.6 ? "var(--warning)" : "var(--danger)";
    case "commentRate":
    case "shareRate":
    case "saveRate":
    case "likeRate":
      return value >= 0.01 ? "var(--success)" : null;
    default:
      return null;
  }
}

export function ContentDerivedMetrics({
  platform,
  metrics,
  variant = "default",
}: {
  platform: Platform;
  metrics: MetricMap;
  variant?: "default" | "compact";
}) {
  const rawMetrics = toDashboardMetricRecord(metrics);
  const derivedMetrics = computeDerivedMetrics(rawMetrics) as Partial<Record<DashboardTrendMetricKey, number | null>>;
  const cards = DETAIL_METRIC_CONFIG[platform]
    .map((item) => ({ ...item, value: rawMetrics[item.key] ?? derivedMetrics[item.key] ?? null }))
    .filter((item) => item.value !== null);

  if (cards.length === 0) return null;

  const isCompact = variant === "compact";

  return (
    <div
      className={[
        "mt-4 grid gap-3",
        isCompact ? "sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5" : "sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6",
      ].join(" ")}
    >
      {cards.map((item) => {
        const tone = getMetricTone(item.key, item.value);
        return (
          <div
            key={item.key}
            className={[
              "rounded-[var(--r-md)] border border-line bg-surface",
              isCompact ? "px-3 py-3" : "px-4 py-4",
            ].join(" ")}
          >
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-secondary">{item.label}</p>
            <p
              className={[
                "mt-3 font-medium tracking-[-0.03em] text-foreground",
                isCompact ? "text-[0.95rem]" : "text-[1.05rem]",
              ].join(" ")}
            >
              {formatDashboardMetricValue(item.key, item.value)}
            </p>
          </div>
        );
      })}
    </div>
  );
}
