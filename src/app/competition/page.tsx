export const dynamic = "force-dynamic";

export default function CompetitionPage() {
  return (
    <div className="space-y-5 py-1">
      <section className="animate-in">
        <p className="font-mono text-[8.5px] uppercase tracking-[0.36em] text-muted">
          Competencia
        </p>
        <h1 className="mt-2 flex items-baseline gap-2 text-[1.75rem] font-semibold leading-tight tracking-[-0.04em] text-foreground">
          Análisis de{" "}
          <em className="font-[family:var(--font-cormorant)] text-[2.1rem] font-semibold not-italic tracking-[-0.02em]">
            competidores
          </em>
        </h1>
      </section>

      <section className="animate-in delay-1 glass-panel rounded-[var(--r-xl)] p-10 sm:p-14">
        <div className="max-w-lg">
          <p className="font-mono text-[8px] uppercase tracking-[0.32em] text-muted">
            Próximamente
          </p>
          <p className="mt-5 font-[family:var(--font-cormorant)] text-[2.8rem] font-semibold leading-tight tracking-[-0.03em] text-foreground">
            En construcción
          </p>
          <div className="mt-6 h-[1px] w-12 bg-[var(--line-accent)]" />
          <p className="mt-6 text-[13px] leading-7 text-muted max-w-[400px]">
            Esta sección analizará a tus competidores directos usando IA y datos públicos — comparativas de engagement, frecuencia de publicación y formatos más efectivos.
          </p>

          {/* Feature preview pills */}
          <div className="mt-8 flex flex-wrap gap-2">
            {["Engagement rate", "Frecuencia", "Formatos top", "Hooks virales", "Tendencias"].map((feat) => (
              <span
                key={feat}
                className="rounded-full border border-line px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-muted"
              >
                {feat}
              </span>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
