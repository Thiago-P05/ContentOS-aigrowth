"use client";

import { ArrowDown, CalendarDays, Columns3, Filter, LayoutList, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { startTransition, useDeferredValue, useEffect, useState, type DragEvent } from "react";
import { format as formatCalendarDate } from "date-fns";
import { es } from "date-fns/locale";
import { PlatformIcon } from "@/components/platform-icon";
import { ScriptDrawer } from "@/components/scripts/script-drawer";
import { WorkflowColumnManager } from "@/components/scripts/workflow-column-manager";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatAccountName } from "@/lib/format";
import type { ScriptWorkflowColumn } from "@/lib/scripts";
import type { ContentScript, PlatformConnection } from "@/lib/types";

type WorkspaceView = "table" | "kanban";
type ScriptSortKey = "title" | "workflow" | "format" | "creator" | "scheduledAt" | "updatedAt";
type ScriptSort = { key: ScriptSortKey; direction: "asc" | "desc" };

const textCollator = new Intl.Collator("es", { sensitivity: "base", numeric: true });

function formatDate(value: string | null) {
  if (!value) return "Sin fecha";
  return new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}

const STATUS_BADGE_CLASSES: Record<NonNullable<ScriptWorkflowColumn["legacyStatus"]>, string> = {
  future: "border-line bg-surface text-secondary-foreground",
  idea: "border-primary/20 bg-primary/10 text-primary",
  drafting: "border-warning/20 bg-warning/10 text-warning",
  ready: "border-success/20 bg-success/10 text-success",
  created: "border-primary/20 bg-primary/10 text-primary",
  edited: "border-line bg-secondary text-secondary-foreground",
  scheduled: "border-warning/20 bg-warning/10 text-warning",
  uploaded: "border-success/20 bg-success/10 text-success",
};

const FORMAT_BADGE_CLASSES: Record<string, string> = {
  Reel: "border-primary/20 bg-primary/10 text-primary",
  Carrusel: "border-warning/20 bg-warning/10 text-warning",
  Historia: "border-success/20 bg-success/10 text-success",
  "Video y pantalla": "border-destructive/20 bg-destructive/10 text-destructive",
  POV: "border-line bg-secondary text-secondary-foreground",
  Entrevista: "border-primary/20 bg-primary/10 text-primary",
  "Talking head": "border-warning/20 bg-warning/10 text-warning",
  Texto: "border-line bg-surface text-secondary-foreground",
};

function StatusBadge({ column }: { column: ScriptWorkflowColumn | undefined }) {
  const className = column?.legacyStatus
    ? STATUS_BADGE_CLASSES[column.legacyStatus]
    : "border-line bg-surface text-secondary-foreground";

  return <Badge className={`h-5 rounded-full border px-1.5 text-[10px] ${className}`}>{column?.name ?? "Sin columna"}</Badge>;
}

function FormatBadge({ format }: { format: string | null }) {
  const className = format ? FORMAT_BADGE_CLASSES[format] ?? "border-line bg-surface text-secondary-foreground" : "border-line bg-surface text-secondary-foreground";

  return <Badge className={`h-5 rounded-full border px-1.5 text-[10px] ${className}`}>{format ?? "Sin formato"}</Badge>;
}

function getCreatorLabel(script: ContentScript) {
  const creatorName = script.creatorName?.trim() || script.creatorAgentId?.trim();
  return creatorName ?? (script.creatorKind === "agent" ? "Agente" : "Manual");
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

function FilterMultiSelect({
  label,
  selected,
  onSelectionChange,
  options,
}: {
  label: string;
  selected: string[];
  onSelectionChange: (value: string[]) => void;
  options: Array<{ value: string; label: string }>;
}) {
  const selectedLabels = options.filter((option) => selected.includes(option.value)).map((option) => option.label);
  const buttonLabel = selectedLabels.length === 0
    ? label
    : selectedLabels.length === 1
      ? selectedLabels[0]
      : `${selectedLabels.length} seleccionados`;

  const toggle = (value: string) => {
    onSelectionChange(selected.includes(value)
      ? selected.filter((item) => item !== value)
      : [...selected, value]);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="max-w-48 justify-between gap-2 font-normal" aria-label={label}>
          <span className="truncate">{buttonLabel}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-2">
        <div className="space-y-1" role="group" aria-label={label}>
          {options.map((option) => (
            <label key={option.value} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-surface">
              <input type="checkbox" checked={selected.includes(option.value)} onChange={() => toggle(option.value)} className="size-3.5 accent-primary" />
              <span className="min-w-0 truncate">{option.label}</span>
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function SortHeader({
  label,
  sort,
  sortKey,
  onSort,
  className,
}: {
  label: string;
  sort: ScriptSort;
  sortKey: ScriptSortKey;
  onSort: (key: ScriptSortKey) => void;
  className?: string;
}) {
  const isActive = sort.key === sortKey;
  return (
    <TableHead className={className} aria-sort={isActive ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => onSort(sortKey)} className="inline-flex items-center gap-1 text-left hover:text-foreground">
        {label}
        <ArrowDown className={`size-3 transition-transform ${isActive && sort.direction === "asc" ? "rotate-180 text-foreground" : isActive ? "text-foreground" : "text-muted-foreground"}`} aria-hidden />
      </button>
    </TableHead>
  );
}

type ScriptContentItem = {
  id: string;
  title: string | null;
  caption: string | null;
  platform: string;
  publishedAt: string;
};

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

export function ScriptsWorkspace({ initialScripts, connections, contentItems, workflowColumns: initialWorkflowColumns }: { initialScripts: ContentScript[]; connections: PlatformConnection[]; contentItems: ScriptContentItem[]; workflowColumns: ScriptWorkflowColumn[] }) {
  const [scripts, setScripts] = useState(initialScripts);
  const [workflowColumns, setWorkflowColumns] = useState(initialWorkflowColumns);
  const [visibleColumnIds, setVisibleColumnIds] = useState(() => new Set(initialWorkflowColumns.map((column) => column.id)));
  const [selectedScriptId, setSelectedScriptId] = useState<string | null>(null);
  const [view, setView] = useState<WorkspaceView>("table");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [workflowColumnIds, setWorkflowColumnIds] = useState<string[]>([]);
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [connectionIds, setConnectionIds] = useState<string[]>([]);
  const [selectedFormats, setSelectedFormats] = useState<string[]>([]);
  const [creatorKinds, setCreatorKinds] = useState<string[]>([]);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [sort, setSort] = useState<ScriptSort>({ key: "updatedAt", direction: "desc" });
  const [draggedScriptId, setDraggedScriptId] = useState<string | null>(null);
  const [dropWorkflowColumnId, setDropWorkflowColumnId] = useState<string | null>(null);
  const [movingScriptId, setMovingScriptId] = useState<string | null>(null);
  const [kanbanStatus, setKanbanStatus] = useState("");

  useEffect(() => {
    const storageKey = "content-os:script-kanban-visible-columns:v1";
    const stored = window.localStorage.getItem(storageKey);
    if (!stored) return;

    try {
      const hiddenIds = JSON.parse(stored) as unknown;
      if (Array.isArray(hiddenIds)) {
        const hidden = new Set(hiddenIds.filter((id): id is string => typeof id === "string"));
        startTransition(() => {
          setVisibleColumnIds(new Set(workflowColumns.filter((column) => !hidden.has(column.id)).map((column) => column.id)));
        });
      }
    } catch {
      window.localStorage.removeItem(storageKey);
    }
  }, [workflowColumns]);

  const activeFilters = [workflowColumnIds.length, platforms.length, connectionIds.length, selectedFormats.length, creatorKinds.length, Boolean(fromDate), Boolean(toDate)].filter(Boolean).length;
  const normalizedQuery = deferredQuery.trim().toLocaleLowerCase("es");
  const filteredScripts = scripts.filter((script) => {
    const scheduledDay = script.scheduledAt?.slice(0, 10) ?? "";
    return (
      (!normalizedQuery || `${script.title} ${script.format ?? ""}`.toLocaleLowerCase("es").includes(normalizedQuery)) &&
       (workflowColumnIds.length === 0 || workflowColumnIds.includes(script.workflowColumnId)) &&
       (platforms.length === 0 || script.targetPlatforms.some((platform) => platforms.includes(platform))) &&
       (connectionIds.length === 0 || script.targetConnectionIds.some((connectionId) => connectionIds.includes(connectionId))) &&
       (selectedFormats.length === 0 || (script.format !== null && selectedFormats.includes(script.format))) &&
       (creatorKinds.length === 0 || creatorKinds.includes(script.creatorKind)) &&
       (!fromDate || (scheduledDay && scheduledDay >= fromDate)) &&
       (!toDate || (scheduledDay && scheduledDay <= toDate))
    );
  });
  const selectedScript = scripts.find((script) => script.id === selectedScriptId) ?? null;
  const formats = [...new Set(scripts.map((script) => script.format).filter((value): value is string => Boolean(value)))].sort();
  const workflowColumnsById = new Map(workflowColumns.map((column) => [column.id, column]));
  const visibleWorkflowColumns = workflowColumns.filter((column) => visibleColumnIds.has(column.id));
  const sortedScripts = [...filteredScripts].sort((left, right) => {
    const compareNullable = (leftValue: string | null | undefined, rightValue: string | null | undefined) => {
      if (!leftValue && !rightValue) return 0;
      if (!leftValue) return 1;
      if (!rightValue) return -1;
      return textCollator.compare(leftValue, rightValue);
    };
    let comparison = 0;

    switch (sort.key) {
      case "title":
        comparison = compareNullable(left.title, right.title);
        break;
      case "workflow": {
        const leftColumn = workflowColumnsById.get(left.workflowColumnId);
        const rightColumn = workflowColumnsById.get(right.workflowColumnId);
        if (!leftColumn || !rightColumn) {
          comparison = compareNullable(leftColumn?.name, rightColumn?.name);
        } else {
          comparison = leftColumn.position - rightColumn.position || textCollator.compare(leftColumn.name, rightColumn.name);
        }
        break;
      }
      case "format":
        comparison = compareNullable(left.format, right.format);
        break;
      case "creator":
        comparison = textCollator.compare(getCreatorLabel(left), getCreatorLabel(right));
        break;
      case "scheduledAt":
        comparison = compareNullable(left.scheduledAt, right.scheduledAt);
        break;
      case "updatedAt":
        comparison = compareNullable(left.updatedAt, right.updatedAt);
        break;
    }

    if (comparison !== 0) {
      const hasMissingValue =
        (sort.key === "format" && (!left.format || !right.format)) ||
        (sort.key === "scheduledAt" && (!left.scheduledAt || !right.scheduledAt)) ||
        (sort.key === "workflow" && (!workflowColumnsById.has(left.workflowColumnId) || !workflowColumnsById.has(right.workflowColumnId)));
      return hasMissingValue ? comparison : comparison * (sort.direction === "asc" ? 1 : -1);
    }

    return left.id.localeCompare(right.id);
  });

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

  const updateColumnVisibility = (columnId: string, visible: boolean) => {
    setVisibleColumnIds((current) => {
      const next = new Set(current);
      if (visible) next.add(columnId); else next.delete(columnId);
      const hiddenColumnIds = workflowColumns.filter((column) => !next.has(column.id)).map((column) => column.id);
      window.localStorage.setItem("content-os:script-kanban-visible-columns:v1", JSON.stringify(hiddenColumnIds));
      return next;
    });
  };

  const createWorkflowColumn = async (name: string) => {
    const column = await request<ScriptWorkflowColumn>("/api/script-workflow-columns", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    startTransition(() => {
      setWorkflowColumns((current) => [...current, column]);
      updateColumnVisibility(column.id, true);
    });
  };

  const renameWorkflowColumn = async (column: ScriptWorkflowColumn, name: string) => {
    const renamed = await request<ScriptWorkflowColumn>(`/api/script-workflow-columns/${column.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
    startTransition(() => setWorkflowColumns((current) => current.map((item) => (item.id === renamed.id ? renamed : item))));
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
        workflowColumnId: script.workflowColumnId,
        format: script.format,
        scheduledAt: script.scheduledAt,
        targetPlatforms: script.targetPlatforms,
        targetConnectionIds: script.targetConnectionIds,
        creatorKind: script.creatorKind,
        creatorName: script.creatorName,
        creatorAgentId: script.creatorAgentId,
      }),
    });
    startTransition(() => setScripts((current) => current.map((item) => (item.id === saved.id ? saved : item))));
  };

  const changePublishedContent = async (scriptId: string, nextContentItemId: string | null) => {
    const script = scripts.find((item) => item.id === scriptId);
    if (!script) throw new Error("No se encontró el guion.");
    if (script.sourceContentItemId === nextContentItemId) return script;

    const contentItemId = nextContentItemId ?? script.sourceContentItemId;
    if (!contentItemId) return script;
    const expectedCurrentScriptId = scripts.find((item) => item.sourceContentItemId === contentItemId)?.id ?? null;
    const payload = await request<{ scripts: ContentScript[] }>(`/api/content/${contentItemId}/script-association`, {
      method: "PUT",
      body: JSON.stringify({
        scriptId: nextContentItemId ? scriptId : null,
        expectedCurrentScriptId,
      }),
    });
    const changedScripts = new Map(payload.scripts.map((item) => [item.id, item]));
    const saved = changedScripts.get(scriptId);
    if (!saved) throw new Error("No se pudo actualizar la pieza publicada del guion.");

    startTransition(() => setScripts((current) => current.map((item) => changedScripts.get(item.id) ?? item)));
    return saved;
  };

  const moveScriptToColumn = async (scriptId: string, nextWorkflowColumnId: string) => {
    const original = scripts.find((script) => script.id === scriptId);
    const destination = workflowColumnsById.get(nextWorkflowColumnId);
    if (!original || !destination || original.workflowColumnId === nextWorkflowColumnId) return;

    setMovingScriptId(scriptId);
    setKanbanStatus(`Moviendo “${original.title}” a ${destination.name}.`);
    startTransition(() => setScripts((current) => current.map((script) => (
      script.id === scriptId ? { ...script, workflowColumnId: nextWorkflowColumnId } : script
    ))));

    try {
      const saved = await request<ContentScript>(`/api/scripts/${scriptId}`, {
        method: "PATCH",
        body: JSON.stringify({ workflowColumnId: nextWorkflowColumnId }),
      });
      startTransition(() => setScripts((current) => current.map((script) => (script.id === saved.id ? saved : script))));
      setKanbanStatus(
        workflowColumnIds.length > 0 && !workflowColumnIds.includes(nextWorkflowColumnId)
          ? `Movido a ${destination.name}. El filtro actual oculta este guion.`
          : `Movido a ${destination.name}.`,
      );
    } catch (error) {
      startTransition(() => setScripts((current) => current.map((script) => (script.id === original.id ? original : script))));
      setKanbanStatus(error instanceof Error ? error.message : "No se pudo mover el guion.");
    } finally {
      setMovingScriptId(null);
      setDraggedScriptId(null);
      setDropWorkflowColumnId(null);
    }
  };

  const handleKanbanDragStart = (event: DragEvent<HTMLElement>, scriptId: string) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-contentos-script", scriptId);
    event.dataTransfer.setData("text/plain", scriptId);
    setDraggedScriptId(scriptId);
  };

  const deleteScript = async (scriptId: string) => {
    await request<void>(`/api/scripts/${scriptId}`, { method: "DELETE" });
    startTransition(() => {
      setScripts((current) => current.filter((item) => item.id !== scriptId));
      setSelectedScriptId(null);
    });
  };

  const clearFilters = () => {
    setWorkflowColumnIds([]); setPlatforms([]); setConnectionIds([]); setSelectedFormats([]); setCreatorKinds([]); setFromDate(""); setToDate(""); setQuery("");
  };

  const toggleSort = (key: ScriptSortKey) => {
    setSort((current) => current.key === key
      ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
      : { key, direction: "asc" });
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
            <div className="flex items-center gap-2">
              {view === "kanban" ? <WorkflowColumnManager columns={workflowColumns} visibleColumnIds={visibleColumnIds} onVisibilityChange={updateColumnVisibility} onCreate={createWorkflowColumn} onRename={renameWorkflowColumn} disabled={isPending} /> : null}
              <div className="flex items-center gap-1 rounded-lg border border-line bg-surface p-1">
                <button type="button" onClick={() => setView("table")} className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs ${view === "table" ? "bg-surface-elevated text-foreground" : "text-muted-foreground"}`} aria-pressed={view === "table"}><LayoutList className="size-3.5" />Tabla</button>
                <button type="button" onClick={() => setView("kanban")} className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs ${view === "kanban" ? "bg-surface-elevated text-foreground" : "text-muted-foreground"}`} aria-pressed={view === "kanban"}><Columns3 className="size-3.5" />Kanban</button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface/40 p-3">
            <span className="flex items-center gap-1.5 text-xs font-medium text-secondary-foreground"><Filter className="size-3.5" />Filtros{activeFilters ? ` (${activeFilters})` : ""}</span>
            <FilterMultiSelect label="Todas las columnas" selected={workflowColumnIds} onSelectionChange={setWorkflowColumnIds} options={workflowColumns.map((column) => ({ value: column.id, label: column.name }))} />
            <FilterMultiSelect label="Todas las redes" selected={platforms} onSelectionChange={setPlatforms} options={[{ value: "instagram", label: "Instagram" }, { value: "tiktok", label: "TikTok" }, { value: "youtube", label: "YouTube" }, { value: "linkedin", label: "LinkedIn" }]} />
            <FilterMultiSelect label="Todas las cuentas" selected={connectionIds} onSelectionChange={setConnectionIds} options={connections.map((connection) => ({ value: connection.id, label: formatAccountName(connection.accountUsername ?? connection.displayName, connection.platform) }))} />
            <FilterMultiSelect label="Todos los formatos" selected={selectedFormats} onSelectionChange={setSelectedFormats} options={formats.map((item) => ({ value: item, label: item }))} />
            <FilterMultiSelect label="Todo creador" selected={creatorKinds} onSelectionChange={setCreatorKinds} options={[{ value: "manual", label: "Manual" }, { value: "agent", label: "Agente" }]} />
            <FilterDatePicker label="Desde" value={fromDate} onValueChange={setFromDate} />
            <FilterDatePicker label="Hasta" value={toDate} onValueChange={setToDate} />
            {activeFilters || query ? <button type="button" onClick={clearFilters} className="flex items-center gap-1 px-1 text-xs text-muted-foreground hover:text-foreground"><X className="size-3.5" />Limpiar</button> : null}
          </div>

          {view === "table" ? (
            <Table>
              <TableHeader><TableRow><SortHeader label="Guion" sort={sort} sortKey="title" onSort={toggleSort} className="min-w-[300px]" /><SortHeader label="Estado" sort={sort} sortKey="workflow" onSort={toggleSort} /><SortHeader label="Formato" sort={sort} sortKey="format" onSort={toggleSort} /><SortHeader label="Creado por" sort={sort} sortKey="creator" onSort={toggleSort} /><SortHeader label="Programación" sort={sort} sortKey="scheduledAt" onSort={toggleSort} /><SortHeader label="Actualizado" sort={sort} sortKey="updatedAt" onSort={toggleSort} /></TableRow></TableHeader>
              <TableBody>
                {sortedScripts.map((script) => {
                   return <TableRow key={script.id}><TableCell><button type="button" onClick={() => setSelectedScriptId(script.id)} className="block max-w-[360px] truncate text-left font-medium text-foreground hover:underline">{script.title}</button><div className="mt-1"><ScriptPlatforms script={script} /></div></TableCell><TableCell><StatusBadge column={workflowColumnsById.get(script.workflowColumnId)} /></TableCell><TableCell><FormatBadge format={script.format} /></TableCell><TableCell className="whitespace-nowrap text-xs text-secondary-foreground">{getCreatorLabel(script)}</TableCell><TableCell className="whitespace-nowrap text-xs text-secondary-foreground">{formatDate(script.scheduledAt)}</TableCell><TableCell className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(script.updatedAt)}</TableCell></TableRow>;
                })}
              </TableBody>
            </Table>
          ) : (
            <div className="p-3">
               <p className="sr-only" role="status" aria-live="polite">{kanbanStatus}</p>
               <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3">
                  {visibleWorkflowColumns.map((column) => {
                    const items = filteredScripts.filter((script) => script.workflowColumnId === column.id);
                     return <section key={column.id} aria-labelledby={`kanban-column-${column.id}`} onDragOver={(event) => { event.preventDefault(); if (draggedScriptId) setDropWorkflowColumnId(column.id); }} onDragLeave={() => setDropWorkflowColumnId((current) => current === column.id ? null : current)} onDrop={(event) => { event.preventDefault(); const scriptId = event.dataTransfer.getData("application/x-contentos-script") || draggedScriptId; if (scriptId) void moveScriptToColumn(scriptId, column.id); }} className={`min-w-0 rounded-lg border bg-surface p-2.5 transition-colors ${dropWorkflowColumnId === column.id ? "border-primary bg-primary/5" : "border-line"}`}><header className="mb-3 flex items-center justify-between gap-2"><div className="min-w-0"><StatusBadge column={column} /></div><span className="shrink-0 rounded-full bg-background px-2 py-0.5 text-[10px] text-muted-foreground">{items.length}</span></header><div className="space-y-2">{items.map((script) => <article key={script.id} draggable={movingScriptId !== script.id} onDragStart={(event) => handleKanbanDragStart(event, script.id)} onDragEnd={() => { setDraggedScriptId(null); setDropWorkflowColumnId(null); }} className={`min-w-0 rounded-md border border-line bg-background p-3 text-left shadow-sm transition ${draggedScriptId === script.id ? "opacity-50" : "hover:border-line-strong hover:bg-surface"}`}><button type="button" onClick={() => setSelectedScriptId(script.id)} className="block min-w-0 w-full text-left"><p className="line-clamp-2 text-sm font-medium text-foreground">{script.title}</p><div className="mt-2"><FormatBadge format={script.format} /></div><div className="mt-3 flex items-center justify-between gap-2"><div className="flex min-w-0 gap-1">{script.targetPlatforms.map((item) => <PlatformIcon key={item} platform={item} className="size-3.5 shrink-0 text-secondary-foreground" />)}</div>{script.scheduledAt ? <span className="shrink-0 text-[10px] text-muted-foreground">{formatDate(script.scheduledAt)}</span> : null}</div></button><label className="mt-3 block text-[10px] text-muted-foreground">Mover a columna<select value={script.workflowColumnId} onChange={(event) => void moveScriptToColumn(script.id, event.target.value)} disabled={movingScriptId === script.id} className="mt-1 w-full rounded border border-line bg-surface px-2 py-1 text-xs text-foreground outline-none focus:border-line-strong">{visibleWorkflowColumns.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label></article>)}</div></section>;
                  })}
              </div>
            </div>
          )}

          {!filteredScripts.length ? <div className="flex min-h-56 flex-col items-center justify-center gap-2 p-8 text-center"><SlidersHorizontal className="size-5 text-muted-foreground" /><p className="text-sm font-medium text-foreground">No hay guiones para estos filtros</p><p className="text-xs text-muted-foreground">Probá ajustar los filtros o crear un nuevo guion.</p></div> : null}
        </div>
      </div>
      <ScriptDrawer script={selectedScript} connections={connections} contentItems={contentItems} associatedContentItemIds={scripts.filter((script) => script.id !== selectedScriptId && script.sourceContentItemId).map((script) => script.sourceContentItemId!)} workflowColumns={workflowColumns} onClose={() => setSelectedScriptId(null)} onSave={saveScript} onChangePublishedContent={changePublishedContent} onDelete={deleteScript} />
    </>
  );
}
