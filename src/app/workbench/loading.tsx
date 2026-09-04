export default function WorkbenchLoading() {
  return (
    <div className="space-y-5 py-1" aria-busy="true" aria-label="Cargando espacio de trabajo">
      <section className="animate-pulse">
        <div className="h-3 w-36 rounded bg-surface-elevated" />
        <div className="mt-3 h-8 w-64 rounded bg-surface-elevated" />
      </section>

      <section className="animate-pulse">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            <div className="h-8 w-24 rounded bg-surface-elevated" />
            <div className="h-8 w-24 rounded bg-surface-elevated" />
          </div>
          <div className="h-8 w-28 rounded bg-surface-elevated" />
        </div>
      </section>

      <section className="animate-pulse grid gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="ds-card h-72 rounded-lg bg-surface-elevated/30 p-3">
            <div className="h-4 w-24 rounded bg-surface-elevated" />
            <div className="mt-4 space-y-2">
              {Array.from({ length: 4 }).map((_, cardIndex) => (
                <div key={cardIndex} className="h-14 rounded bg-surface-elevated/60" />
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
