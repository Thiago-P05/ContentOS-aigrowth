"use client";

import { useState } from "react";
import {
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import type { DashboardOverview } from "@/lib/types";

type Metric = "views" | "comments" | "reach";

const METRICS: Array<{ key: Metric; label: string }> = [
  { key: "views", label: "Vistas" },
  { key: "comments", label: "Comentarios" },
  { key: "reach", label: "Alcance" },
];

function formatNumber(value: number) {
  return new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function ContentFormatPerformanceChart({
  performance,
}: {
  performance: DashboardOverview["contentFormatPerformance"];
}) {
  const [metric, setMetric] = useState<Metric>("views");
  const data = performance[metric].filter((entry) => entry.value !== null);
  const leader = data[0] ?? null;

  return (
    <section className="min-w-0 border-t border-border p-5 md:border-l">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-foreground">Formato con mejor rendimiento</p>
          <p className="mt-1 text-xs text-muted-foreground">Totales actuales de piezas publicadas en el período.</p>
        </div>
        <div className="flex rounded-md border border-line bg-surface p-0.5" role="group" aria-label="Métrica de formato">
          {METRICS.map((option) => (
            <button
              key={option.key}
              type="button"
              aria-pressed={metric === option.key}
              onClick={() => setMetric(option.key)}
              className={`rounded px-2 py-1 text-[11px] transition-colors ${metric === option.key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {leader ? (
        <>
          <div className="mt-4 flex items-end justify-between gap-3">
            <div>
              <p className="text-2xl font-semibold tracking-tight text-foreground">{leader.format}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatNumber(leader.value!)} {METRICS.find((entry) => entry.key === metric)?.label.toLowerCase()} · {leader.observedItemCount} piezas con datos
              </p>
            </div>
          </div>
          <div className="mt-2 h-44" aria-label={`Comparativa por formato: ${METRICS.find((entry) => entry.key === metric)?.label}`}>
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={data} margin={{ top: 12, right: 18, bottom: 0, left: 18 }}>
                <PolarGrid stroke="var(--border)" />
                <PolarAngleAxis dataKey="format" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <Tooltip
                  formatter={(value) => [formatNumber(Number(value)), METRICS.find((entry) => entry.key === metric)?.label ?? ""]}
                  contentStyle={{ borderColor: "var(--border)", background: "var(--card)", borderRadius: 8 }}
                />
                <Radar dataKey="value" stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.24} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </>
      ) : (
        <div className="flex h-44 items-center justify-center text-center text-xs text-muted-foreground">
          No hay datos de {METRICS.find((entry) => entry.key === metric)?.label.toLowerCase()} por formato en este período.
        </div>
      )}
    </section>
  );
}
