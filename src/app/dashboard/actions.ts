"use server";

import { normalizeDashboardAnchor, normalizeDashboardRange } from "@/lib/dashboard-range";
import { toDashboardView, type DashboardView } from "@/lib/dashboard-view";
import { normalizePlatform } from "@/lib/platforms";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getDashboardOverview } from "@/lib/supabase/repository";
import type { DashboardRange, Platform } from "@/lib/types";

type DashboardViewRequest = {
  range?: string | null;
  platform?: string | null;
  connectionId?: string | null;
  anchor?: string | null;
};

function normalizeConnectionId(value: string | null | undefined) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 200 ? trimmed : null;
}

/**
 * Loads one platform overview without navigating away from the dashboard.
 * Input is re-normalized here (never trusted from the client) and the return
 * value is the slim dashboard view, not the full catalog.
 */
export async function loadDashboardView(
  request: DashboardViewRequest,
): Promise<DashboardView> {
  await requireAllowedPageUser();

  const range: DashboardRange = normalizeDashboardRange(request?.range);
  const platform: Platform = normalizePlatform(request?.platform) ?? "instagram";
  const connectionId = normalizeConnectionId(request?.connectionId);
  const anchor = normalizeDashboardAnchor(request?.anchor);

  const overview = await getDashboardOverview(range, platform, connectionId, anchor);
  return toDashboardView(overview);
}
