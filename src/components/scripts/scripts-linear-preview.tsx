"use client";

import { CalendarDays, ChevronDown, CirclePlus, Columns3, Eye, EyeOff, LayoutList, Search, Trash2, X } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, type ReactNode, startTransition, useDeferredValue, useState } from "react";
import dynamic from "next/dynamic";
import { format as formatCalendarDate } from "date-fns";
import { es } from "date-fns/locale";
import { PlatformIcon } from "@/components/platform-icon";
import { WorkflowColumnManager } from "@/components/scripts/workflow-column-manager";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SCRIPT_STATUSES, type ScriptStatus, type ScriptWorkflowColumn } from "@/lib/scripts";
import type { ContentLibraryItem, ContentScript, ContentScriptSummary, PlatformConnection } from "@/lib/types";

function toScriptSummary(script: ContentScript): ContentScriptSummary {
  return {
    id: script.id,
    title: script.title,
    status: script.status,
    workflowColumnId: script.workflowColumnId,
    format: script.format,
    scheduledAt: script.scheduledAt,
    sourceContentItemId: script.sourceContentItemId,
    targetPlatforms: script.targetPlatforms,
    targetConnectionIds: script.targetConnectionIds,
    creatorKind: script.creatorKind,
    creatorName: script.creatorName,
    creatorAgentId: script.creatorAgentId,
    createdAt: script.createdAt,
    updatedAt: script.updatedAt,
  };
}

const ScriptDrawer = dynamic(() => import("@/components/scripts/script-drawer").then((mod) => ({ default: mod.ScriptDrawer })));

type ScriptView = "table" | "kanban";
type TableColumn = "title" | "status" | "format" | "platforms" | "accounts" | "creator" | "scheduled" | "updated";

const SCRIPT_STATUS_LABELS: Record<ScriptStatus, string> = {
  future: "Futuro",
  idea: "Idea",
  drafting: "Borrador",
  ready: "Listo",
  created: "Creado",
  edited: "Editado",
  scheduled: "Programado",
  uploaded: "Publicado",
};

const STATUS_CLASSES: Record<ScriptStatus, string> = {
  future: "border-slate-400/30 bg-slate-500/10 text-slate-600 dark:text-slate-300",
  idea: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  drafting: "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  ready: "border-cyan-500/30 bg-cyan-700/10 text-cyan-700 dark:text-cyan-300",
  created: "border-pink-500/30 bg-pink-500/10 text-pink-700 dark:text-pink-300",
  edited: "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  scheduled: "border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300",
  uploaded: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
};

const STATUS_DOT_CLASSES: Record<ScriptStatus, string> = {
  future: "bg-slate-400",
  idea: "bg-amber-500",
  drafting: "bg-violet-500",
  ready: "bg-cyan-500",
  created: "bg-pink-500",
  edited: "bg-indigo-500",
  scheduled: "bg-orange-500",
  uploaded: "bg-emerald-500",
};

const DEFAULT_COLUMN_WIDTHS: Record<TableColumn, number> = {
  title: 240,
  status: 138,
  format: 132,
  platforms: 96,
  accounts: 168,
  creator: 140,
  scheduled: 145,
  updated: 145,
};

const MIN_COLUMN_WIDTHS: Record<TableColumn, number> = {
  title: 150,
  status: 112,
  format: 100,
  platforms: 76,
  accounts: 110,
  creator: 100,
  scheduled: 120,
  updated: 120,
};

function formatDate(value: string | null) {
  if (!value) return "Sin fecha";
  return new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}

function StatusPill({ column }: { column: ScriptWorkflowColumn | undefined }) {
  const legacyStatus = column?.legacyStatus;
  const className = legacyStatus ? STATUS_CLASSES[legacyStatus] : "border-line bg-surface text-secondary-foreground";
  return <span className={`inline-flex h-6 items-center rounded-full border px-2 text-xs font-medium ${className}`}>{column?.name ?? "Sin columna"}</span>;
}

function FilterMenu({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  const [open, setOpen] = useState(false);
  const selectedOption = options.find((option) => option.value === value) ?? options[0];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex h-8 max-w-[220px] items-center gap-2 rounded-full border border-line bg-background px-3 text-xs shadow-[0_1px_1px_rgb(0_0_0_/_0.02)] transition-colors duration-150 hover:bg-surface-hover">
          <span className="text-muted-foreground">{label}</span>
          <span className="truncate font-medium text-foreground">{selectedOption.label}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-52 gap-0 rounded-xl border border-line bg-popover p-1 shadow-[var(--shadow-card-full)]">
        <p className="px-2 py-1.5 text-xs text-muted-foreground">{label}</p>
        {options.map((option) => {
          const isSelected = option.value === value;
          return <button key={option.value} type="button" onClick={() => { onChange(option.value); setOpen(false); }} className={`flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs transition-colors duration-150 ${isSelected ? "bg-surface-elevated font-medium text-foreground" : "text-secondary-foreground hover:bg-surface-hover hover:text-foreground"}`}><span className={`size-1.5 shrink-0 rounded-full ${isSelected ? "bg-emerald-500" : "bg-transparent"}`} />{option.label}</button>;
        })}
      </PopoverContent>
    </Popover>
  );
}

function ResizableHeader({
  column,
  label,
  onResizeStart,
  onResizeBy,
}: {
  column: TableColumn;
  label: string;
  onResizeStart: (column: TableColumn, event: ReactPointerEvent<HTMLButtonElement>) => void;
  onResizeBy: (column: TableColumn, delta: number) => void;
}) {
  return (
    <th className="relative pr-5 font-medium">
      {label}
      <button
        type="button"
        onPointerDown={(event) => onResizeStart(column, event)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            onResizeBy(column, -16);
          }
          if (event.key === "ArrowRight") {
            event.preventDefault();
            onResizeBy(column, 16);
          }
        }}
        className="absolute -right-1 top-0 h-full w-3 cursor-col-resize touch-none before:absolute before:inset-y-2 before:left-1/2 before:w-px before:bg-transparent hover:before:bg-line-strong focus-visible:before:bg-focus"
        aria-label={`Cambiar ancho de la columna ${label}`}
      />
    </th>
  );
}

function BulkActionMenu({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-background px-2.5 text-xs font-medium text-secondary-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground">{label}<ChevronDown className="size-3.5 text-muted-foreground" /></button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-48 gap-0 rounded-xl border border-line bg-popover p-1 shadow-[var(--shadow-card-full)]">
        <p className="px-2 py-1.5 text-xs text-muted-foreground">{label}</p>
        {children}
      </PopoverContent>
    </Popover>
  );
}

export function ScriptsLinearPreview({
  initialScripts,
  connections,
  contentItems,
  workflowColumns: initialWorkflowColumns,
}: {
  initialScripts: ContentScriptSummary[];
  connections: PlatformConnection[];
  contentItems: ContentLibraryItem[];
  workflowColumns: ScriptWorkflowColumn[];
}) {
  const [allScripts, setAllScripts] = useState(initialScripts);
  const [scriptDetails, setScriptDetails] = useState<Map<string, ContentScript>>(() => new Map());
  const [editorLoadState, setEditorLoadState] = useState<"idle" | "loading" | "error">("idle");
  const [workflowColumns, setWorkflowColumns] = useState(initialWorkflowColumns);
  const [query, setQuery] = useState("");
  const [workflowColumnId, setWorkflowColumnId] = useState("all");
  const [format, setFormat] = useState("all");
  const [connectionId, setConnectionId] = useState("all");
  const [sort, setSort] = useState<"updated" | "scheduled">("updated");
  const [view, setView] = useState<ScriptView>("table");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [columnWidths, setColumnWidths] = useState(DEFAULT_COLUMN_WIDTHS);
  const [editingScriptId, setEditingScriptId] = useState<string | null>(null);
  const [bulkState, setBulkState] = useState<"idle" | "saving" | "error">("idle");
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);
  const [bulkCleanupWarning, setBulkCleanupWarning] = useState(false);
  const [lastBulkRequest, setLastBulkRequest] = useState<Record<string, unknown> | null>(null);
  const [isBulkDateOpen, setIsBulkDateOpen] = useState(false);
  const [isBulkDeleteDialogOpen, setIsBulkDeleteDialogOpen] = useState(false);
  const [draggingScriptId, setDraggingScriptId] = useState<string | null>(null);
  const [dropWorkflowColumnId, setDropWorkflowColumnId] = useState<string | null>(null);
  const [movingScriptIds, setMovingScriptIds] = useState<Set<string>>(() => new Set());
  const [moveError, setMoveError] = useState<string | null>(null);
  const [hiddenColumnIds, setHiddenColumnIds] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();

    const storageKey = "content-os:script-kanban-hidden-columns:v1";
    try {
      const hiddenIds = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]") as unknown;
      return Array.isArray(hiddenIds)
        ? new Set(hiddenIds.filter((id): id is string => typeof id === "string"))
        : new Set();
    } catch {
      window.localStorage.removeItem(storageKey);
      return new Set();
    }
  });
  const [isHiddenColumnsOpen, setIsHiddenColumnsOpen] = useState(false);
  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = deferredQuery.trim().toLocaleLowerCase("es");
  const formats = [...new Set(allScripts.map((script) => script.format).filter((value): value is string => Boolean(value)))].sort();
  const workflowColumnOptions = [{ value: "all", label: "Todas" }, ...workflowColumns.map((column) => ({ value: column.id, label: column.name }))];
  const formatOptions = [{ value: "all", label: "Todos" }, ...formats.map((item) => ({ value: item, label: item }))];
  const connectionOptions = [{ value: "all", label: "Todas" }, ...connections.map((connection) => ({ value: connection.id, label: connection.accountUsername ?? connection.displayName ?? connection.platform }))];
  const sortOptions = [{ value: "updated", label: "Actualizados" }, { value: "scheduled", label: "Publicación" }];
  const workflowColumnsById = new Map(workflowColumns.map((column) => [column.id, column]));
  const visibleWorkflowColumns = workflowColumns.filter((column) => !hiddenColumnIds.has(column.id));
  const scripts = allScripts
    .filter((script) => (
      (workflowColumnId === "all" || script.workflowColumnId === workflowColumnId) &&
      (format === "all" || script.format === format) &&
      (connectionId === "all" || script.targetConnectionIds.includes(connectionId)) &&
      (!normalizedQuery || `${script.title} ${script.creatorName ?? ""}`.toLocaleLowerCase("es").includes(normalizedQuery))
    ))
    .sort((left, right) => {
      const leftValue = sort === "updated" ? left.updatedAt : left.scheduledAt ?? "9999-12-31";
      const rightValue = sort === "updated" ? right.updatedAt : right.scheduledAt ?? "9999-12-31";
      return sort === "updated" ? rightValue.localeCompare(leftValue) : leftValue.localeCompare(rightValue);
    });
  const editingScript = editingScriptId ? scriptDetails.get(editingScriptId) ?? null : null;
  const allVisibleSelected = scripts.length > 0 && scripts.every((script) => selectedIds.has(script.id));
  const selectedScripts = allScripts.filter((script) => selectedIds.has(script.id));
  const tableWidth = 44 + Object.values(columnWidths).reduce((total, width) => total + width, 0);

  const request = async <T,>(url: string, options?: RequestInit) => {
    const method = (options?.method ?? "GET").toUpperCase();
    const headers = new Headers(options?.headers);
    if (method !== "GET" && method !== "HEAD" && !headers.has("Content-Type") && !(options?.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
    const response = await fetch(url, {
      cache: "no-store",
      credentials: "same-origin",
      ...options,
      headers,
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      throw new Error(payload?.error ?? "No se pudo guardar el guion.");
    }
    return (response.status === 204 ? null : await response.json()) as T;
  };

  const rememberScript = (script: ContentScript) => {
    const summary = toScriptSummary(script);
    setScriptDetails((current) => new Map(current).set(script.id, script));
    setAllScripts((current) => current.map((item) => item.id === summary.id ? summary : item));
    return summary;
  };

  const persistScript = async (script: ContentScript) => request<ContentScript>(`/api/scripts/${script.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: script.title,
        document: script.document,
        status: script.status,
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

  const persistSummary = async (script: ContentScriptSummary) => request<ContentScript>(`/api/scripts/${script.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: script.title,
        status: script.status,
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

  const saveScript = async (script: ContentScript) => {
    rememberScript(await persistScript(script));
  };

  const loadScriptDetail = (scriptId: string) => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);
    setEditorLoadState("loading");
    void request<ContentScript>(`/api/scripts/${scriptId}`, { signal: controller.signal })
      .then((script) => {
        setScriptDetails((current) => new Map(current).set(script.id, script));
        setAllScripts((current) => current.map((item) => (
          item.id === script.id ? toScriptSummary(script) : item
        )));
        setEditorLoadState("idle");
      })
      .catch(() => setEditorLoadState("error"))
      .finally(() => window.clearTimeout(timeoutId));
  };

  const openScript = (scriptId: string) => {
    setEditingScriptId(scriptId);
    if (scriptDetails.has(scriptId)) {
      setEditorLoadState("idle");
      return;
    }
    loadScriptDetail(scriptId);
  };

  const createScript = async () => {
    const defaultColumn = workflowColumns.find((column) => column.isDefault) ?? workflowColumns[0];
    if (!defaultColumn) {
      setMoveError("No hay columnas disponibles para crear un guion.");
      return;
    }

    setMoveError(null);
    try {
      const created = await request<ContentScript>("/api/scripts", {
        method: "POST",
        body: JSON.stringify({ workflowColumnId: defaultColumn.id }),
      });
      startTransition(() => {
        setScriptDetails((current) => new Map(current).set(created.id, created));
        setAllScripts((current) => [toScriptSummary(created), ...current]);
        setEditorLoadState("idle");
        setEditingScriptId(created.id);
      });
    } catch {
      setMoveError("No se pudo crear el guion. Intentá nuevamente.");
    }
  };

  type BulkResult =
    | { id: string; outcome: "updated"; script: ContentScriptSummary }
    | { id: string; outcome: "deleted"; assetCleanup: "not_needed" | "completed" | "failed" }
    | { id: string; outcome: "not_found" }
    | { id: string; outcome: "failed"; code: string; message: string };

  const applyBulkResults = (results: BulkResult[]) => {
    const updated = results.filter((result): result is Extract<BulkResult, { outcome: "updated" }> => result.outcome === "updated");
    const removedIds = new Set(results.filter((result) => result.outcome === "deleted" || result.outcome === "not_found").map((result) => result.id));
    const failedIds = new Set(results.filter((result) => result.outcome === "failed").map((result) => result.id));
    const updatedCount = updated.length;
    const deletedCount = results.filter((result) => result.outcome === "deleted").length;
    const missingCount = results.filter((result) => result.outcome === "not_found").length;
    const failedCount = failedIds.size;
    setBulkMessage(`${updatedCount} updated, ${deletedCount} deleted, ${missingCount} missing, ${failedCount} failed`);
    setBulkCleanupWarning(results.some((result) => result.outcome === "deleted" && result.assetCleanup === "failed"));
    startTransition(() => {
      setAllScripts((current) => current
        .filter((script) => !removedIds.has(script.id))
        .map((script) => updated.find((result) => result.id === script.id)?.script ?? script));
      setScriptDetails((current) => {
        const next = new Map(current);
        for (const id of removedIds) next.delete(id);
        return next;
      });
      setSelectedIds(failedCount > 0 ? failedIds : new Set<string>());
    });
    setBulkState(failedCount > 0 ? "error" : "idle");
    if (failedCount === 0) setIsBulkDeleteDialogOpen(false);
    return failedCount;
  };

  const runBulk = async (body: Record<string, unknown>) => {
    if (bulkState === "saving") return;
    setBulkState("saving");
    setBulkMessage(null);
    setBulkCleanupWarning(false);
    setLastBulkRequest(body);
    try {
      const payload = await request<{ results: BulkResult[] }>("/api/scripts/bulk", {
        method: "POST",
        body: JSON.stringify(body),
      });
      applyBulkResults(payload.results);
    } catch {
      setBulkState("error");
    }
  };

  const deleteScript = async (scriptId: string) => {
    await request<void>(`/api/scripts/${scriptId}`, { method: "DELETE" });
    startTransition(() => {
      setScriptDetails((current) => {
        const next = new Map(current);
        next.delete(scriptId);
        return next;
      });
      setAllScripts((current) => current.filter((item) => item.id !== scriptId));
      setSelectedIds((current) => {
        const next = new Set(current);
        next.delete(scriptId);
        return next;
      });
      setEditingScriptId(null);
    });
  };

  const changePublishedContent = async (scriptId: string, nextContentItemId: string | null) => {
    const script = allScripts.find((item) => item.id === scriptId);
    if (!script) throw new Error("No se encontró el guion.");
    const currentDetail = scriptDetails.get(scriptId);
    if (script.sourceContentItemId === nextContentItemId) {
      if (currentDetail) return currentDetail;
      throw new Error("El editor todavía no cargó el guion.");
    }

    const contentItemId = nextContentItemId ?? script.sourceContentItemId;
    if (!contentItemId) {
      if (currentDetail) return currentDetail;
      throw new Error("El editor todavía no cargó el guion.");
    }
    const expectedCurrentScriptId = allScripts.find((item) => item.sourceContentItemId === contentItemId)?.id ?? null;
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

    startTransition(() => {
      setScriptDetails((current) => {
        const next = new Map(current);
        for (const item of payload.scripts) next.set(item.id, item);
        return next;
      });
      setAllScripts((current) => current.map((item) => {
        const changed = changedScripts.get(item.id);
        return changed ? toScriptSummary(changed) : item;
      }));
    });
    return saved;
  };

  const deleteSelectedScripts = async () => {
    const ids = lastBulkRequest?.action === "delete" && bulkState === "error"
      ? (lastBulkRequest.ids as string[])
      : selectedScripts.map((script) => script.id);
    if (!ids.length) return;
    await runBulk({ action: "delete", ids });
  };

  const moveScriptToColumn = async (scriptId: string, nextWorkflowColumnId: string) => {
    const currentScript = allScripts.find((script) => script.id === scriptId);
    if (!currentScript || currentScript.workflowColumnId === nextWorkflowColumnId || movingScriptIds.has(scriptId)) return;

    const updatedScript = { ...currentScript, workflowColumnId: nextWorkflowColumnId };
    setMoveError(null);
    setMovingScriptIds((current) => new Set(current).add(scriptId));
    startTransition(() => {
      setAllScripts((current) => current.map((script) => (script.id === scriptId ? updatedScript : script)));
    });

    try {
      const saved = await persistSummary(updatedScript);
      startTransition(() => {
        rememberScript(saved);
      });
    } catch {
      startTransition(() => {
        setAllScripts((current) => current.map((script) => (
          script.id === scriptId && script.workflowColumnId === nextWorkflowColumnId ? currentScript : script
        )));
      });
      setMoveError("No se pudo cambiar la columna. Intentá nuevamente.");
    } finally {
      setMovingScriptIds((current) => {
        const next = new Set(current);
        next.delete(scriptId);
        return next;
      });
    }
  };

  const updateColumnVisibility = (columnId: string, visible: boolean) => {
    setHiddenColumnIds((current) => {
      const next = new Set(current);
      if (visible) next.delete(columnId);
      else next.add(columnId);
      window.localStorage.setItem("content-os:script-kanban-hidden-columns:v1", JSON.stringify([...next]));
      return next;
    });
  };

  const createWorkflowColumn = async (name: string) => {
    const column = await request<ScriptWorkflowColumn>("/api/script-workflow-columns", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    startTransition(() => setWorkflowColumns((current) => [...current, column]));
  };

  const renameWorkflowColumn = async (column: ScriptWorkflowColumn, name: string) => {
    const renamed = await request<ScriptWorkflowColumn>(`/api/script-workflow-columns/${column.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
    startTransition(() => setWorkflowColumns((current) => current.map((item) => (item.id === renamed.id ? renamed : item))));
  };

  const hiddenStatuses = new Set(workflowColumns.flatMap((column) => (
    hiddenColumnIds.has(column.id) && column.legacyStatus ? [column.legacyStatus] : []
  )));

  const toggleColumnVisibility = (status: ScriptStatus) => {
    const hiddenColumn = workflowColumns.find((column) => column.legacyStatus === status && hiddenColumnIds.has(column.id));
    if (hiddenColumn) updateColumnVisibility(hiddenColumn.id, true);
  };

  const toggleScript = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleVisibleScripts = () => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allVisibleSelected) scripts.forEach((script) => next.delete(script.id));
      else scripts.forEach((script) => next.add(script.id));
      return next;
    });
  };

  const resizeColumnBy = (column: TableColumn, delta: number) => {
    setColumnWidths((current) => ({ ...current, [column]: Math.max(MIN_COLUMN_WIDTHS[column], current[column] + delta) }));
  };

  const startColumnResize = (column: TableColumn, event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = columnWidths[column];
    const handlePointerMove = (moveEvent: PointerEvent) => {
      setColumnWidths((current) => ({ ...current, [column]: Math.max(MIN_COLUMN_WIDTHS[column], startWidth + moveEvent.clientX - startX) }));
    };
    const stopResizing = () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopResizing);
    };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResizing, { once: true });
  };

  return (
    <div className="-mx-4 -my-5 flex min-h-full flex-col bg-background sm:-mx-6 sm:-my-6 xl:-mx-8 xl:-my-8">
      <header className="border-b border-line px-4 pt-4 sm:px-6 xl:px-8">
        <div className="flex flex-col gap-4 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-base font-semibold tracking-[-0.02em] text-foreground">Guiones</h1>
          <button type="button" onClick={() => void createScript()} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-[background-color,transform] duration-150 hover:bg-primary/80 active:scale-[0.96] motion-reduce:transform-none"><CirclePlus className="size-3.5" />Nuevo guion</button>
        </div>
      </header>

      <section className="border-b border-line px-4 py-3 sm:px-6 xl:px-8">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-[218px]"><Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar guiones" className="h-8 w-full rounded-full border border-line bg-background pl-8 pr-3 text-xs text-foreground outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground focus:border-line-strong" /></div>
            <FilterMenu label="Estado" value={workflowColumnId} onChange={setWorkflowColumnId} options={workflowColumnOptions} />
            <FilterMenu label="Formato" value={format} onChange={setFormat} options={formatOptions} />
            <FilterMenu label="Cuenta" value={connectionId} onChange={setConnectionId} options={connectionOptions} />
            {view === "kanban" ? <WorkflowColumnManager columns={workflowColumns} visibleColumnIds={new Set(visibleWorkflowColumns.map((column) => column.id))} onVisibilityChange={updateColumnVisibility} onCreate={createWorkflowColumn} onRename={renameWorkflowColumn} /> : null}
          </div>
          <div className="flex items-center gap-2"><div className="flex h-8 items-center rounded-md border border-line bg-background p-0.5" aria-label="Vista de guiones"><button type="button" onClick={() => setView("table")} aria-pressed={view === "table"} className={`inline-flex h-full items-center gap-1 rounded-[4px] px-2 text-xs transition-colors duration-150 ${view === "table" ? "bg-surface-elevated text-foreground shadow-[var(--shadow-border)]" : "text-muted-foreground hover:text-foreground"}`}><LayoutList className="size-3.5" />Tabla</button><button type="button" onClick={() => setView("kanban")} aria-pressed={view === "kanban"} className={`inline-flex h-full items-center gap-1 rounded-[4px] px-2 text-xs transition-colors duration-150 ${view === "kanban" ? "bg-surface-elevated text-foreground shadow-[var(--shadow-border)]" : "text-muted-foreground hover:text-foreground"}`}><Columns3 className="size-3.5" />Kanban</button></div>{view === "kanban" && hiddenStatuses.size ? <Popover open={isHiddenColumnsOpen} onOpenChange={setIsHiddenColumnsOpen}><PopoverTrigger asChild><button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-background px-3 text-xs font-medium text-secondary-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground"><Eye className="size-3.5" />Mostrar {hiddenStatuses.size} {hiddenStatuses.size === 1 ? "columna" : "columnas"}</button></PopoverTrigger><PopoverContent align="end" className="w-52 gap-0 rounded-xl border border-line bg-popover p-1 shadow-[var(--shadow-card-full)]"><p className="px-2 py-1.5 text-xs text-muted-foreground">Columnas ocultas</p>{SCRIPT_STATUSES.filter((item) => hiddenStatuses.has(item)).map((item) => <button key={item} type="button" onClick={() => { toggleColumnVisibility(item); setIsHiddenColumnsOpen(false); }} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs text-secondary-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground"><span className={`size-1.5 rounded-full ${STATUS_DOT_CLASSES[item]}`} aria-hidden="true" />{SCRIPT_STATUS_LABELS[item]}</button>)}</PopoverContent></Popover> : null}<FilterMenu label="Orden" value={sort} onChange={(value) => setSort(value as typeof sort)} options={sortOptions} /></div>
        </div>
      </section>

      <div className="min-h-0 flex-1 overflow-auto">
        {view === "table" ? (
          <table className="table-fixed border-collapse text-left" style={{ minWidth: "100%", width: tableWidth }}>
            <colgroup><col className="w-11" />{(Object.keys(columnWidths) as TableColumn[]).map((column) => <col key={column} style={{ width: columnWidths[column] }} />)}</colgroup>
            <thead className="sticky top-0 z-10 bg-background shadow-[0_1px_0_var(--line)]"><tr className="h-10 text-xs font-medium text-muted-foreground"><th className="w-11 px-4 text-center sm:px-6 xl:px-8"><input type="checkbox" checked={allVisibleSelected} onChange={toggleVisibleScripts} aria-label="Seleccionar todos los guiones visibles" className="size-3.5 rounded-[3px] border-line bg-background accent-primary" /></th><ResizableHeader column="title" label="Guion" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="status" label="Estado" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="format" label="Formato" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="platforms" label="Redes" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="accounts" label="Cuentas" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="creator" label="Autor" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="scheduled" label="Publicación" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="updated" label="Última edición" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /></tr></thead>
            <tbody>{scripts.map((script) => {
              const accounts = connections.filter((connection) => script.targetConnectionIds.includes(connection.id));
              const isSelected = selectedIds.has(script.id);
              return <tr key={script.id} className={`h-12 border-b border-line text-sm transition-colors duration-150 hover:bg-surface/70 ${isSelected ? "bg-surface-elevated/75" : "bg-background"}`}><td className="px-4 text-center sm:px-6 xl:px-8"><input type="checkbox" checked={isSelected} onChange={() => toggleScript(script.id)} aria-label={`Seleccionar ${script.title || "guion sin título"}`} className="size-3.5 rounded-[3px] border-line bg-background accent-primary" /></td><td className="pr-5"><button type="button" onClick={() => openScript(script.id)} className="block w-full truncate text-left font-medium text-foreground underline-offset-4 hover:underline">{script.title || "Sin título"}</button></td><td className="pr-5"><StatusPill column={workflowColumnsById.get(script.workflowColumnId)} /></td><td className="pr-5"><span className="block truncate text-xs text-secondary-foreground">{script.format ?? "Sin formato"}</span></td><td className="pr-5"><span className="flex items-center gap-1">{script.targetPlatforms.map((platform) => <PlatformIcon key={platform} platform={platform} className="size-3.5 text-muted-foreground" />)}</span></td><td className="pr-5"><span className="block truncate text-xs text-secondary-foreground">{accounts.length ? accounts.map((account) => account.accountUsername ?? account.displayName ?? account.platform).join(", ") : "Sin asignar"}</span></td><td className="pr-5"><span className="block truncate text-xs text-secondary-foreground">{script.creatorName ?? (script.creatorKind === "agent" ? "Agente" : "Manual")}</span></td><td className="pr-5"><span className="block truncate text-xs text-secondary-foreground">{formatDate(script.scheduledAt)}</span></td><td className="pr-5"><span className="block truncate text-xs text-muted-foreground">{formatDate(script.updatedAt)}</span></td></tr>;
            })}</tbody>
          </table>
        ) : (
          <div className="flex min-h-full min-w-max gap-3 p-4 sm:p-6 xl:p-8">{visibleWorkflowColumns.map((column) => {
            const columnScripts = scripts.filter((script) => script.workflowColumnId === column.id);
            const isDropTarget = dropWorkflowColumnId === column.id && Boolean(draggingScriptId);
            const legacyStatus = column.legacyStatus ?? "future";
            return (
              <section
                key={column.id}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  if (draggingScriptId) setDropWorkflowColumnId(column.id);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                    setDropWorkflowColumnId((current) => (current === column.id ? null : current));
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const scriptId = event.dataTransfer.getData("text/plain") || draggingScriptId;
                  setDraggingScriptId(null);
                  setDropWorkflowColumnId(null);
                  if (scriptId) void moveScriptToColumn(scriptId, column.id);
                }}
                className={`w-64 shrink-0 rounded-md transition-[background-color,box-shadow] duration-150 ${isDropTarget ? "bg-surface-elevated shadow-[inset_0_0_0_1px_var(--line-strong)]" : ""}`}
              >
                <header className="flex h-8 items-center justify-between border-b border-line px-1">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <span className={`size-1.5 rounded-full ${STATUS_DOT_CLASSES[legacyStatus]}`} aria-hidden="true" />
                    {column.name}
                  </span>
                  <div className="flex items-center gap-0.5">
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">{columnScripts.length}</span>
                    <button
                      type="button"
                      onClick={() => updateColumnVisibility(column.id, false)}
                      aria-label={`Ocultar columna ${column.name}`}
                      title="Ocultar columna"
                      className="inline-flex size-7 items-center justify-center rounded-[4px] text-muted-foreground transition-[background-color,color,transform] duration-150 hover:bg-surface-hover hover:text-foreground active:scale-[0.96] motion-reduce:transform-none"
                    >
                      <EyeOff className="size-3.5" />
                    </button>
                  </div>
                </header>
                <div className="space-y-2 pt-2">
                  {columnScripts.map((script) => {
                    const isDragging = draggingScriptId === script.id;
                    const isMoving = movingScriptIds.has(script.id);
                    return (
                      <button
                        key={script.id}
                        type="button"
                        draggable={!isMoving}
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = "move";
                          event.dataTransfer.setData("text/plain", script.id);
                          setMoveError(null);
                          setDraggingScriptId(script.id);
                        }}
                        onDragEnd={() => {
                          setDraggingScriptId(null);
                          setDropWorkflowColumnId(null);
                        }}
                        onClick={() => openScript(script.id)}
                        aria-busy={isMoving}
                        title="Arrastrar para cambiar de columna"
                        className={`w-full rounded-md border border-line bg-background p-3 text-left transition-[background-color,border-color,opacity] duration-150 hover:border-line-strong hover:bg-surface ${isDragging ? "cursor-grabbing opacity-50" : isMoving ? "cursor-wait opacity-60" : "cursor-grab"}`}
                      >
                        <p className="line-clamp-2 text-sm font-medium leading-5 text-foreground">{script.title || "Sin título"}</p>
                        <p className="mt-2 truncate text-xs text-muted-foreground">{script.format ?? "Sin formato"}</p>
                        <div className="mt-3 flex items-center justify-between gap-2"><span className="flex items-center gap-1">{script.targetPlatforms.map((platform) => <PlatformIcon key={platform} platform={platform} className="size-3.5 text-muted-foreground" />)}</span><span className="whitespace-nowrap text-[11px] text-muted-foreground">{formatDate(script.scheduledAt)}</span></div>
                      </button>
                    );
                  })}
                  {!columnScripts.length ? <p className="px-1 py-4 text-xs text-muted-foreground">Soltá un guion acá</p> : null}
                </div>
              </section>
            );
          })}</div>
        )}
        {moveError ? <p role="status" className="px-4 pb-4 text-xs text-destructive sm:px-6 xl:px-8">{moveError}</p> : null}
        {!scripts.length ? <div className="flex min-h-56 flex-col items-center justify-center px-6 text-center"><p className="text-sm font-medium text-foreground">No hay guiones para estos filtros.</p><p className="mt-1 text-xs text-muted-foreground">Probá cambiar la búsqueda o sacar algún filtro.</p></div> : null}
      </div>

      <footer className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-t border-line px-4 py-1.5 text-xs text-muted-foreground sm:px-6 xl:px-8">
        {selectedScripts.length ? (
          <>
            <span className="mr-1 font-medium text-foreground">{selectedScripts.length} seleccionados</span>
            <BulkActionMenu label="Estado">
              {workflowColumns.map((column) => <button key={column.id} type="button" disabled={bulkState === "saving"} onClick={() => void runBulk({ action: "set_workflow_column", ids: selectedScripts.map((script) => script.id), workflowColumnId: column.id })} className="flex w-full items-center rounded-md px-2 py-2 text-left text-xs text-secondary-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground disabled:opacity-50">{column.name}</button>)}
            </BulkActionMenu>
            <Popover open={isBulkDateOpen} onOpenChange={setIsBulkDateOpen}>
              <PopoverTrigger asChild><button type="button" disabled={bulkState === "saving"} className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-background px-2.5 text-xs font-medium text-secondary-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground disabled:opacity-50"><CalendarDays className="size-3.5" />Programar</button></PopoverTrigger>
                <PopoverContent align="start" className="w-auto gap-0 rounded-xl border border-line bg-popover p-0 shadow-[var(--shadow-card-full)]"><Calendar mode="single" locale={es} onSelect={(date) => { if (!date) return; setIsBulkDateOpen(false); void runBulk({ action: "set_scheduled_at", ids: selectedScripts.map((script) => script.id), scheduledAt: `${formatCalendarDate(date, "yyyy-MM-dd")}T12:00:00.000Z` }); }} className="rounded-xl [--cell-size:2.25rem]" /></PopoverContent>
            </Popover>
            <BulkActionMenu label="Agregar cuenta">
              {connections.map((connection) => <button key={connection.id} type="button" disabled={bulkState === "saving"} onClick={() => void runBulk({ action: "append_target_connection", ids: selectedScripts.map((script) => script.id), targetConnectionId: connection.id })} className="flex w-full items-center rounded-md px-2 py-2 text-left text-xs text-secondary-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground disabled:opacity-50">{connection.accountUsername ?? connection.displayName ?? connection.platform}</button>)}
            </BulkActionMenu>
            <button type="button" disabled={bulkState === "saving"} onClick={() => setIsBulkDeleteDialogOpen(true)} className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-destructive transition-colors duration-150 hover:bg-destructive/10 disabled:opacity-50"><Trash2 className="size-3.5" />Eliminar</button>
            {bulkState === "saving" ? <span className="text-muted-foreground">Aplicando cambios...</span> : null}
            {bulkMessage ? <span className="text-muted-foreground">{bulkMessage}</span> : null}
            {bulkCleanupWarning ? <span className="text-destructive">Algunos archivos no se pudieron borrar del almacenamiento.</span> : null}
            {bulkState === "error" ? <button type="button" onClick={() => lastBulkRequest && selectedIds.size && void runBulk({ ...lastBulkRequest, ids: [...selectedIds] })} className="text-destructive underline-offset-4 hover:underline">Reintentar fallidos</button> : null}
            <button type="button" onClick={() => { setSelectedIds(new Set<string>()); setBulkState("idle"); }} className="ml-auto inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground" aria-label="Limpiar selección"><X className="size-3.5" /></button>
          </>
        ) : <><span><span className="font-medium text-foreground">{scripts.length}</span> guiones en vista</span><span className="ml-auto hidden sm:inline">Arrastrá los bordes de los encabezados para ajustar columnas</span></>}
      </footer>
      {editorLoadState === "loading" && editingScriptId ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-foreground/20 px-5 backdrop-blur-sm">
          <section role="status" aria-live="polite" className="w-full max-w-sm rounded-xl border border-line bg-background p-6 shadow-2xl">
            <p className="text-sm font-medium text-foreground">Cargando guion...</p>
            <p className="mt-2 text-xs text-muted-foreground">Si tarda demasiado, cancelá e intentá de nuevo.</p>
            <div className="mt-6 flex justify-end">
              <button type="button" onClick={() => { setEditingScriptId(null); setEditorLoadState("idle"); }} className="inline-flex h-8 items-center rounded-md border border-line px-3 text-sm">Cancelar</button>
            </div>
          </section>
        </div>
      ) : null}
      {editorLoadState === "error" && editingScriptId ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-foreground/20 px-5 backdrop-blur-sm">
          <section role="alertdialog" aria-modal="true" className="w-full max-w-sm rounded-xl border border-line bg-background p-6 shadow-2xl">
            <h2 className="text-lg font-semibold text-foreground">No se pudo abrir el guion</h2>
            <p className="mt-2 text-sm text-muted-foreground">Intentá cargarlo de nuevo. El documento no se abre vacío.</p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setEditingScriptId(null)} className="inline-flex h-8 items-center rounded-md border border-line px-3 text-sm">Cerrar</button>
              <button type="button" onClick={() => {
                setScriptDetails((current) => {
                  const next = new Map(current);
                  next.delete(editingScriptId);
                  return next;
                });
                loadScriptDetail(editingScriptId);
              }} className="inline-flex h-8 items-center rounded-md bg-foreground px-3 text-sm text-background">Reintentar</button>
            </div>
          </section>
        </div>
      ) : null}
      {editingScript ? <ScriptDrawer script={editingScript} connections={connections} contentItems={contentItems} workflowColumns={workflowColumns} associatedContentItemIds={allScripts.filter((script) => script.id !== editingScriptId && script.sourceContentItemId).map((script) => script.sourceContentItemId!)} allowImageUploads={false} onClose={() => setEditingScriptId(null)} onSave={saveScript} onChangePublishedContent={changePublishedContent} onDelete={deleteScript} /> : null}
      {isBulkDeleteDialogOpen ? <div className="fixed inset-0 z-[70] flex items-center justify-center bg-foreground/20 px-5 backdrop-blur-sm"><section role="alertdialog" aria-modal="true" aria-labelledby="bulk-delete-title" aria-describedby="bulk-delete-description" className="w-full max-w-sm rounded-xl border border-line bg-background p-6 shadow-2xl"><p className="ds-label text-destructive">Acción irreversible</p><h2 id="bulk-delete-title" className="mt-2 text-xl font-semibold tracking-[-0.03em] text-foreground">¿Eliminar {selectedScripts.length} guiones?</h2><p id="bulk-delete-description" className="mt-2 text-sm leading-6 text-muted-foreground">Los guiones seleccionados y sus datos se eliminarán de forma permanente.</p><div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setIsBulkDeleteDialogOpen(false)} disabled={bulkState === "saving"} className="inline-flex h-8 items-center rounded-md border border-line px-3 text-sm font-medium text-secondary-foreground transition-colors duration-150 hover:bg-surface-hover disabled:opacity-50">Cancelar</button><button type="button" onClick={() => void deleteSelectedScripts()} disabled={bulkState === "saving"} className="inline-flex h-8 items-center rounded-md bg-destructive px-3 text-sm font-medium text-destructive-foreground transition-[background-color,transform] duration-150 hover:bg-destructive/80 active:scale-[0.96] disabled:opacity-50">{bulkState === "saving" ? "Eliminando..." : "Eliminar"}</button></div></section></div> : null}
    </div>
  );
}
