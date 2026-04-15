import { runDashboardSync, runFullSync } from "@/lib/sync/run-full-sync";
import type { PlatformFilter } from "@/lib/types";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const payload =
      request.headers.get("content-type")?.includes("application/json")
        ? ((await request.json()) as {
            platform?: string;
            connectionId?: string | null;
            mode?: string;
          })
        : {};

    const filters: {
      platform: PlatformFilter;
      connectionId: string | null;
    } = {
      platform:
        payload.platform === "instagram" ||
        payload.platform === "tiktok"
          ? payload.platform
          : "all",
      connectionId:
        typeof payload.connectionId === "string" && payload.connectionId.trim()
          ? payload.connectionId
          : null,
    };

    const result =
      payload.mode === "dashboard"
        ? await runDashboardSync(filters)
        : await runFullSync(filters);
    const syncLabel =
      payload.mode === "dashboard" ? "Refresh de dashboard completado" : "Sincronizacion completada";

    return NextResponse.json({
      message: `${syncLabel}. Cuentas procesadas: ${result.results
        .map((entry) => `${entry.platform}${entry.displayName ? ` (${entry.displayName})` : ""}`)
        .join(", ")}.`,
      result,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "No se pudo ejecutar la sincronizacion.",
      },
      { status: 500 },
    );
  }
}
