import type { LucideIcon } from "lucide-react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function MetricCard({
  label,
  value,
  hint,
  accentColor,
  icon: Icon,
  comparison,
}: {
  label: string;
  value: string;
  hint?: string;
  accentColor?: string;
  icon?: LucideIcon;
  comparison?: { value: number; label?: string } | null;
}) {
  const isUp = comparison && comparison.value > 0;
  const isDown = comparison && comparison.value < 0;
  const compLabel = comparison
    ? (isUp ? "+" : "") + comparison.value.toFixed(1) + "%"
    : null;

  return (
    <Card className="@container/card h-full overflow-hidden">
      <CardHeader>
        <CardDescription className="ds-label">{label}</CardDescription>
        <CardTitle className="text-[2rem] leading-none tracking-[-1.28px] text-foreground @[250px]/card:text-[2.25rem]">
          {value}
        </CardTitle>
        {compLabel ? (
          <CardAction>
            <Badge variant={isDown ? "destructive" : "success"}>{compLabel}</Badge>
          </CardAction>
        ) : Icon ? (
          <CardAction>
            <span className="metric-icon">
              <Icon className="size-3.5 text-foreground" strokeWidth={1.7} />
            </span>
          </CardAction>
        ) : accentColor ? (
          <CardAction>
            <span className="metric-icon">
              <span className="size-2 rounded-full bg-foreground" />
            </span>
          </CardAction>
        ) : null}
      </CardHeader>

      <CardFooter className="mt-auto min-h-10 text-[11px] leading-relaxed text-muted-foreground">
        {compLabel ? (
          <div className="flex items-center gap-1.5">
            {isUp && <TrendingUp size={11} className="comparison-up flex-shrink-0" />}
            {isDown && <TrendingDown size={11} className="comparison-down flex-shrink-0" />}
            {!isUp && !isDown && <Minus size={11} className="comparison-flat flex-shrink-0" />}
            {comparison?.label ? <span>{comparison.label}</span> : null}
          </div>
        ) : hint ? (
          <span>{hint}</span>
        ) : null}
      </CardFooter>
    </Card>
  );
}
