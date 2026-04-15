import { MonthView } from "@/components/calendar/month-view";
import { getActivePlatformConnections, listContentCatalog } from "@/lib/supabase/repository";
import { Plus } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function CalendarPage() {
  const connections = await getActivePlatformConnections();
  const catalog = await listContentCatalog();

  return (
    <main className="h-full flex flex-col space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-primary">Content Calendar</h1>
          <p className="text-sm text-secondary mt-1">
            Organiza, agenda y programa tu contenido en un entorno centralizado.
          </p>
        </div>
      </div>

      <div className="flex-1 border-base rounded-xl overflow-hidden shadow-sm flex flex-col">
        <MonthView connections={connections} items={catalog} />
      </div>
    </main>
  );
}
