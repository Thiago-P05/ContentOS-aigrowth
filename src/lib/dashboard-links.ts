import type { DashboardRange, Platform } from "@/lib/types";

/**
 * Single source of truth for dashboard URLs. Platform switches stay on the
 * same range and drop the account filter, matching the old server navigation.
 */
export function buildDashboardHref({
  range,
  platform,
  connectionId,
}: {
  range: DashboardRange;
  platform: Platform | "all";
  connectionId?: string | null;
}): string {
  const params = new URLSearchParams();
  if (range !== "all") {
    params.set("range", range);
  }
  params.set("platform", platform);
  if (platform !== "all" && connectionId) {
    params.set("connection", connectionId);
  }
  const query = params.toString();
  return query ? `/dashboard?${query}` : "/dashboard";
}
