import type { DashboardOverview } from "@/lib/types";

export const MAX_FORMAT_PERFORMANCE_ENTRIES = 5;

// Formats that are never charted (they are not script formats worth comparing).
const HIDDEN_FORMATS = new Set(["Reel", "Historia"]);

const MAX_LABEL_LENGTH = 18;
const MAX_WORD_LENGTH = 11;

/**
 * Axis label for a format: canonical names pass through untouched, while very
 * long custom names are cut with an ellipsis so they cannot overflow the chart.
 * The full name stays available in the data and the tooltip.
 */
export function shortenFormatLabel(label: string): string {
  const joined = label
    .trim()
    .split(/\s+/)
    .map((word) =>
      word.length > MAX_WORD_LENGTH ? `${word.slice(0, MAX_WORD_LENGTH - 1)}…` : word,
    )
    .join(" ");

  return joined.length > MAX_LABEL_LENGTH
    ? `${joined.slice(0, MAX_LABEL_LENGTH - 1).trimEnd()}…`
    : joined;
}

export type FormatPerformanceDatum = {
  format: string;
  views: number;
};

/**
 * Picks the formats shown in the "Formato con mejor rendimiento" radar: the
 * best `limit` by views, highest first. Hidden formats are excluded and formats
 * without a usable value count as 0 views, as before. Ties keep the incoming
 * order, and the input array is never mutated.
 */
export function selectTopFormatPerformance(
  entries: DashboardOverview["contentFormatPerformance"]["views"],
  limit: number = MAX_FORMAT_PERFORMANCE_ENTRIES,
): FormatPerformanceDatum[] {
  return entries
    .filter((entry) => !HIDDEN_FORMATS.has(entry.format))
    .map((entry, index) => ({
      format: entry.format,
      views:
        typeof entry.value === "number" && Number.isFinite(entry.value)
          ? entry.value
          : 0,
      index,
    }))
    .sort((left, right) => right.views - left.views || left.index - right.index)
    .slice(0, Math.max(0, limit))
    .map(({ format, views }) => ({ format, views }));
}
