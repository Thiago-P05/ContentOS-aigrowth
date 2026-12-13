import {
  normalizeDashboardAnchor,
  normalizeDashboardRange,
} from "@/lib/dashboard-range";
import { toDashboardView } from "@/lib/dashboard-view";
import { requireAllowedPageUser } from "@/lib/server-auth";
import {
  getDashboardOverview,
  getDashboardOverviewFresh,
} from "@/lib/supabase/repository";
import type { Platform } from "@/lib/types";
import { DashboardClient } from "./dashboard-client";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{
    range?: string;
    platform?: string;
    connection?: string;
    anchor?: string;
    _sync?: string;
  }>;
};

export default async function DashboardPage({ searchParams }: PageProps) {
  await requireAllowedPageUser();

  const params = await searchParams;
  const selectedRange = normalizeDashboardRange(params.range);
  const selectedPlatform =
    params.platform === "instagram" || params.platform === "tiktok" || params.platform === "youtube"
      ? params.platform
      : "instagram";
  const selectedAnchor = normalizeDashboardAnchor(params.anchor);
  const requestedConnectionId =
    typeof params.connection === "string" ? params.connection : null;

  // A post-sync navigation carries this marker: read past the Redis snapshot
  // so the dashboard never shows pre-sync data even if the cache bump failed.
  const overview = await (typeof params._sync === "string"
    ? getDashboardOverviewFresh(
        selectedRange,
        selectedPlatform,
        requestedConnectionId,
        selectedAnchor,
      )
    : getDashboardOverview(
        selectedRange,
        selectedPlatform,
        requestedConnectionId,
        selectedAnchor,
      ));

  const activePlatform = (
    overview.selectedPlatform === "all" ? "instagram" : overview.selectedPlatform
  ) as Platform;

  // The table only renders a compact projection of the catalog: sending the
  // full raw payloads would multiply every platform switch's payload.
  const view = toDashboardView(overview);

  return (
    <DashboardClient
      view={view}
      activePlatform={activePlatform}
      selectedRange={selectedRange}
      requestedAnchor={selectedAnchor}
      requestedConnectionId={requestedConnectionId}
    />
  );
}
