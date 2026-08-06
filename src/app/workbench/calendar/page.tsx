import { MonthView } from "@/components/calendar/month-view";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getActivePlatformConnections, listContentCatalog, listContentScripts } from "@/lib/supabase/repository";

export const dynamic = "force-dynamic";

export default async function WorkbenchCalendarPage() {
  await requireAllowedPageUser();

  const publishedAfter = new Date();
  publishedAfter.setUTCMonth(publishedAfter.getUTCMonth() - 12);
  publishedAfter.setUTCDate(1);
  publishedAfter.setUTCHours(0, 0, 0, 0);

  const [connections, catalog, scripts] = await Promise.all([
    getActivePlatformConnections(),
    listContentCatalog({ publishedAfter: publishedAfter.toISOString() }),
    listContentScripts(),
  ]);

  return (
    <main className="flex h-full flex-col space-y-6">
      <div>
        <p className="ds-label">Mesa de trabajo</p>
        <h1 className="mt-2 text-[1.75rem] font-semibold tracking-[-1.28px] text-foreground">Calendario</h1>
        <p className="mt-2 text-base text-foreground">Visualizá publicaciones sincronizadas y guiones que ya tienen fecha de salida.</p>
      </div>
      <div className="ds-card flex flex-1 flex-col overflow-hidden rounded-[var(--r-xl)]">
        <MonthView connections={connections} items={catalog} scripts={scripts} />
      </div>
    </main>
  );
}
