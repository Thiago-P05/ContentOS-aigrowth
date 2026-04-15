import type { LucideIcon } from "lucide-react";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";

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
  const isUp   = comparison && comparison.value > 0;
  const isDown = comparison && comparison.value < 0;
  const compLabel = comparison
    ? `${isUp ? "+" : ""}${comparison.value.toFixed(1)}%`
    : null;

  return (
    <article
      className="glass-panel h-full overflow-hidden rounded-[var(--r-lg)] transition-all duration-200 hover:border-line-strong"
    >
      <div className="flex h-full flex-col p-4">
        {/* Header: label + icon */}
        <div className="mb-3 flex min-h-[30px] items-center justify-between">
          <p
            className="text-[10px] font-semibold uppercase tracking-wider"
            style={{ color: "#52525B", letterSpacing: "0.10em" }}
          >
            {label}
          </p>
          {Icon && accentColor ? (
            <div
              className="metric-icon"
              style={{
                backgroundColor: `${accentColor}18`,
              }}
            >
              <Icon
                style={{ color: accentColor }}
                strokeWidth={1.8}
                size={14}
              />
            </div>
          ) : accentColor ? (
            <div className="metric-icon">
              <div
                className="size-2 rounded-full"
                style={{ backgroundColor: accentColor }}
              />
            </div>
          ) : null}
        </div>

        {/* Big number */}
        <p
          className="font-sans leading-none text-white"
          style={{
            fontSize: "2.4rem",
            fontWeight: 700,
            letterSpacing: "-0.03em",
            lineHeight: 1,
          }}
        >
          {value}
        </p>

        {/* Comparison or hint */}
        {compLabel ? (
          <div className="mt-2.5 flex min-h-[20px] items-center gap-1.5">
            {isUp && <TrendingUp size={11} className="comparison-up flex-shrink-0" />}
            {isDown && <TrendingDown size={11} className="comparison-down flex-shrink-0" />}
            {!isUp && !isDown && <Minus size={11} className="comparison-flat flex-shrink-0" />}
            <span
              className={`text-[11px] font-semibold ${
                isUp ? "comparison-up" : isDown ? "comparison-down" : "comparison-flat"
              }`}
            >
              {compLabel}
            </span>
            {comparison?.label && (
              <span className="text-[11px]" style={{ color: "#52525B" }}>
                {comparison.label}
              </span>
            )}
          </div>
        ) : hint ? (
          <p className="mt-2.5 min-h-[20px] text-[11px] leading-relaxed" style={{ color: "#52525B" }}>
            {hint}
          </p>
        ) : null}
      </div>
    </article>
  );
}
