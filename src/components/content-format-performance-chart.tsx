"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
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
  const data = performance.views.map((entry) => ({
    format: entry.format,
    views: entry.value ?? 0,
  }));
  const chartHeight = Math.max(160, data.length * 40 + 16);
  const categoryAxisWidth = Math.min(
    200,
    Math.max(112, ...data.map((entry) => entry.format.length * 7 + 16)),
  );

  return (
    <section className="min-w-0 border-t border-border p-4 md:border-l">
      <div className="mb-4 text-sm text-muted-foreground">Formato con mejor rendimiento</div>

      {data.length ? (
        <div
          className="min-w-0"
          style={{ height: chartHeight }}
          aria-label="Comparativa de vistas por formato"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              accessibilityLayer
              data={data}
              layout="vertical"
              margin={{ top: 8, right: 16, bottom: 8, left: 0 }}
            >
              <CartesianGrid horizontal={false} stroke="var(--border)" />
              <XAxis
                type="number"
                axisLine={{ stroke: "var(--border)" }}
                tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                tickLine={{ stroke: "var(--border)" }}
              />
              <YAxis
                dataKey="format"
                type="category"
                width={categoryAxisWidth}
                interval={0}
                axisLine={false}
                tickLine={false}
                tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
              />
              <Tooltip
                formatter={(value) => [formatNumber(Number(value)), "Vistas"]}
                contentStyle={{ borderColor: "var(--border)", background: "var(--card)", borderRadius: 8 }}
              />
              <Bar dataKey="views" fill="var(--chart-1)" radius={[0, 4, 4, 0]} barSize={20} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="flex h-36 items-center justify-center text-center text-xs text-muted-foreground">
          No hay piezas publicadas asociadas a guiones con formato en este período.
        </div>
      )}
    </section>
  );
}
