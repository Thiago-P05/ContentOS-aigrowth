import { env } from "@/lib/env";
import { runScheduledDashboardSync } from "@/lib/sync/run-full-sync";
import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function isValidCronAuth(authHeader: string | null, cronSecret: string | undefined): boolean {
  if (!cronSecret) return false;
  const expected = Buffer.from(`Bearer ${cronSecret}`, "utf8");
  const provided = Buffer.from(authHeader ?? "", "utf8");
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

// Next would otherwise synthesize HEAD by executing GET.
export function HEAD() {
  return new Response(null, { status: 405, headers: { Allow: "GET", "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  if (!isValidCronAuth(request.headers.get("authorization"), env.CRON_SECRET)) {
    return json({ error: "Unauthorized" }, 401);
  }
  try {
    const result = await runScheduledDashboardSync();
    return result.status === "completed"
      ? json({ status: "completed", warningCount: result.warningCount })
      : json({ status: "skipped" });
  } catch {
    console.error({ event: "scheduled_dashboard_sync", phase: "failed" });
    return json({ error: "No se pudo ejecutar el sync." }, 500);
  }
}
