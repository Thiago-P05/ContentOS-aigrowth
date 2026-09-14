export default function AgentsLoading() {
  return (
    <div className="space-y-5 py-1" aria-busy="true" aria-label="Cargando agentes">
      <section className="animate-pulse">
        <div className="h-3 w-28 rounded bg-surface-elevated" />
        <div className="mt-3 h-8 w-48 rounded bg-surface-elevated" />
      </section>

      <section className="animate-pulse grid gap-3 lg:grid-cols-2">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="ds-card h-40 rounded-lg bg-surface-elevated/30 p-4">
            <div className="h-4 w-32 rounded bg-surface-elevated" />
            <div className="mt-4 h-3 w-4/5 rounded bg-surface-elevated" />
            <div className="mt-2 h-3 w-3/5 rounded bg-surface-elevated" />
          </div>
        ))}
      </section>
    </div>
  );
}
