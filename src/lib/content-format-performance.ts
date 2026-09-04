import { getContentKind } from "@/lib/content-media";
import type { ContentListItem } from "@/lib/types";

export const CONTENT_FORMAT_METRICS = ["views", "comments", "reach"] as const;

export type ContentFormatMetric = (typeof CONTENT_FORMAT_METRICS)[number];

export type ContentFormatPerformance = Record<
  ContentFormatMetric,
  Array<{
    format: string;
    value: number | null;
    itemCount: number;
    observedItemCount: number;
  }>
>;

type FormatAggregate = {
  itemCount: number;
  metrics: Record<ContentFormatMetric, { value: number; observedItemCount: number }>;
};

function createAggregate(): FormatAggregate {
  return {
    itemCount: 0,
    metrics: {
      views: { value: 0, observedItemCount: 0 },
      comments: { value: 0, observedItemCount: 0 },
      reach: { value: 0, observedItemCount: 0 },
    },
  };
}

export function buildContentFormatPerformance(
  items: ContentListItem[],
): ContentFormatPerformance {
  const byFormat = new Map<string, FormatAggregate>();

  for (const item of items) {
    const format = item.contentFormat?.trim() || getContentKind(item.platform, item.rawPayload);
    const aggregate = byFormat.get(format) ?? createAggregate();
    aggregate.itemCount += 1;

    for (const metric of CONTENT_FORMAT_METRICS) {
      const value = item.latestMetrics[metric];

      if (typeof value === "number" && Number.isFinite(value)) {
        aggregate.metrics[metric].value += value;
        aggregate.metrics[metric].observedItemCount += 1;
      }
    }

    byFormat.set(format, aggregate);
  }

  return Object.fromEntries(
    CONTENT_FORMAT_METRICS.map((metric) => [
      metric,
      [...byFormat.entries()]
        .map(([format, aggregate]) => ({
          format,
          value:
            aggregate.metrics[metric].observedItemCount > 0
              ? aggregate.metrics[metric].value
              : null,
          itemCount: aggregate.itemCount,
          observedItemCount: aggregate.metrics[metric].observedItemCount,
        }))
        .sort((left, right) => {
          if (left.value === null) return 1;
          if (right.value === null) return -1;
          return right.value - left.value || left.format.localeCompare(right.format);
        }),
    ]),
  ) as ContentFormatPerformance;
}
