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

function formatNumber(value: number | null) {
  if (value === null) return "—";
  return new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function ContentFormatPerformanceChart({
  performance,
}: {
  performance: DashboardOverview["contentFormatPerformance"];
}) {
  const data = performance.views.filter((entry) => entry.value !== null);
  const formats = performance.views.map((views) => ({
    format: views.format,
    views: views.value,
    comments: performance.comments.find((entry) => entry.format === views.format)?.value ?? null,
    reach: performance.reach.find((entry) => entry.format === views.format)?.value ?? null,
  }));

  return (
    <section className="min-w-0 border-t border-border p-4 md:border-l">
      <div className="mb-4 text-sm text-muted-foreground">Formato con mejor rendimiento</div>

      {formats.length ? (
        <>
          {data.length ? (
            <div className="mb-4 h-32 min-w-0" aria-label="Comparativa de vistas por formato">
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
          ) : null}
          <div className="overflow-x-auto">
            <div className="min-w-[17rem] text-xs">
              <div className="grid grid-cols-[minmax(0,1fr)_3rem_3rem_3rem] gap-2 border-b border-border pb-2 text-[10px] uppercase tracking-wide text-muted-foreground">
                <span>Formato</span>
                <span className="text-right">Vistas</span>
                <span className="text-right">Comentarios</span>
                <span className="text-right">Alcance</span>
              </div>
              <div className="mt-1 max-h-40 space-y-1 overflow-y-auto pr-1">
                {formats.map((item) => (
                  <div key={item.format} className="grid grid-cols-[minmax(0,1fr)_3rem_3rem_3rem] items-center gap-2 rounded px-1 py-1 text-[11px] hover:bg-surface">
                    <span className="truncate text-foreground" title={item.format}>{item.format}</span>
                    <span className="text-right text-secondary-foreground">{formatNumber(item.views)}</span>
                    <span className="text-right text-secondary-foreground">{formatNumber(item.comments)}</span>
                    <span className="text-right text-secondary-foreground">{formatNumber(item.reach)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="flex h-36 items-center justify-center text-center text-xs text-muted-foreground">
          No hay piezas publicadas asociadas a guiones con formato en este período.
        </div>
      )}
    </section>
  );
}
