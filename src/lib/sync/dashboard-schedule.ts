import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { SecurityError } from "@/lib/security-error";

export type DashboardSchedule = {
  enabled: boolean;
  time: string;
  timeZone: string;
};

export const DEFAULT_DASHBOARD_SCHEDULE: DashboardSchedule = {
  enabled: true,
  time: "06:00",
  timeZone: "America/Argentina/Buenos_Aires",
};

export function parseDashboardSchedule(value: unknown): DashboardSchedule {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new SecurityError(400, "Configuración inválida.");
  const input = value as Record<string, unknown>;
  if (Object.keys(input).sort().join(",") !== "enabled,time,timeZone" ||
      typeof input.enabled !== "boolean" || typeof input.time !== "string" ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time) ||
      typeof input.timeZone !== "string" || input.timeZone.length > 100 ||
      !/^[A-Za-z][A-Za-z0-9_+.-]*(?:\/[A-Za-z0-9_+.-]+)*$/.test(input.timeZone)) {
    throw new SecurityError(400, "Configuración inválida.");
  }
  try {
    new Intl.DateTimeFormat("en", { timeZone: input.timeZone });
  } catch {
    throw new SecurityError(400, "Configuración inválida.");
  }
  return { enabled: input.enabled, time: input.time, timeZone: input.timeZone };
}

function unavailable(): never {
  throw new SecurityError(503, "Programación no disponible. Verifica la instalación de la migración.");
}

export async function getDashboardSchedule(): Promise<DashboardSchedule> {
  try {
    const { data, error } = await getSupabaseAdmin().from("dashboard_sync_schedule")
      .select("enabled, local_time, time_zone").eq("id", true).single();
    if (error || !data) return unavailable();
    const row = data as { enabled: boolean; local_time: string; time_zone: string };
    return parseDashboardSchedule({ enabled: row.enabled, time: row.local_time.slice(0, 5), timeZone: row.time_zone });
  } catch {
    return unavailable();
  }
}

export async function updateDashboardSchedule(schedule: DashboardSchedule): Promise<DashboardSchedule> {
  try {
    const client = getSupabaseAdmin() as unknown as {
      rpc: (name: string, args: Record<string, unknown>) => Promise<{ error: { code?: string } | null }>;
    };
    const { error } = await client.rpc("update_dashboard_sync_schedule", {
      p_enabled: schedule.enabled, p_time: schedule.time, p_time_zone: schedule.timeZone,
    });
    if (error?.code === "22023") throw new SecurityError(400, "Configuración inválida.");
    if (error) return unavailable();
  } catch (error) {
    if (error instanceof SecurityError && error.status === 400) throw error;
    return unavailable();
  }
  return getDashboardSchedule();
}

export async function claimDashboardSchedule(): Promise<boolean> {
  try {
    const { data, error } = await getSupabaseAdmin().rpc("claim_dashboard_sync");
    if (error || typeof data !== "boolean") return unavailable();
    return data;
  } catch {
    return unavailable();
  }
}

export async function isDashboardScheduleEligible(): Promise<boolean> {
  try {
    const { data, error } = await getSupabaseAdmin().rpc("dashboard_sync_eligible");
    if (error || typeof data !== "boolean") return unavailable();
    return data;
  } catch {
    return unavailable();
  }
}
