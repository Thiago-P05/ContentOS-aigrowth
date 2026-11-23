import { CalendarPublishAction } from "@/components/calendar/calendar-publish-action";
import { CalendarScriptsProvider } from "@/components/calendar/calendar-scripts";
import { MonthView } from "@/components/calendar/month-view";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getActivePlatformConnections, listContentCatalog, listContentScripts, listScriptWorkflowColumns } from "@/lib/supabase/repository";

export const dynamic = "force-dynamic";

export default async function CalendarPage() {
  await requireAllowedPageUser();

  const publishedAfter = new Date();
  publishedAfter.setUTCMonth(publishedAfter.getUTCMonth() - 12);
  publishedAfter.setUTCDate(1);
  publishedAfter.setUTCHours(0, 0, 0, 0);

  const [connections, catalog, scripts, workflowColumns] = await Promise.all([
    getActivePlatformConnections(),
    listContentCatalog({ publishedAfter: publishedAfter.toISOString() }),
    listContentScripts(),
    listScriptWorkflowColumns(),
  ]);

  return (
    <main className="flex flex-col space-y-6">
      <CalendarScriptsProvider scripts={scripts}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2">
          <h1 className="text-[1.75rem] font-semibold tracking-[-1.28px] text-foreground">Calendario</h1>
          <CalendarPublishAction connections={connections} />
          <p className="col-span-2 text-base text-foreground">Visualizá publicaciones sincronizadas y guiones que ya tienen fecha de salida.</p>
        </div>
        <div className="ds-card overflow-hidden rounded-[var(--r-xl)]">
          <MonthView connections={connections} items={catalog} workflowColumns={workflowColumns} />
        </div>
      </CalendarScriptsProvider>
    </main>
  );
}
