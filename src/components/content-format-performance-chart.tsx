"use client";

import { PolarAngleAxis, PolarGrid, Radar, RadarChart } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import type { DashboardOverview } from "@/lib/types";

const chartConfig = {
  views: {
    label: "Vistas",
    color: "var(--chart-format-performance)",
  },
} satisfies ChartConfig;

const HIDDEN_FORMATS = new Set(["Reel", "Historia"]);

export function ContentFormatPerformanceChart({
  performance,
}: {
  performance: DashboardOverview["contentFormatPerformance"];
}) {
  const data = performance.views
    .filter((entry) => !HIDDEN_FORMATS.has(entry.format))
    .map((entry) => ({
      format: entry.format,
      views: entry.value ?? 0,
    }));

  return (
    <section className="min-w-0 border-t border-border p-4 md:border-l">
      <div className="mb-4 text-sm text-muted-foreground">Formato con mejor rendimiento</div>

      {data.length ? (
        <ChartContainer
          config={chartConfig}
          className="mx-auto h-[180px] w-full max-w-[22rem]"
          aria-label="Comparativa de vistas por formato"
        >
          <RadarChart accessibilityLayer data={data} outerRadius={60}>
            <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
            <PolarAngleAxis
              dataKey="format"
              tick={{ fill: "var(--chart-label)", fontSize: 10 }}
            />
            <PolarGrid />
            <Radar
              dataKey="views"
              stroke="var(--color-views)"
              fill="var(--color-views)"
              fillOpacity={0.6}
            />
          </RadarChart>
        </ChartContainer>
      ) : (
        <div className="flex h-36 items-center justify-center text-center text-xs text-muted-foreground">
          No hay piezas publicadas asociadas a guiones con formato en este período.
        </div>
      )}
    </section>
  );
}
