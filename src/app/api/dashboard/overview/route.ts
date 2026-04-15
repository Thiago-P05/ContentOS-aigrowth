import {
  normalizeDashboardAnchor,
  normalizeDashboardRange,
} from "@/lib/dashboard-range";
import { normalizePlatformFilter } from "@/lib/platforms";
import { getDashboardOverview } from "@/lib/supabase/repository";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const payload = await getDashboardOverview(
      normalizeDashboardRange(searchParams.get("range")),
      normalizePlatformFilter(searchParams.get("platform")),
      searchParams.get("connection"),
      normalizeDashboardAnchor(searchParams.get("anchor")),
    );
    return NextResponse.json(payload);
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "No se pudo obtener el overview.",
      },
      { status: 500 },
    );
  }
}
