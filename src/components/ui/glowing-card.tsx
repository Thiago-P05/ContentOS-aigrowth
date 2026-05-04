"use client";

type Props = {
  label: string;
  value: string;
  hint?: string;
  accentColor?: string;
  comparison?: { value: number; label?: string } | null;
  size?: "default" | "sm";
};

export function GlowingCard({ label, value, comparison, size = "default" }: Props) {
  const isUp = comparison && comparison.value > 0;
  const isDown = comparison && comparison.value < 0;
  const isZero = comparison && comparison.value === 0;

  const compLabel = comparison
    ? isZero && comparison.label
      ? comparison.label
      : `${isUp ? "+" : ""}${comparison.value.toFixed(1)}%`
    : null;

  return (
    <div className="relative">
      <div className="relative min-h-[140px] overflow-hidden rounded-xl bg-card shadow-[var(--shadow-card)]">
        {/* Top glow border line */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-px"
          style={{
            background:
              "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.75) 35%, rgba(255,255,255,0.75) 65%, transparent 100%)",
          }}
        />

        {/* Radial spotlight from top */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 90% 65% at 50% -5%, rgba(255,255,255,0.13) 0%, transparent 100%)",
          }}
        />

        {/* Content — centered */}
        <div className="relative z-[1] flex flex-col items-center justify-center gap-2 px-5 py-8 text-center">
          <p className="text-[12px] font-medium text-muted-foreground">{label}</p>
          <p className={size === "sm" ? "text-[1.5rem] font-bold leading-none tracking-[-0.04em] tabular-nums text-foreground/80" : "text-[2.25rem] font-bold leading-none tracking-[-0.04em] tabular-nums text-foreground/80"}>
            {value}
          </p>
          {compLabel ? (
            <span
              className={`text-[11px] font-medium ${
                isUp
                  ? "text-emerald-400"
                  : isDown
                    ? "text-red-400"
                    : "text-neutral-400"
              }`}
            >
              {compLabel}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
