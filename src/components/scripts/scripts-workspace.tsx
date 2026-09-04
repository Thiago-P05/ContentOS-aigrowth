"use client";

import { CalendarDays, Columns3, Filter, LayoutList, Plus, Search, SlidersHorizontal, UsersRound, X } from "lucide-react";
import { startTransition, useDeferredValue, useState } from "react";
import { format as formatCalendarDate } from "date-fns";
import { es } from "date-fns/locale";
import { PlatformIcon } from "@/components/platform-icon";
import { ScriptDrawer } from "@/components/scripts/script-drawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatAccountName } from "@/lib/format";
import { SCRIPT_STATUSES, SCRIPT_STATUS_LABELS } from "@/lib/scripts";
import type { ContentLibraryItem, ContentScript, PlatformConnection } from "@/lib/types";

type WorkspaceView = "table" | "kanban";

function formatDate(value: string | null) {
  if (!value) return "Sin fecha";
  return new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}

function StatusBadge({ status }: { status: ContentScript["status"] }) {
  const statusClasses: Record<ContentScript["status"], string> = {
    future: "border-slate-400/35 bg-slate-500/10 text-slate-600 dark:text-slate-300",
    idea: "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    drafting: "border-violet-500/35 bg-violet-500/10 text-violet-700 dark:text-violet-300",
    ready: "border-cyan-500/35 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
    created: "border-pink-500/35 bg-pink-500/10 text-pink-700 dark:text-pink-300",
    edited: "border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
    scheduled: "border-orange-500/35 bg-orange-500/10 text-orange-700 dark:text-orange-300",
    uploaded: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  };
  return <Badge className={`font-medium ${statusClasses[status]}`}>{SCRIPT_STATUS_LABELS[status]}</Badge>;
}

function ScriptPlatforms({ script }: { script: ContentScript }) {
  if (!script.targetPlatforms.length) return <span className="text-xs text-muted-foreground">Sin destino</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {script.targetPlatforms.map((platform) => (
        <span key={platform} className="flex items-center gap-1 text-xs text-secondary-foreground">
          <PlatformIcon platform={platform} className="size-3.5" />
          {platform}
        </span>
      ))}
    </div>
  );
}

function FilterSelect({ value, onValueChange, options }: { value: string; onValueChange: (value: string) => void; options: Array<{ value: string; label: string }> }) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger size="sm"><SelectValue /></SelectTrigger>
      <SelectContent position="popper"><SelectGroup>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectGroup></SelectContent>
    </Select>
  );
}

function FilterDatePicker({ label, value, onValueChange }: { label: string; value: string; onValueChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const selectedDate = value ? new Date(`${value}T12:00:00`) : undefined;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="w-fit justify-start font-normal"><CalendarDays data-icon="inline-start" />{selectedDate ? formatCalendarDate(selectedDate, "dd/MM/yyyy") : label}</Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar mode="single" selected={selectedDate} locale={es} onSelect={(date) => { onValueChange(date ? formatCalendarDate(date, "yyyy-MM-dd") : ""); setOpen(false); }} className="rounded-lg border [--cell-size:2.25rem]" />
      </PopoverContent>
    </Popover>
  );
}

export function ScriptsWorkspace({ initialScripts, connections, contentItems }: { initialScripts: ContentScript[]; connections: PlatformConnection[]; contentItems: ContentLibraryItem[] }) {
  const [scripts, setScripts] = useState(initialScripts);
  const [selectedScriptId, setSelectedScriptId] = useState<string | null>(null);
  const [view, setView] = useState<WorkspaceView>("table");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [status, setStatus] = useState<"all" | ContentScript["status"]>("all");
  const [platform, setPlatform] = useState<"all" | "instagram" | "tiktok" | "youtube" | "linkedin">("all");
  const [connectionId, setConnectionId] = useState("all");
  const [format, setFormat] = useState("all");
  const [creator, setCreator] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [isPending, setIsPending] = useState(false);

  const activeFilters = [status !== "all", platform !== "all", connectionId !== "all", format !== "all", creator !== "all", Boolean(fromDate), Boolean(toDate)].filter(Boolean).length;
  const normalizedQuery = deferredQuery.trim().toLocaleLowerCase("es");
  const filteredScripts = scripts.filter((script) => {
    const scheduledDay = script.scheduledAt?.slice(0, 10) ?? "";
    return (
      (!normalizedQuery || `${script.title} ${script.format ?? ""}`.toLocaleLowerCase("es").includes(normalizedQuery)) &&
      (status === "all" || script.status === status) &&
      (platform === "all" || script.targetPlatforms.includes(platform)) &&
      (connectionId === "all" || script.targetConnectionIds.includes(connectionId)) &&
      (format === "all" || script.format === format) &&
      (creator === "all" || script.creatorKind === creator) &&
      (!fromDate || (scheduledDay && scheduledDay >= fromDate)) &&
      (!toDate || (scheduledDay && scheduledDay <= toDate))
    );
  });
  const selectedScript = scripts.find((script) => script.id === selectedScriptId) ?? null;
  const formats = [...new Set(scripts.map((script) => script.format).filter((value): value is string => Boolean(value)))].sort();

  const request = async <T,>(url: string, options?: RequestInit) => {
    const response = await fetch(url, {
      ...options,
      headers: { "Content-Type": "application/json", ...options?.headers },
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      throw new Error(payload?.error ?? "No se pudo guardar el guion.");
    }
    return (response.status === 204 ? null : await response.json()) as T;
  };

  const createScript = async () => {
    setIsPending(true);
    try {
      const script = await request<ContentScript>("/api/scripts", { method: "POST", body: JSON.stringify({}) });
      startTransition(() => {
        setScripts((current) => [script, ...current]);
        setSelectedScriptId(script.id);
      });
    } finally {
      setIsPending(false);
    }
  };

  const saveScript = async (script: ContentScript) => {
    const saved = await request<ContentScript>(`/api/scripts/${script.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: script.title,
        document: script.document,
        status: script.status,
        format: script.format,
        scheduledAt: script.scheduledAt,
        sourceContentItemId: script.sourceContentItemId,
        targetPlatforms: script.targetPlatforms,
        targetConnectionIds: script.targetConnectionIds,
        creatorKind: script.creatorKind,
        creatorName: script.creatorName,
        creatorAgentId: script.creatorAgentId,
      }),
    });
    startTransition(() => setScripts((current) => current.map((item) => (item.id === saved.id ? saved : item))));
  };

  const deleteScript = async (scriptId: string) => {
    await request<void>(`/api/scripts/${scriptId}`, { method: "DELETE" });
    startTransition(() => {
      setScripts((current) => current.filter((item) => item.id !== scriptId));
      setSelectedScriptId(null);
    });
  };

  const clearFilters = () => {
    setStatus("all"); setPlatform("all"); setConnectionId("all"); setFormat("all"); setCreator("all"); setFromDate(""); setToDate(""); setQuery("");
  };

  return (
    <>
      <div className="space-y-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-[1.75rem] font-semibold tracking-[-1.28px] text-foreground">Guiones</h1>
            <p className="mt-1 text-sm text-secondary-foreground">Planificá, escribí y llevá cada pieza de contenido hasta su publicación.</p>
          </div>
          <button type="button" onClick={() => void createScript()} disabled={isPending} className="inline-flex items-center justify-center gap-2 whitespace-nowrap ds-button-primary px-4 py-2 text-sm disabled:opacity-60">
            <Plus className="size-4" />
            {isPending ? "Creando..." : "Nuevo guion"}
          </button>
        </div>

        <div className="ds-card overflow-hidden rounded-[var(--r-xl)]">
          <div className="flex flex-col gap-3 border-b border-line p-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative min-w-0 flex-1 lg:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar guiones" className="ds-input w-full py-2 pl-9 text-sm" />
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-line bg-surface p-1">
              <button type="button" onClick={() => setView("table")} className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs ${view === "table" ? "bg-surface-elevated text-foreground" : "text-muted-foreground"}`} aria-pressed={view === "table"}><LayoutList className="size-3.5" />Tabla</button>
              <button type="button" onClick={() => setView("kanban")} className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs ${view === "kanban" ? "bg-surface-elevated text-foreground" : "text-muted-foreground"}`} aria-pressed={view === "kanban"}><Columns3 className="size-3.5" />Kanban</button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface/40 p-3">
            <span className="flex items-center gap-1.5 text-xs font-medium text-secondary-foreground"><Filter className="size-3.5" />Filtros{activeFilters ? ` (${activeFilters})` : ""}</span>
            <FilterSelect value={status} onValueChange={(value) => setStatus(value as typeof status)} options={[{ value: "all", label: "Todos los estados" }, ...SCRIPT_STATUSES.map((item) => ({ value: item, label: SCRIPT_STATUS_LABELS[item] }))]} />
            <FilterSelect value={platform} onValueChange={(value) => setPlatform(value as typeof platform)} options={[{ value: "all", label: "Todas las redes" }, { value: "instagram", label: "Instagram" }, { value: "tiktok", label: "TikTok" }, { value: "youtube", label: "YouTube" }, { value: "linkedin", label: "LinkedIn" }]} />
            <FilterSelect value={connectionId} onValueChange={setConnectionId} options={[{ value: "all", label: "Todas las cuentas" }, ...connections.map((connection) => ({ value: connection.id, label: formatAccountName(connection.accountUsername ?? connection.displayName, connection.platform) }))]} />
            <FilterSelect value={format} onValueChange={setFormat} options={[{ value: "all", label: "Todos los formatos" }, ...formats.map((item) => ({ value: item, label: item }))]} />
            <FilterSelect value={creator} onValueChange={setCreator} options={[{ value: "all", label: "Todo creador" }, { value: "manual", label: "Manual" }, { value: "agent", label: "Agente" }]} />
            <FilterDatePicker label="Desde" value={fromDate} onValueChange={setFromDate} />
            <FilterDatePicker label="Hasta" value={toDate} onValueChange={setToDate} />
            {activeFilters || query ? <button type="button" onClick={clearFilters} className="flex items-center gap-1 px-1 text-xs text-muted-foreground hover:text-foreground"><X className="size-3.5" />Limpiar</button> : null}
          </div>

          {view === "table" ? (
            <Table>
              <TableHeader><TableRow><TableHead className="min-w-[250px]">Nombre</TableHead><TableHead>Estado</TableHead><TableHead>Redes</TableHead><TableHead>Cuentas</TableHead><TableHead>Formato</TableHead><TableHead>Fecha</TableHead><TableHead>Creador</TableHead></TableRow></TableHeader>
              <TableBody>
                {filteredScripts.map((script) => {
                  const accounts = connections.filter((connection) => script.targetConnectionIds.includes(connection.id));
                  return <TableRow key={script.id} className="cursor-pointer" onClick={() => setSelectedScriptId(script.id)}><TableCell><button type="button" onClick={() => setSelectedScriptId(script.id)} className="max-w-[290px] truncate text-left font-medium text-foreground hover:underline">{script.title}</button></TableCell><TableCell><StatusBadge status={script.status} /></TableCell><TableCell><ScriptPlatforms script={script} /></TableCell><TableCell>{accounts.length ? <span className="flex items-center gap-1.5 text-xs text-secondary-foreground"><UsersRound className="size-3.5" />{accounts.map((account) => formatAccountName(account.accountUsername ?? account.displayName)).join(", ")}</span> : <span className="text-xs text-muted-foreground">-</span>}</TableCell><TableCell className="text-xs text-secondary-foreground">{script.format ?? "-"}</TableCell><TableCell className="whitespace-nowrap text-xs text-secondary-foreground">{formatDate(script.scheduledAt)}</TableCell><TableCell className="text-xs text-secondary-foreground">{script.creatorName ?? (script.creatorKind === "agent" ? "Agente" : "Manual")}</TableCell></TableRow>;
                })}
              </TableBody>
            </Table>
          ) : (
            <div className="overflow-x-auto p-3">
              <div className="grid min-w-[1600px] grid-cols-8 gap-3">
                {SCRIPT_STATUSES.map((columnStatus) => {
                  const items = filteredScripts.filter((script) => script.status === columnStatus);
                  const columnClasses: Record<ContentScript["status"], string> = { future: "border-t-slate-400 bg-slate-500/5", idea: "border-t-amber-500 bg-amber-500/5", drafting: "border-t-violet-500 bg-violet-500/5", ready: "border-t-cyan-500 bg-cyan-500/5", created: "border-t-pink-500 bg-pink-500/5", edited: "border-t-indigo-500 bg-indigo-500/5", scheduled: "border-t-orange-500 bg-orange-500/5", uploaded: "border-t-emerald-500 bg-emerald-500/5" };
                  return <section key={columnStatus} className={`rounded-lg border border-line border-t-2 p-2.5 ${columnClasses[columnStatus]}`}><header className="mb-3"><span className="text-xs font-medium text-foreground">{SCRIPT_STATUS_LABELS[columnStatus]}</span></header><div className="space-y-2">{items.map((script) => <button key={script.id} type="button" onClick={() => setSelectedScriptId(script.id)} className="w-full rounded-md border border-line bg-background p-3 text-left shadow-sm transition hover:border-line-strong hover:bg-surface"><p className="line-clamp-2 text-sm font-medium text-foreground">{script.title}</p><div className="mt-3 flex items-center justify-between gap-2"><div className="flex gap-1">{script.targetPlatforms.map((item) => <PlatformIcon key={item} platform={item} className="size-3.5 text-secondary-foreground" />)}</div>{script.scheduledAt ? <span className="text-[10px] text-muted-foreground">{formatDate(script.scheduledAt)}</span> : null}</div></button>)}</div></section>;
                })}
              </div>
            </div>
          )}

          {!filteredScripts.length ? <div className="flex min-h-56 flex-col items-center justify-center gap-2 p-8 text-center"><SlidersHorizontal className="size-5 text-muted-foreground" /><p className="text-sm font-medium text-foreground">No hay guiones para estos filtros</p><p className="text-xs text-muted-foreground">Probá ajustar los filtros o crear un nuevo guion.</p></div> : null}
        </div>
      </div>
      <ScriptDrawer script={selectedScript} connections={connections} contentItems={contentItems} onClose={() => setSelectedScriptId(null)} onSave={saveScript} onDelete={deleteScript} />
    </>
  );
}
