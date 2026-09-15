"use client";

import { startTransition, useState, type DragEvent } from "react";
import { format, addMonths, subMonths, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, isToday, startOfWeek, endOfWeek } from "date-fns";
import { es } from "date-fns/locale";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { clsx } from "clsx";
import { PublishModal } from "./publish-modal";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import { ScriptDrawer } from "@/components/scripts/script-drawer";
import type { PlatformConnection, ContentListItem, ContentScript } from "@/lib/types";
import type { ScriptWorkflowColumn } from "@/lib/scripts";

function scheduledAtForDay(day: Date) {
  return `${format(day, "yyyy-MM-dd")}T12:00:00.000Z`;
}

export function MonthView({ connections, items = [], scripts = [], workflowColumns }: { connections: PlatformConnection[], items?: ContentListItem[], scripts?: ContentScript[], workflowColumns: ScriptWorkflowColumn[] }) {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [scriptItems, setScriptItems] = useState(scripts);
  const [selectedScriptId, setSelectedScriptId] = useState<string | null>(null);
  const [draggedScriptId, setDraggedScriptId] = useState<string | null>(null);
  const [dropDateKey, setDropDateKey] = useState<string | null>(null);
  const [movingScriptId, setMovingScriptId] = useState<string | null>(null);

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  
  const startDate = startOfWeek(monthStart, { weekStartsOn: 1 });
  const endDate = endOfWeek(monthEnd, { weekStartsOn: 1 });

  const days = eachDayOfInterval({ start: startDate, end: endDate });

  const nextMonth = () => setCurrentDate(addMonths(currentDate, 1));
  const prevMonth = () => setCurrentDate(subMonths(currentDate, 1));
  const today = () => setCurrentDate(new Date());

  const handleOpenModal = (presetDate: Date | null = null) => {
    setSelectedDate(presetDate);
    setIsModalOpen(true);
  };

  const saveScript = async (script: ContentScript) => {
    const response = await fetch(`/api/scripts/${script.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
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
    if (!response.ok) throw new Error("No se pudo guardar el guion.");
    const saved = await response.json() as ContentScript;
    startTransition(() => setScriptItems((current) => current.map((item) => item.id === saved.id ? saved : item)));
  };

  const deleteScript = async (scriptId: string) => {
    const response = await fetch(`/api/scripts/${scriptId}`, { method: "DELETE" });
    if (!response.ok) throw new Error("No se pudo eliminar el guion.");
    startTransition(() => {
      setScriptItems((current) => current.filter((item) => item.id !== scriptId));
      setSelectedScriptId(null);
    });
  };

  const changePublishedContent = async (scriptId: string, nextContentItemId: string | null) => {
    const script = scriptItems.find((item) => item.id === scriptId);
    if (!script) throw new Error("No se encontró el guion.");
    if (script.sourceContentItemId === nextContentItemId) return script;

    const contentItemId = nextContentItemId ?? script.sourceContentItemId;
    if (!contentItemId) return script;
    const expectedCurrentScriptId = scriptItems.find((item) => item.sourceContentItemId === contentItemId)?.id ?? null;
    const response = await fetch(`/api/content/${contentItemId}/script-association`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scriptId: nextContentItemId ? scriptId : null,
        expectedCurrentScriptId,
      }),
    });
    const payload = await response.json().catch(() => null) as { error?: string; scripts?: ContentScript[] } | null;
    if (!response.ok || !payload?.scripts) {
      throw new Error(payload?.error ?? "No se pudo actualizar la pieza publicada del guion.");
    }
    const changedScripts = new Map(payload.scripts.map((item) => [item.id, item]));
    const saved = changedScripts.get(scriptId);
    if (!saved) throw new Error("No se pudo actualizar la pieza publicada del guion.");

    startTransition(() => setScriptItems((current) => current.map((item) => changedScripts.get(item.id) ?? item)));
    return saved;
  };

  const moveScript = async (scriptId: string, day: Date) => {
    const script = scriptItems.find((item) => item.id === scriptId);
    const scheduledAt = scheduledAtForDay(day);
    if (!script || script.scheduledAt?.slice(0, 10) === scheduledAt.slice(0, 10)) return;

    setMovingScriptId(scriptId);
    try {
      await saveScript({ ...script, scheduledAt });
    } catch {
      window.alert("No se pudo cambiar la fecha de publicacion.");
    } finally {
      setMovingScriptId(null);
    }
  };

  const handleDragStart = (event: DragEvent<HTMLButtonElement>, scriptId: string) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-contentos-script", scriptId);
    event.dataTransfer.setData("text/plain", scriptId);
    setDraggedScriptId(scriptId);
  };

  const clearDragState = () => {
    setDraggedScriptId(null);
    setDropDateKey(null);
  };

  return (
    <div className="relative flex w-full flex-col">
      <div className="flex items-center justify-between border-b border-border bg-surface p-4">
        <div className="flex items-center space-x-4">
          <h2 className="text-lg font-semibold capitalize tracking-display text-foreground">
            {format(currentDate, "MMMM yyyy", { locale: es })}
          </h2>
        </div>
        <div className="flex items-center space-x-2">
          <Button onClick={today} variant="secondary" size="sm">
            Hoy
          </Button>
          <div className="flex items-center overflow-hidden rounded-md bg-surface shadow-[var(--shadow-ring-light)]">
            <Button onClick={prevMonth} variant="ghost" size="icon" className="rounded-none" aria-label="Mes anterior">
              <ChevronLeft />
            </Button>
            <Button onClick={nextMonth} variant="ghost" size="icon" className="rounded-none" aria-label="Mes siguiente">
              <ChevronRight />
            </Button>
          </div>
          <Button onClick={() => handleOpenModal(null)} className="ml-4">
            <Plus />
            Programar
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-7 border-b border-border bg-surface">
        {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((day) => (
          <div key={day} className="py-3 text-center text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {day}
          </div>
        ))}
      </div>

      <div className="grid auto-rows-[140px] grid-cols-7 bg-background">
        {days.map((day, idx) => {
          const isCurrentMonth = isSameMonth(day, monthStart);
          const isCurrentDay = isToday(day);
          const dateKey = format(day, "yyyy-MM-dd");
          const isDropTarget = draggedScriptId !== null && dropDateKey === dateKey;

          return (
            <div
              key={day.toISOString()}
              onDragOver={(event) => {
                if (!draggedScriptId) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropDateKey(dateKey);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const scriptId = event.dataTransfer.getData("application/x-contentos-script") || draggedScriptId;
                clearDragState();
                if (scriptId) void moveScript(scriptId, day);
              }}
            className={clsx(
                "group flex cursor-pointer flex-col p-2 shadow-[var(--shadow-border)] transition-colors",
                !isCurrentMonth ? "bg-surface hover:bg-surface-elevated" : "bg-background hover:bg-surface/50",
                isDropTarget && "bg-primary/10 ring-2 ring-inset ring-primary/40",
                idx % 7 === 6 && "border-r-0"
              )}
            >
              <div className="flex justify-between items-start">
                <span
                  className={clsx(
                    "text-sm flex items-center justify-center min-w-[28px] h-7 px-1 rounded-full font-medium",
                    isCurrentDay
                      ? "bg-foreground text-background"
                      : isCurrentMonth
                      ? "text-foreground"
                      : "text-muted-foreground opacity-50"
                  )}
                >
                  {format(day, "d")}
                </span>
                
                {/* Botón flotante para subir contenido ese día */}
                <button 
                  onClick={(e) => { e.stopPropagation(); handleOpenModal(day); }}
                  className="rounded-full bg-surface px-2 py-0.5 text-xs font-medium text-muted-foreground opacity-0 shadow-[var(--shadow-ring-light)] transition-opacity hover:text-foreground group-hover:opacity-100"
                >
                  + Añadir
                </button>
              </div>
              
               <div className="flex-1 mt-2 space-y-1.5 overflow-y-auto no-scrollbar pb-1">
                 {scriptItems
                   .filter((script) => script.scheduledAt && new Date(script.scheduledAt).toDateString() === day.toDateString())
                   .map((script) => (
                     <button
                        key={script.id}
                        type="button"
                        draggable={movingScriptId !== script.id}
                        onDragStart={(event) => handleDragStart(event, script.id)}
                        onDragEnd={clearDragState}
                        onClick={(event) => { event.stopPropagation(); setSelectedScriptId(script.id); }}
                        className="block w-full cursor-grab truncate rounded-[6px] border-l-2 border-line-strong bg-surface-elevated px-2 py-1 text-left text-[10px] font-medium text-foreground transition-colors hover:bg-surface active:cursor-grabbing sm:text-xs"
                        title={`Guion: ${script.title}. Arrastralo para cambiar su fecha de publicacion.`}
                        aria-label={`Guion: ${script.title}. Arrastralo para cambiar su fecha de publicacion.`}
                        aria-busy={movingScriptId === script.id}
                      >
                       <span className="truncate">{script.title}</span>
                     </button>
                   ))}
                 {items
                  .filter((item) => new Date(item.publishedAt).toDateString() === day.toDateString())
                  .map((item) => (
                    <a 
                      key={item.id}
                      href={item.permalink ?? "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block w-full truncate rounded-sm bg-surface px-2 py-1 text-left text-label font-medium text-foreground/80 shadow-[var(--shadow-ring-light)] transition-colors hover:bg-surface-elevated hover:text-foreground sm:text-xs"
                      title={item.caption || "Contenido"}
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        <PlatformIcon platform={item.platform} className="w-3 h-3 text-foreground/70 shrink-0" />
                        <span className="truncate">{item.caption || (item.platform === "instagram" ? "Reel" : "Post")}</span>
                      </div>
                    </a>
                  ))}
              </div>
            </div>
          );
        })}
      </div>
      
      <PublishModal 
        isOpen={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
        preselectedDate={selectedDate} 
        connections={connections}
      />
      <ScriptDrawer
        script={scriptItems.find((script) => script.id === selectedScriptId) ?? null}
        connections={connections}
        contentItems={items}
        workflowColumns={workflowColumns}
        associatedContentItemIds={scriptItems.filter((script) => script.id !== selectedScriptId && script.sourceContentItemId).map((script) => script.sourceContentItemId!)}
        onClose={() => setSelectedScriptId(null)}
        onSave={saveScript}
        onChangePublishedContent={changePublishedContent}
        onDelete={deleteScript}
      />
    </div>
  );
}
