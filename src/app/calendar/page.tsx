import { MonthView } from "@/components/calendar/month-view";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getActivePlatformConnections, listContentCatalog } from "@/lib/supabase/repository";

export const dynamic = "force-dynamic";

export default async function CalendarPage() {
  await requireAllowedPageUser();

  const connections = await getActivePlatformConnections();
  const catalog = await listContentCatalog();

  return (
    <main className="flex h-full flex-col space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <p className="ds-label">Calendario</p>
          <h1 className="mt-2 text-[1.75rem] font-semibold tracking-[-1.28px] text-foreground">Content Calendar</h1>
          <p className="text-sm text-secondary mt-1">
            Organiza, agenda y programa tu contenido en un entorno centralizado.
          </p>
        </div>
      </div>

      <div className="ds-card flex flex-1 flex-col overflow-hidden rounded-[var(--r-xl)]">
        <MonthView connections={connections} items={catalog} />
      </div>
    </main>
  );
}
