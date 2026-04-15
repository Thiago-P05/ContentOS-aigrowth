import { formatCompactNumber, formatPercent } from "@/lib/format";
import { getPlatformLabel } from "@/lib/platforms";
import type { AudienceOverview, PlatformFilter } from "@/lib/types";

type AudiencePanelProps = {
  audience: AudienceOverview | null;
  selectedPlatform: PlatformFilter;
};

function BreakdownColumn({
  title,
  items,
  accentColor = "var(--color-profile)",
}: {
  title: string;
  items: AudienceOverview["countries"];
  accentColor?: string;
}) {
  const topValue = items[0]?.share ?? 0;

  return (
    <div className="panel-elevated rounded-[var(--r-md)] p-4">
      <p className="font-mono text-[8.5px] uppercase tracking-[0.28em] text-muted">{title}</p>
      {items.length === 0 ? (
        <p className="mt-4 text-[12px] text-muted">Sin datos.</p>
      ) : (
        <div className="mt-4 space-y-3">
          {items.map((item, i) => (
            <div key={title + "-" + item.label}>
              <div className="mb-1.5 flex items-center justify-between gap-3 text-[12px]">
                <span className="truncate text-foreground font-medium">{item.label}</span>
                <span className="shrink-0 tabular-nums text-muted text-[11px]">
                  {formatCompactNumber(item.value)}{" "}
                  <span className="text-secondary">{formatPercent(item.share)}</span>
                </span>
              </div>
              <div className="h-[3px] overflow-hidden rounded-full bg-line">
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{
                    width: topValue > 0 ? `${(item.share / topValue) * 100}%` : "0%",
                    background: i === 0 ? accentColor : `color-mix(in srgb, ${accentColor} 50%, var(--muted))`,
                    animationDelay: `${i * 80}ms`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AudiencePanel({ audience, selectedPlatform }: AudiencePanelProps) {
  return (
    <article className="glass-panel rounded-[var(--r-lg)] p-5 sm:p-6">
      <div>
        <p className="font-mono text-[8.5px] uppercase tracking-[0.34em] text-muted">Público</p>
        <p className="mt-2 flex items-baseline gap-2 text-[1.4rem] font-semibold tracking-[-0.04em] text-foreground">
          Audiencia y{" "}
          <em className="font-[family:var(--font-cormorant)] text-[1.7rem] font-semibold not-italic">
            demografía
          </em>
        </p>
        <p className="mt-2 max-w-3xl text-[13px] leading-7 text-muted">
          País, ciudad, provincia, género y edad del público disponible por plataforma.
        </p>
      </div>

      {!audience ? (
        <div className="mt-6 rounded-[var(--r-md)] border border-dashed border-line px-6 py-14 text-center">
          <p className="font-mono text-[8.5px] uppercase tracking-[0.28em] text-muted">
            {getPlatformLabel(selectedPlatform)}
          </p>
          <p className="mt-4 text-[14px] text-muted">
            Todavía no hay datos demográficos disponibles para esta plataforma.
          </p>
        </div>
      ) : (
        <>
          {/* Summary strip */}
          <div className="mt-6 grid gap-3 xl:grid-cols-3">
            <div className="panel-elevated rounded-[var(--r-md)] p-4">
              <p className="font-mono text-[8.5px] uppercase tracking-[0.24em] text-muted">
                Plataforma
              </p>
              <p className="mt-3 text-[1rem] font-medium text-foreground">{audience.sourceLabel}</p>
            </div>
            <div className="panel-elevated rounded-[var(--r-md)] p-4">
              <p className="font-mono text-[8.5px] uppercase tracking-[0.24em] text-muted">
                Seguidores totales
              </p>
              <p className="mt-2 font-[family:var(--font-cormorant)] text-[2.8rem] font-semibold leading-none tracking-[-0.02em] text-foreground">
                {formatCompactNumber(audience.totalFollowers)}
              </p>
            </div>
            <div className="panel-elevated rounded-[var(--r-md)] p-4">
              <p className="font-mono text-[8.5px] uppercase tracking-[0.24em] text-muted">
                País principal
              </p>
              <p className="mt-3 text-[1rem] font-medium text-foreground">
                {audience.countries[0]?.label ?? "Sin dato"}
              </p>
              <p className="mt-1 text-[12px] text-muted">
                {audience.countries[0]
                  ? formatPercent(audience.countries[0].share) + " del público"
                  : "Sin dato"}
              </p>
            </div>
          </div>

          {/* Breakdown grid */}
          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            <BreakdownColumn title="Países"    items={audience.countries} accentColor="var(--color-profile)" />
            <BreakdownColumn title="Ciudades"  items={audience.cities}   accentColor="var(--color-views)" />
            <BreakdownColumn title="Provincias" items={audience.provinces} accentColor="var(--color-reach)" />
            <div className="space-y-4">
              <BreakdownColumn title="Género" items={audience.genders} accentColor="var(--color-inter)" />
              <BreakdownColumn title="Edad"   items={audience.ages}    accentColor="var(--color-links)" />
            </div>
          </div>
        </>
      )}
    </article>
  );
}
