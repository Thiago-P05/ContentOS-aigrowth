import { getContentKindCriterion, getContentKindLabel } from "@/lib/content-media";
import type {
  ContentListItem,
  DashboardOverview,
  MetricMap,
  Platform,
} from "@/lib/types";

/**
 * The dashboard table only needs a handful of fields from each post. Sending
 * the full catalog row (raw platform payload + AI insight) multiplies the RSC
 * payload by ~10x and makes every platform switch slower.
 */
export type DashboardContentRow = {
  id: string;
  platform: Platform;
  publishedAt: string;
  title: string | null;
  caption: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  latestMetrics: MetricMap;
  kind: string;
  kindCriterion: string | null;
};

/** Dashboard payload with the catalog projected to rows the table renders. */
export type DashboardView = Omit<DashboardOverview, "topContent"> & {
  topContent: DashboardContentRow[];
};

export function toDashboardContentRow(item: ContentListItem): DashboardContentRow {
  return {
    id: item.id,
    platform: item.platform,
    publishedAt: item.publishedAt,
    title: item.title,
    caption: item.caption,
    description: item.description,
    thumbnailUrl: item.thumbnailUrl,
    latestMetrics: item.latestMetrics,
    kind: getContentKindLabel(item),
    kindCriterion: getContentKindCriterion(item),
  };
}

/**
 * Keeps every metric/series field the dashboard needs and drops the heavy
 * per-item payload that no dashboard component reads.
 */
export function toDashboardView(overview: DashboardOverview): DashboardView {
  return {
    ...overview,
    topContent: overview.topContent.map(toDashboardContentRow),
  };
}

export function isDashboardView(value: unknown): value is DashboardView {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Partial<DashboardView>;
  return (
    typeof candidate.selectedPlatform === "string" &&
    typeof candidate.generatedAt === "string" &&
    typeof candidate.performanceTotals === "object" &&
    candidate.performanceTotals !== null &&
    Array.isArray(candidate.performanceSeries) &&
    Array.isArray(candidate.topContent) &&
    Array.isArray(candidate.availableConnections)
  );
}
