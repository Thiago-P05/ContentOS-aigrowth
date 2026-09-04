export default function AccountLoading() {
  return (
    <div className="space-y-5 py-1" aria-busy="true" aria-label="Cargando configuración">
      <section className="animate-pulse">
        <div className="h-3 w-24 rounded bg-surface-elevated" />
        <div className="mt-3 h-8 w-40 rounded bg-surface-elevated" />
      </section>

      <section className="animate-pulse space-y-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="ds-card h-28 rounded-lg bg-surface-elevated/30 p-4">
            <div className="h-4 w-36 rounded bg-surface-elevated" />
            <div className="mt-4 h-3 w-2/3 rounded bg-surface-elevated" />
          </div>
        ))}
      </section>
    </div>
  );
}
