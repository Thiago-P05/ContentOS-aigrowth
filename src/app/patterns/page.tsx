export const dynamic = "force-dynamic";

export default function PatternsPage() {
  return (
    <div className="space-y-5 py-1">
      <section className="animate-in">
        <p className="font-mono text-[8.5px] uppercase tracking-[0.36em] text-muted">
          Hooks e ideas
        </p>
        <h1 className="mt-2 flex items-baseline gap-2 text-[1.75rem] font-semibold leading-tight tracking-[-0.04em] text-foreground">
          Patrones que{" "}
          <em className="font-[family:var(--font-cormorant)] text-[2.1rem] font-semibold not-italic tracking-[-0.02em]">
            funcionan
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
            Extracción automática de hooks que generaron picos de retención, ideas de contenido basadas en tus mejores piezas, y patrones narrativos detectados por Gemini.
          </p>

          {/* Feature preview */}
          <div className="mt-8 flex flex-wrap gap-2">
            {["Hooks virales", "Patrones narrativos", "Ideas generadas por IA", "Top aperturas", "Formatos recurrentes"].map((feat) => (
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
