"use client";

import { PolarAngleAxis, PolarGrid, Radar, RadarChart } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  selectTopFormatPerformance,
  shortenFormatLabel,
} from "@/components/content-format-performance-chart-data";
import type { DashboardOverview } from "@/lib/types";

const chartConfig = {
  views: {
    label: "Vistas",
    color: "var(--chart-format-performance)",
  },
} satisfies ChartConfig;

const RADAR_MARGIN = { top: 30, right: 48, bottom: 30, left: 48 };
const LABEL_WIDTH = 56;

export function ContentFormatPerformanceChart({
  performance,
}: {
  performance: DashboardOverview["contentFormatPerformance"];
}) {
  const data = selectTopFormatPerformance(performance.views);

  return (
    <section className="min-w-0 border-t border-border p-4 md:border-l">
      <div className="mb-4 text-sm text-muted-foreground">Formato con mejor rendimiento</div>

      {data.length ? (
        <ChartContainer
          config={chartConfig}
          className="mx-auto h-[180px] w-full max-w-[22rem]"
          aria-label="Comparativa de vistas por formato"
        >
          <RadarChart
            accessibilityLayer
            data={data}
            // Same 60px radius when there is room; the side margin reserves space
            // for the labels and shrinks the radar in narrow dashboard columns.
            outerRadius="100%"
            margin={RADAR_MARGIN}
          >
            <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
            <PolarAngleAxis
              dataKey="format"
              tickFormatter={shortenFormatLabel}
              tick={{
                fill: "var(--chart-label)",
                fontSize: 10,
                // recharts measures the wrapped text from `style`, not the attribute.
                style: { fontSize: 10 },
                width: LABEL_WIDTH,
              }}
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
