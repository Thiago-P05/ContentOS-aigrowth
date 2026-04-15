export function SetupChecklist({
  missingEnv,
  setupIssues = [],
}: {
  missingEnv: string[];
  setupIssues?: string[];
}) {
  return (
    <section className="animate-in delay-1 rounded-[var(--r-md)] border border-warning/20 bg-warning/[0.04] px-5 py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-6">
        <div className="shrink-0">
          <p className="font-mono text-[9px] uppercase tracking-[0.32em] text-warning/70">
            Setup pendiente
          </p>
          <p className="mt-1.5 text-[13px] text-muted">
            Completa `.env.local`, corre las migraciones de Supabase y conecta cuentas desde Account.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {missingEnv.map((key) => (
            <span
              key={key}
              className="rounded-[var(--r-sm)] border border-line bg-surface px-3 py-1.5 font-mono text-[11px] text-foreground"
            >
              {key}
            </span>
          ))}
          {setupIssues.map((issue) => (
            <span
              key={issue}
              className="rounded-[var(--r-sm)] border border-warning/25 bg-warning/[0.06] px-3 py-1.5 text-[11px] text-warning"
            >
              {issue}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
