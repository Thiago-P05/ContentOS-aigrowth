"use client";

import {
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import type { DashboardOverview } from "@/lib/types";

function formatNumber(value: number) {
  return new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function ContentFormatPerformanceChart({
  performance,
}: {
  performance: DashboardOverview["contentFormatPerformance"];
}) {
  const data = performance.views.filter((entry) => entry.value !== null);
  const leader = data[0] ?? null;

  return (
    <section className="min-w-0 border-t border-border p-4 md:border-l">
      <p className="text-sm font-normal text-foreground">Formato con mejor rendimiento</p>

      {leader ? (
        <div className="mt-3 flex min-h-36 items-center gap-3">
          <div className="h-32 min-w-0 flex-1" aria-label="Comparativa de vistas por formato">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                <PolarGrid stroke="var(--border)" />
                <PolarAngleAxis dataKey="format" tick={{ fill: "var(--muted-foreground)", fontSize: 9 }} />
                <Tooltip
                  formatter={(value) => [formatNumber(Number(value)), "Vistas"]}
                  contentStyle={{ borderColor: "var(--border)", background: "var(--card)", borderRadius: 8 }}
                />
                <Radar dataKey="value" stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.24} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
          <div className="min-w-0 shrink-0 text-right">
            <p className="truncate text-lg font-semibold tracking-tight text-foreground">{leader.format}</p>
            <p className="mt-1 text-xs text-muted-foreground">{formatNumber(leader.value!)} vistas</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{leader.observedItemCount} piezas con datos</p>
          </div>
        </div>
      ) : (
        <div className="flex h-36 items-center justify-center text-center text-xs text-muted-foreground">
          No hay datos de vistas por formato en este período.
        </div>
      )}
    </section>
  );
}
