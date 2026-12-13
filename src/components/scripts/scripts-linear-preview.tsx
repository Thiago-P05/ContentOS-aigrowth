"use client";

import { CalendarDays, ChevronDown, CirclePlus, Columns3, Eye, EyeOff, GripVertical, LayoutList, Search, Send, Trash2, X } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, type ReactNode, startTransition, useDeferredValue, useRef, useState } from "react";
import { format as formatCalendarDate } from "date-fns";
import { es } from "date-fns/locale";
import { PlatformIcon } from "@/components/platform-icon";
import { ScriptDrawer } from "@/components/scripts/script-drawer";
import { ScriptPublicationDialog } from "@/components/scripts/script-publication-dialog";
import { useLiveScripts } from "@/components/scripts/use-live-scripts";
import type { PendingPublicationAttempts } from "@/components/scripts/script-publication-session";
import {
  SCRIPT_PLATFORM_FILTER_ALL,
  SCRIPT_PLATFORM_FILTER_OPTIONS,
  SCRIPT_WORKFLOW_FILTER_ALL,
  SCRIPT_WORKFLOW_FILTER_NONE,
  filterScripts,
} from "@/components/scripts/scripts-list-filters";
import { useScriptsView } from "@/components/scripts/scripts-view-preference";
import { WorkflowColumnManager } from "@/components/scripts/workflow-column-manager";
import {
  NO_WORKFLOW_STATE_LABEL,
  activeWorkflowColumns,
  clearWorkflowColumnFromScripts,
  countScriptsByWorkflowColumn,
  pruneHiddenColumnIds,
  resolveWorkflowColumnId,
  safeWorkflowFilter,
  workflowColumnDeletedNotice,
  workflowStateOptions,
} from "@/components/scripts/workflow-states";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ScriptStatus, ScriptTargetPlatform, ScriptWorkflowColumn } from "@/lib/scripts";
import type { ContentScript, ContentScriptSummary, PlatformConnection } from "@/lib/types";

type TableColumn = "title" | "status" | "format" | "platforms" | "accounts" | "creator" | "scheduled" | "updated";

/** Destino de un arrastre: `columnId: null` es «Sin estado»; que no haya destino (`null`) es «sin hover». */
type DropTarget = { columnId: string | null };

const HIDDEN_COLUMNS_STORAGE_KEY = "content-os:script-kanban-hidden-columns:v1";

// Los colores por estado heredado son solo decorativos: los nombres y el conjunto de estados salen siempre de las columnas configuradas.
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

/** `column` ausente = «Sin estado» (sin columna o con una columna que ya no está activa). */
function StatusPill({ column }: { column: ScriptWorkflowColumn | undefined }) {
  if (!column) {
    return <span className="inline-flex h-6 max-w-full items-center rounded-full border border-dashed border-line px-2 text-xs font-medium text-muted-foreground"><span className="truncate">{NO_WORKFLOW_STATE_LABEL}</span></span>;
  }
  const className = column.legacyStatus ? STATUS_CLASSES[column.legacyStatus] : "border-line bg-surface text-secondary-foreground";
  return <span className={`inline-flex h-6 max-w-full items-center rounded-full border px-2 text-xs font-medium ${className}`}><span className="truncate">{column.name}</span></span>;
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
  options: Array<{ value: string; label: string; platform?: ScriptTargetPlatform }>;
}) {
  const [open, setOpen] = useState(false);
  const selectedOption = options.find((option) => option.value === value) ?? options[0];
  const hasIcons = options.some((option) => option.platform);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex h-8 max-w-[220px] items-center gap-2 rounded-full border border-line bg-background px-3 text-xs shadow-[0_1px_1px_rgb(0_0_0_/_0.02)] transition-colors duration-150 hover:bg-surface-hover">
          <span className="text-muted-foreground">{label}</span>
          {selectedOption.platform ? <PlatformIcon platform={selectedOption.platform} className="size-3.5 shrink-0 text-muted-foreground" /> : null}
          <span className="truncate font-medium text-foreground">{selectedOption.label}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-52 gap-0 rounded-xl border border-line bg-popover p-1 shadow-[var(--shadow-card-full)]">
        <p className="px-2 py-1.5 text-xs text-muted-foreground">{label}</p>
        {options.map((option) => {
          const isSelected = option.value === value;
          return <button key={option.value} type="button" aria-pressed={isSelected} onClick={() => { onChange(option.value); setOpen(false); }} className={`flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs transition-colors duration-150 ${isSelected ? "bg-surface-elevated font-medium text-foreground" : "text-secondary-foreground hover:bg-surface-hover hover:text-foreground"}`}><span className={`size-1.5 shrink-0 rounded-full ${isSelected ? "bg-emerald-500" : "bg-transparent"}`} />{hasIcons ? <span className="inline-flex size-3.5 shrink-0 items-center justify-center text-muted-foreground">{option.platform ? <PlatformIcon platform={option.platform} /> : null}</span> : null}{option.label}</button>;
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
  workflowColumns: initialWorkflowColumns,
}: {
  initialScripts: ContentScript[];
  connections: PlatformConnection[];
  workflowColumns: ScriptWorkflowColumn[];
}) {
  const [allScripts, setAllScripts] = useState(initialScripts);
  const [storedWorkflowColumns, setStoredWorkflowColumns] = useState(initialWorkflowColumns);
  const [query, setQuery] = useState("");
  const [workflowColumnId, setWorkflowColumnId] = useState<string>(SCRIPT_WORKFLOW_FILTER_ALL);
  const [format, setFormat] = useState("all");
  const [platform, setPlatform] = useState<string>(SCRIPT_PLATFORM_FILTER_ALL);
  const [connectionId, setConnectionId] = useState("all");
  const [sort, setSort] = useState<"updated" | "scheduled">("updated");
  // Tabla por defecto en servidor e hidratación; la vista guardada se aplica después y solo se escribe al elegirla.
  const [view, setView] = useScriptsView();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [columnWidths, setColumnWidths] = useState(DEFAULT_COLUMN_WIDTHS);
  const [editingScriptId, setEditingScriptId] = useState<string | null>(null);
  // Panel «Publicar»: hermano del drawer (no vive dentro de él) y solo para guiones ya guardados; `opener` recupera el foco al cerrarlo.
  const [publishingScriptId, setPublishingScriptId] = useState<string | null>(null);
  const [pendingPublicationAttempts] = useState<PendingPublicationAttempts>(() => new Map());
  const publishOpenerRef = useRef<HTMLElement | null>(null);
  const [bulkState, setBulkState] = useState<"idle" | "saving" | "error">("idle");
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);
  const [bulkCleanupWarning, setBulkCleanupWarning] = useState(false);
  const [lastBulkRequest, setLastBulkRequest] = useState<Record<string, unknown> | null>(null);
  const [isBulkDateOpen, setIsBulkDateOpen] = useState(false);
  const [isBulkDeleteDialogOpen, setIsBulkDeleteDialogOpen] = useState(false);
  const board = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ pointer: number; x: number; y: number; active: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [draggingScriptId, setDraggingScriptId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [movingScriptIds, setMovingScriptIds] = useState<Set<string>>(() => new Set());
  const [moveError, setMoveError] = useState<string | null>(null);
  // Un borrado de estado en curso bloquea movimientos, edición y acciones masivas hasta que el servidor responda.
  const [isDeletingColumn, setIsDeletingColumn] = useState(false);
  const [columnNotice, setColumnNotice] = useState<string | null>(null);
  const [hiddenColumnIds, setHiddenColumnIds] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();

    const storageKey = HIDDEN_COLUMNS_STORAGE_KEY;
    try {
      const hiddenIds = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]") as unknown;
      return Array.isArray(hiddenIds)
        ? new Set(hiddenIds.filter((id): id is string => typeof id === "string"))
        : new Set();
    } catch {
      // Storage bloqueado o JSON corrupto: seguir sin columnas ocultas en lugar de romper la página.
      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        // Sin storage disponible no hay nada que limpiar.
      }
      return new Set();
    }
  });
  const [isHiddenColumnsOpen, setIsHiddenColumnsOpen] = useState(false);
  // Última versión de las columnas ocultas, para persistir sin depender de cierres desactualizados tras un `await`.
  const hiddenColumnIdsRef = useRef(hiddenColumnIds);
  // Sincroniza con otras pestañas y con el MCP sin pisar un arrastre, un movimiento en vuelo, un bulk ni un borrado de estado.
  useLiveScripts(allScripts, setAllScripts, Boolean(draggingScriptId || movingScriptIds.size || bulkState === "saving" || isDeletingColumn), editingScriptId);
  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = deferredQuery.trim().toLocaleLowerCase("es");
  // Todos los selectores de estado usan solo las columnas activas y sus nombres configurados.
  const workflowColumns = activeWorkflowColumns(storedWorkflowColumns);
  const knownWorkflowColumnIds = new Set(workflowColumns.map((column) => column.id));
  // Un filtro que apunta a una columna que ya no existe vuelve a «Todas» en vez de mostrar una lista vacía engañosa.
  const activeWorkflowFilter = safeWorkflowFilter(workflowColumnId, knownWorkflowColumnIds);
  const formats = [...new Set(allScripts.map((script) => script.format).filter((value): value is string => Boolean(value)))].sort();
  const workflowColumnOptions = [
    { value: SCRIPT_WORKFLOW_FILTER_ALL, label: "Todas" },
    ...workflowStateOptions(workflowColumns).map((option) => ({ value: option.id ?? SCRIPT_WORKFLOW_FILTER_NONE, label: option.name })),
  ];
  const formatOptions = [{ value: "all", label: "Todos" }, ...formats.map((item) => ({ value: item, label: item }))];
  const connectionOptions = [{ value: "all", label: "Todas" }, ...connections.map((connection) => ({ value: connection.id, label: connection.accountUsername ?? connection.displayName ?? connection.platform }))];
  const sortOptions = [{ value: "updated", label: "Actualizados" }, { value: "scheduled", label: "Publicación" }];
  const workflowColumnsById = new Map(workflowColumns.map((column) => [column.id, column]));
  const visibleWorkflowColumns = workflowColumns.filter((column) => !hiddenColumnIds.has(column.id));
  const hiddenWorkflowColumns = workflowColumns.filter((column) => hiddenColumnIds.has(column.id));
  const scriptCountsByColumn = countScriptsByWorkflowColumn(allScripts);
  const scripts = filterScripts(allScripts, { query: normalizedQuery, workflowColumnId: activeWorkflowFilter, knownWorkflowColumnIds, format, platform, connectionId })
    .sort((left, right) => {
      const leftValue = sort === "updated" ? left.updatedAt : left.scheduledAt ?? "9999-12-31";
      const rightValue = sort === "updated" ? right.updatedAt : right.scheduledAt ?? "9999-12-31";
      return sort === "updated" ? rightValue.localeCompare(leftValue) : leftValue.localeCompare(rightValue);
    });
  const editingScript = allScripts.find((script) => script.id === editingScriptId) ?? null;
  const publishingScript = allScripts.find((script) => script.id === publishingScriptId) ?? null;
  const allVisibleSelected = scripts.length > 0 && scripts.every((script) => selectedIds.has(script.id));
  // La barra de acciones masivas solo opera sobre lo que se ve: Kanban no tiene casillas y los filtros ocultan guiones.
  const selectedScripts = view === "table" ? scripts.filter((script) => selectedIds.has(script.id)) : [];
  const tableWidth = 44 + Object.values(columnWidths).reduce((total, width) => total + width, 0);
  // «Sin estado» abre el tablero y nunca se oculta; después van las columnas visibles en su orden.
  const kanbanGroups: Array<{ id: string | null; column: ScriptWorkflowColumn | null }> = [
    { id: null, column: null },
    ...visibleWorkflowColumns.map((column) => ({ id: column.id, column })),
  ];
  // Borrar un estado nunca corre en paralelo con guiones moviéndose, guardándose o abiertos en el editor.
  const isDeleteBlocked = movingScriptIds.size > 0 || bulkState === "saving" || editingScriptId !== null;

  const requestResponse = async (url: string, options: RequestInit | undefined, fallbackMessage: string) => {
    const method = (options?.method ?? "GET").toUpperCase();
    const headers = new Headers(options?.headers);
    if (method !== "GET" && method !== "HEAD" && !headers.has("Content-Type") && !(options?.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
    let response: Response;
    try {
      response = await fetch(url, {
        cache: "no-store",
        credentials: "same-origin",
        ...options,
        headers,
      });
    } catch {
      // Error de red: el mensaje nativo del navegador ("Failed to fetch") no sirve de feedback.
      throw new Error(`${fallbackMessage} Revisá tu conexión e intentá nuevamente.`);
    }
    if (!response.ok) {
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      throw Object.assign(new Error(payload?.error ?? fallbackMessage), { status: response.status });
    }
    return response;
  };

  const request = async <T,>(url: string, options?: RequestInit, fallbackMessage = "No se pudo guardar el guion.") => {
    const response = await requestResponse(url, options, fallbackMessage);
    return (response.status === 204 ? null : await response.json()) as T;
  };

  const rememberScript = (script: ContentScript) => {
    setAllScripts((current) => current.map((item) => item.id === script.id ? script : item));
    return script;
  };

  const persistScript = async (script: ContentScript) => request<ContentScript>(`/api/scripts/${script.id}`, {
      method: "PATCH",
      headers: { "X-Script-Version": script.updatedAt },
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

  const saveScript = async (script: ContentScript) => {
    return rememberScript(await persistScript(script));
  };

  const openScript = (scriptId: string) => {
    if (isDeletingColumn) return;
    setEditingScriptId(scriptId);
  };

  const openPublication = (scriptId: string, opener: HTMLElement) => {
    if (isDeletingColumn) return;
    publishOpenerRef.current = opener;
    setPublishingScriptId(scriptId);
  };

  const createScript = async () => {
    if (isDeletingColumn) return;
    // Sin estados configurados el guion nace en «Sin estado» (`workflowColumnId: null`).
    const defaultColumn = workflowColumns.find((column) => column.isDefault) ?? workflowColumns[0];

    setMoveError(null);
    try {
      const created = await request<ContentScript>("/api/scripts", {
        method: "POST",
        body: JSON.stringify({ workflowColumnId: defaultColumn?.id ?? null }),
      });
      startTransition(() => {
        // El sondeo pudo agregar el mismo guion mientras el POST estaba en vuelo: nunca duplicar el id.
        setAllScripts((current) => [created, ...current.filter((item) => item.id !== created.id)]);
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
        .map((script) => {
          const next = updated.find((result) => result.id === script.id)?.script;
          return next ? { ...script, ...next } : script;
        }));
      setSelectedIds(failedCount > 0 ? failedIds : new Set<string>());
    });
    setBulkState(failedCount > 0 ? "error" : "idle");
    if (failedCount === 0) setIsBulkDeleteDialogOpen(false);
    return failedCount;
  };

  const runBulk = async (body: Record<string, unknown>) => {
    if (bulkState === "saving" || isDeletingColumn) return;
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
      setAllScripts((current) => current.filter((item) => item.id !== scriptId));
      setSelectedIds((current) => {
        const next = new Set(current);
        next.delete(scriptId);
        return next;
      });
      setEditingScriptId(null);
    });
  };

  const deleteSelectedScripts = async () => {
    const selectedVisibleIds = selectedScripts.map((script) => script.id);
    const ids = lastBulkRequest?.action === "delete" && bulkState === "error"
      ? (lastBulkRequest.ids as string[]).filter((id) => selectedVisibleIds.includes(id))
      : selectedVisibleIds;
    if (!ids.length) return;
    await runBulk({ action: "delete", ids });
  };

  /** `nextWorkflowColumnId === null` mueve el guion a «Sin estado». */
  const moveScriptToColumn = async (scriptId: string, nextWorkflowColumnId: string | null) => {
    if (isDeletingColumn) return;
    const currentScript = allScripts.find((script) => script.id === scriptId);
    if (!currentScript || currentScript.workflowColumnId === nextWorkflowColumnId || movingScriptIds.has(scriptId)) return;
    if (nextWorkflowColumnId !== null && !knownWorkflowColumnIds.has(nextWorkflowColumnId)) return;

    const updatedScript = { ...currentScript, workflowColumnId: nextWorkflowColumnId };
    setMoveError(null);
    setMovingScriptIds((current) => new Set(current).add(scriptId));
    startTransition(() => {
      setAllScripts((current) => current.map((script) => (script.id === scriptId ? updatedScript : script)));
    });

    try {
      // Solo el estado viaja en el PATCH: un arrastre no puede pisar texto, fechas ni otros campos editados en paralelo.
      const saved = await request<ContentScript>(`/api/scripts/${scriptId}`, {
        method: "PATCH",
        body: JSON.stringify({ workflowColumnId: nextWorkflowColumnId }),
      });
      startTransition(() => {
        rememberScript(saved);
      });
    } catch {
      startTransition(() => {
        setAllScripts((current) => current.map((script) => (
          script.id === scriptId && script.workflowColumnId === nextWorkflowColumnId ? currentScript : script
        )));
      });
      setMoveError("No se pudo cambiar el estado. Intentá nuevamente.");
    } finally {
      setMovingScriptIds((current) => {
        const next = new Set(current);
        next.delete(scriptId);
        return next;
      });
    }
  };

  function columnAtPointer(event: ReactPointerEvent<HTMLButtonElement>) {
    const column = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-workflow-state]");
    const state = column?.dataset.workflowState;
    return state ? { columnId: state === "none" ? null : state } : null;
  }

  function cancelGesture(event: ReactPointerEvent<HTMLButtonElement>) {
    if (gesture.current?.pointer !== event.pointerId) return;
    gesture.current = null;
    event.currentTarget.style.transform = "";
    setDraggingScriptId(null);
    setDropTarget(null);
  }

  const commitHiddenColumnIds = (next: Set<string>) => {
    hiddenColumnIdsRef.current = next;
    setHiddenColumnIds(next);
    try {
      window.localStorage.setItem(HIDDEN_COLUMNS_STORAGE_KEY, JSON.stringify([...next]));
    } catch {
      // Storage bloqueado: la columna queda oculta solo durante esta sesión.
    }
  };

  const updateColumnVisibility = (columnId: string, visible: boolean) => {
    const next = new Set(hiddenColumnIdsRef.current);
    if (visible) next.delete(columnId);
    else next.add(columnId);
    commitHiddenColumnIds(next);
  };

  const createWorkflowColumn = async (name: string) => {
    setColumnNotice(null);
    const column = await request<ScriptWorkflowColumn>("/api/script-workflow-columns", {
      method: "POST",
      body: JSON.stringify({ name }),
    }, "No se pudo crear el estado.");
    startTransition(() => setStoredWorkflowColumns((current) => [...current, column]));
  };

  const renameWorkflowColumn = async (column: ScriptWorkflowColumn, name: string) => {
    setColumnNotice(null);
    const renamed = await request<ScriptWorkflowColumn>(`/api/script-workflow-columns/${column.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }, "No se pudo renombrar el estado.");
    startTransition(() => setStoredWorkflowColumns((current) => current.map((item) => (item.id === renamed.id ? renamed : item))));
  };

  /**
   * El estado local cambia únicamente después de un 204. Los guiones del estado pasan a «Sin estado» (solo cambia
   * `workflowColumnId`), el filtro y las columnas ocultas dejan de apuntar a la columna borrada y se avisa el resultado.
   * Si algo falla, rechaza sin tocar columnas ni guiones para que el diálogo muestre el error y permita reintentar.
   */
  const deleteWorkflowColumn = async (column: ScriptWorkflowColumn) => {
    if (isDeletingColumn || isDeleteBlocked) throw new Error("Esperá a que terminen los cambios en curso para eliminar el estado.");
    setIsDeletingColumn(true);
    setColumnNotice(null);
    try {
      const response = await requestResponse(`/api/script-workflow-columns/${column.id}`, { method: "DELETE" }, "No se pudo eliminar el estado.");
      if (response.status !== 204) throw new Error("El servidor no confirmó la eliminación del estado.");

      const affectedScripts = scriptCountsByColumn.get(column.id) ?? 0;
      const remainingColumns = storedWorkflowColumns.filter((item) => item.id !== column.id);
      setStoredWorkflowColumns(remainingColumns);
      setAllScripts((current) => clearWorkflowColumnFromScripts(current, column.id));
      setWorkflowColumnId((current) => (current === column.id ? SCRIPT_WORKFLOW_FILTER_ALL : current));
      setDraggingScriptId(null);
      setDropTarget(null);
      const prunedHiddenColumnIds = pruneHiddenColumnIds(hiddenColumnIdsRef.current, remainingColumns);
      if (prunedHiddenColumnIds.size !== hiddenColumnIdsRef.current.size) commitHiddenColumnIds(prunedHiddenColumnIds);
      setColumnNotice(workflowColumnDeletedNotice(column.name, affectedScripts));
    } finally {
      setIsDeletingColumn(false);
    }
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
          <button type="button" onClick={() => void createScript()} disabled={isDeletingColumn} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-[background-color,transform] duration-150 hover:bg-primary/80 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-50 motion-reduce:transform-none"><CirclePlus className="size-3.5" />Nuevo guion</button>
        </div>
      </header>
      {/* Región viva persistente: el aviso se anuncia al aparecer; no hay texto fijo en la página. */}
      <div role="status" aria-live="polite">
        {columnNotice ? (
          <div className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2 text-xs text-secondary-foreground sm:px-6 xl:px-8">
            <span>{columnNotice}</span>
            <button type="button" onClick={() => setColumnNotice(null)} className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground" aria-label="Cerrar aviso"><X className="size-3.5" /></button>
          </div>
        ) : null}
      </div>

      <section className="border-b border-line px-4 py-3 sm:px-6 xl:px-8">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-[218px]"><Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar guiones" className="h-8 w-full rounded-full border border-line bg-background pl-8 pr-3 text-xs text-foreground outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground focus:border-line-strong" /></div>
            <FilterMenu label="Estado" value={activeWorkflowFilter} onChange={setWorkflowColumnId} options={workflowColumnOptions} />
            <FilterMenu label="Formato" value={format} onChange={setFormat} options={formatOptions} />
            <FilterMenu label="Red social" value={platform} onChange={setPlatform} options={SCRIPT_PLATFORM_FILTER_OPTIONS} />
            <FilterMenu label="Cuenta" value={connectionId} onChange={setConnectionId} options={connectionOptions} />
            <WorkflowColumnManager columns={workflowColumns} visibleColumnIds={new Set(visibleWorkflowColumns.map((column) => column.id))} scriptCounts={scriptCountsByColumn} onVisibilityChange={updateColumnVisibility} onCreate={createWorkflowColumn} onRename={renameWorkflowColumn} onDelete={deleteWorkflowColumn} disabled={isDeletingColumn} deleteBlocked={isDeleteBlocked} />
          </div>
          <div className="flex items-center gap-2"><div className="flex h-8 items-center rounded-md border border-line bg-background p-0.5" aria-label="Vista de guiones"><button type="button" onClick={() => setView("table")} aria-pressed={view === "table"} className={`inline-flex h-full items-center gap-1 rounded-[4px] px-2 text-xs transition-colors duration-150 ${view === "table" ? "bg-surface-elevated text-foreground shadow-[var(--shadow-border)]" : "text-muted-foreground hover:text-foreground"}`}><LayoutList className="size-3.5" />Tabla</button><button type="button" onClick={() => setView("kanban")} aria-pressed={view === "kanban"} className={`inline-flex h-full items-center gap-1 rounded-[4px] px-2 text-xs transition-colors duration-150 ${view === "kanban" ? "bg-surface-elevated text-foreground shadow-[var(--shadow-border)]" : "text-muted-foreground hover:text-foreground"}`}><Columns3 className="size-3.5" />Kanban</button></div>{view === "kanban" && hiddenWorkflowColumns.length ? <Popover open={isHiddenColumnsOpen} onOpenChange={setIsHiddenColumnsOpen}><PopoverTrigger asChild><button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-background px-3 text-xs font-medium text-secondary-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground"><Eye className="size-3.5" />Mostrar {hiddenWorkflowColumns.length} {hiddenWorkflowColumns.length === 1 ? "columna" : "columnas"}</button></PopoverTrigger><PopoverContent align="end" className="w-52 gap-0 rounded-xl border border-line bg-popover p-1 shadow-[var(--shadow-card-full)]"><p className="px-2 py-1.5 text-xs text-muted-foreground">Columnas ocultas</p>{hiddenWorkflowColumns.map((item) => <button key={item.id} type="button" onClick={() => { updateColumnVisibility(item.id, true); setIsHiddenColumnsOpen(false); }} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs text-secondary-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground"><span className={`size-1.5 rounded-full ${STATUS_DOT_CLASSES[item.legacyStatus ?? "future"]}`} aria-hidden="true" /><span className="truncate">{item.name}</span></button>)}</PopoverContent></Popover> : null}<FilterMenu label="Orden" value={sort} onChange={(value) => setSort(value as typeof sort)} options={sortOptions} /></div>
        </div>
      </section>

      <div ref={board} className="min-h-0 flex-1 overflow-auto">
        {view === "table" ? (
          <table className="table-fixed border-collapse text-left" style={{ minWidth: "100%", width: tableWidth }}>
            <colgroup><col className="w-11" />{(Object.keys(columnWidths) as TableColumn[]).map((column) => <col key={column} style={{ width: columnWidths[column] }} />)}</colgroup>
            <thead className="sticky top-0 z-10 bg-background shadow-[0_1px_0_var(--line)]"><tr className="h-10 text-xs font-medium text-muted-foreground"><th className="w-11 px-4 text-center sm:px-6 xl:px-8"><input type="checkbox" checked={allVisibleSelected} onChange={toggleVisibleScripts} aria-label="Seleccionar todos los guiones visibles" className="size-3.5 rounded-[3px] border-line bg-background accent-primary" /></th><ResizableHeader column="title" label="Guion" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="status" label="Estado" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="format" label="Formato" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="platforms" label="Redes" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="accounts" label="Cuentas" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="creator" label="Autor" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="scheduled" label="Publicación" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /><ResizableHeader column="updated" label="Última edición" onResizeStart={startColumnResize} onResizeBy={resizeColumnBy} /></tr></thead>
            <tbody>{scripts.map((script) => {
              const accounts = connections.filter((connection) => script.targetConnectionIds.includes(connection.id));
              const isSelected = selectedIds.has(script.id);
              return <tr key={script.id} className={`h-12 border-b border-line text-sm transition-colors duration-150 hover:bg-surface/70 ${isSelected ? "bg-surface-elevated/75" : "bg-background"}`}><td className="px-4 text-center sm:px-6 xl:px-8"><input type="checkbox" checked={isSelected} onChange={() => toggleScript(script.id)} aria-label={`Seleccionar ${script.title || "guion sin título"}`} className="size-3.5 rounded-[3px] border-line bg-background accent-primary" /></td><td className="pr-5"><div className="flex items-center gap-1"><button type="button" onClick={() => openScript(script.id)} className="block min-w-0 flex-1 truncate text-left font-medium text-foreground underline-offset-4 hover:underline">{script.title || "Sin título"}</button><button type="button" onClick={(event) => openPublication(script.id, event.currentTarget)} disabled={isDeletingColumn} aria-label={`Publicar ${script.title || "guion sin título"}`} title="Publicar" className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:opacity-50"><Send className="size-3.5" /></button></div></td><td className="pr-5"><StatusPill column={script.workflowColumnId ? workflowColumnsById.get(script.workflowColumnId) : undefined} /></td><td className="pr-5"><span className="block truncate text-xs text-secondary-foreground">{script.format ?? "Sin formato"}</span></td><td className="pr-5"><span className="flex items-center gap-1">{script.targetPlatforms.map((platform) => <PlatformIcon key={platform} platform={platform} className="size-3.5 text-muted-foreground" />)}</span></td><td className="pr-5"><span className="block truncate text-xs text-secondary-foreground">{accounts.length ? accounts.map((account) => account.accountUsername ?? account.displayName ?? account.platform).join(", ") : "Sin asignar"}</span></td><td className="pr-5"><span className="block truncate text-xs text-secondary-foreground">{script.creatorName ?? (script.creatorKind === "agent" ? "Agente" : "Manual")}</span></td><td className="pr-5"><span className="block truncate text-xs text-secondary-foreground">{formatDate(script.scheduledAt)}</span></td><td className="pr-5"><span className="block truncate text-xs text-muted-foreground">{formatDate(script.updatedAt)}</span></td></tr>;
            })}</tbody>
          </table>
        ) : (
          <div className="flex min-h-full min-w-max gap-3 p-4 sm:p-6 xl:p-8">{kanbanGroups.map((group) => {
            // `group.id === null` es «Sin estado»: siempre visible, sin ocultar/renombrar/eliminar y destino válido de arrastre.
            const column = group.column;
            const columnScripts = scripts.filter((script) => resolveWorkflowColumnId(script.workflowColumnId, knownWorkflowColumnIds) === group.id);
            const isDropTarget = Boolean(draggingScriptId) && dropTarget !== null && dropTarget.columnId === group.id;
            const legacyStatus = column?.legacyStatus ?? "future";
            return (
              <section
                key={group.id ?? "no-workflow-state"}
                data-workflow-state={group.id ?? "none"}
                data-drop-target={isDropTarget ? "true" : undefined}
                className={`w-64 shrink-0 rounded-md transition-[background-color,box-shadow] duration-150 ${isDropTarget ? "bg-surface-elevated shadow-[inset_0_0_0_1px_var(--line-strong)]" : ""}`}
              >
                <header className="flex h-8 items-center justify-between border-b border-line px-1">
                  <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
                    <span className={column ? `size-1.5 shrink-0 rounded-full ${STATUS_DOT_CLASSES[legacyStatus]}` : "size-1.5 shrink-0 rounded-full border border-dashed border-muted-foreground"} aria-hidden="true" />
                    {column ? column.name : NO_WORKFLOW_STATE_LABEL}
                  </span>
                  <div className="flex items-center gap-0.5">
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">{columnScripts.length}</span>
                    {column ? (
                      <button
                        type="button"
                        onClick={() => updateColumnVisibility(column.id, false)}
                        aria-label={`Ocultar columna ${column.name}`}
                        title="Ocultar columna"
                        className="inline-flex size-7 items-center justify-center rounded-[4px] text-muted-foreground transition-[background-color,color,transform] duration-150 hover:bg-surface-hover hover:text-foreground active:scale-[0.96] motion-reduce:transform-none"
                      >
                        <EyeOff className="size-3.5" />
                      </button>
                    ) : null}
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
                        draggable={false}
                        onPointerDown={(event) => {
                          if (!event.isPrimary || event.button !== 0 || isMoving || isDeletingColumn) return;
                          if (event.pointerType === "touch" && !(event.target as Element).closest("[data-drag-handle]")) {
                            suppressClick.current = false;
                            return;
                          }
                          suppressClick.current = false;
                          gesture.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, active: false };
                          event.currentTarget.setPointerCapture(event.pointerId);
                        }}
                        onPointerMove={(event) => {
                          const start = gesture.current;
                          if (!start || start.pointer !== event.pointerId) return;
                          const dx = event.clientX - start.x;
                          const dy = event.clientY - start.y;
                          if (!start.active) {
                            if (Math.hypot(dx, dy) < 5) return;
                            start.active = true;
                            suppressClick.current = true;
                            setMoveError(null);
                            setDraggingScriptId(script.id);
                          }
                          const viewport = board.current;
                          if (viewport) {
                            const bounds = viewport.getBoundingClientRect();
                            const scroll = event.clientX < bounds.left + 42 ? -24 : event.clientX > bounds.right - 42 ? 24 : 0;
                            if (scroll) {
                              const before = viewport.scrollLeft;
                              viewport.scrollLeft += scroll;
                              start.x -= viewport.scrollLeft - before;
                            }
                          }
                          event.currentTarget.style.transform = `translate(${dx}px, ${dy}px)`;
                          const target = columnAtPointer(event);
                          setDropTarget(current => current?.columnId === target?.columnId ? current : target);
                        }}
                        onPointerUp={(event) => {
                          if (gesture.current?.pointer !== event.pointerId) return;
                          const target = gesture.current.active ? columnAtPointer(event) : null;
                          cancelGesture(event);
                          if (target) void moveScriptToColumn(script.id, target.columnId);
                        }}
                        onLostPointerCapture={cancelGesture}
                        onPointerCancel={cancelGesture}
                        onClick={(event) => {
                          if (!event.detail || !suppressClick.current) openScript(script.id);
                        }}
                        aria-busy={isMoving}
                        title="Arrastrar para cambiar de estado"
                        className={`w-full select-none rounded-md border border-line bg-background p-3 text-left transition-[background-color,border-color,opacity] duration-150 hover:border-line-strong hover:bg-surface ${isDragging ? "pointer-events-none relative z-10 cursor-grabbing opacity-70" : isMoving ? "cursor-wait opacity-60" : "cursor-grab"}`}
                      >
                        <span data-drag-handle aria-hidden="true" className="float-right -mr-2 -mt-2 hidden size-10 touch-none items-center justify-center text-muted-foreground [@media(any-pointer:coarse)]:flex"><GripVertical className="size-4" /></span>
                        <p className="line-clamp-2 text-sm font-medium leading-5 text-foreground">{script.title || "Sin título"}</p>
                        <p className="mt-2 truncate text-xs text-muted-foreground">{script.format ?? "Sin formato"}</p>
                        <div className="mt-3 flex items-center justify-between gap-2"><span className="flex items-center gap-1">{script.targetPlatforms.map((platform) => <PlatformIcon key={platform} platform={platform} className="size-3.5 text-muted-foreground" />)}</span><span className="whitespace-nowrap text-[11px] text-muted-foreground">{formatDate(script.scheduledAt)}</span></div>
                      </button>
                    );
                  })}
                  {!columnScripts.length ? <p className="px-1 py-4 text-xs text-muted-foreground">{column ? "Soltá un guion acá" : "Soltá un guion acá para dejarlo sin estado"}</p> : null}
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
              {workflowStateOptions(workflowColumns).map((option) => <button key={option.id ?? SCRIPT_WORKFLOW_FILTER_NONE} type="button" disabled={bulkState === "saving"} onClick={() => void runBulk({ action: "set_workflow_column", ids: selectedScripts.map((script) => script.id), workflowColumnId: option.id })} className={`flex w-full items-center rounded-md px-2 py-2 text-left text-xs transition-colors duration-150 hover:bg-surface-hover hover:text-foreground disabled:opacity-50 ${option.id === null ? "text-muted-foreground" : "text-secondary-foreground"}`}>{option.name}</button>)}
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
            {bulkState === "error" ? <button type="button" onClick={() => lastBulkRequest && selectedScripts.length && void runBulk({ ...lastBulkRequest, ids: selectedScripts.map((script) => script.id) })} className="text-destructive underline-offset-4 hover:underline">Reintentar fallidos</button> : null}
            <button type="button" onClick={() => { setSelectedIds(new Set<string>()); setBulkState("idle"); }} className="ml-auto inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground" aria-label="Limpiar selección"><X className="size-3.5" /></button>
          </>
        ) : <><span><span className="font-medium text-foreground">{scripts.length}</span> guiones en vista</span><span className="ml-auto hidden sm:inline">Arrastrá los bordes de los encabezados para ajustar columnas</span></>}
      </footer>
      {editingScript ? <ScriptDrawer script={editingScript} connections={connections} workflowColumns={workflowColumns} allowImageUploads={false} onClose={() => setEditingScriptId(null)} onSave={saveScript} onDelete={deleteScript} /> : null}
      {publishingScript ? <ScriptPublicationDialog key={publishingScript.id} script={publishingScript} connections={connections} pendingAttempts={pendingPublicationAttempts} onClose={() => setPublishingScriptId(null)} onCloseAutoFocus={(event) => { event.preventDefault(); publishOpenerRef.current?.focus(); }} /> : null}
      {isBulkDeleteDialogOpen ? <div className="fixed inset-0 z-[70] flex items-center justify-center bg-foreground/20 px-5 backdrop-blur-sm"><section role="alertdialog" aria-modal="true" aria-labelledby="bulk-delete-title" aria-describedby="bulk-delete-description" className="w-full max-w-sm rounded-xl border border-line bg-background p-6 shadow-2xl"><p className="ds-label text-destructive">Acción irreversible</p><h2 id="bulk-delete-title" className="mt-2 text-xl font-semibold tracking-[-0.03em] text-foreground">¿Eliminar {selectedScripts.length} guiones?</h2><p id="bulk-delete-description" className="mt-2 text-sm leading-6 text-muted-foreground">Los guiones seleccionados y sus datos se eliminarán de forma permanente.</p><div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setIsBulkDeleteDialogOpen(false)} disabled={bulkState === "saving"} className="inline-flex h-8 items-center rounded-md border border-line px-3 text-sm font-medium text-secondary-foreground transition-colors duration-150 hover:bg-surface-hover disabled:opacity-50">Cancelar</button><button type="button" onClick={() => void deleteSelectedScripts()} disabled={bulkState === "saving"} className="inline-flex h-8 items-center rounded-md bg-destructive px-3 text-sm font-medium text-destructive-foreground transition-[background-color,transform] duration-150 hover:bg-destructive/80 active:scale-[0.96] disabled:opacity-50">{bulkState === "saving" ? "Eliminando..." : "Eliminar"}</button></div></section></div> : null}
    </div>
  );
}
