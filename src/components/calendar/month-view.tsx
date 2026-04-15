"use client";

import { useState } from "react";
import { format, addMonths, subMonths, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, isToday, startOfWeek, endOfWeek } from "date-fns";
import { es } from "date-fns/locale";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { clsx } from "clsx";
import { PublishModal } from "./publish-modal";
import { PlatformIcon } from "@/components/platform-icon";
import type { PlatformConnection, ContentListItem } from "@/lib/types";

export function MonthView({ connections, items = [] }: { connections: PlatformConnection[], items?: ContentListItem[] }) {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);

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

  return (
    <div className="flex flex-col h-full w-full relative overflow-hidden">
      <div className="flex items-center justify-between p-4 border-b border-line bg-surface">
        <div className="flex items-center space-x-4">
          <h2 className="text-lg font-semibold text-foreground capitalize">
            {format(currentDate, "MMMM yyyy", { locale: es })}
          </h2>
        </div>
        <div className="flex items-center space-x-2">
          <button onClick={today} className="px-3 py-1 text-sm font-medium rounded-md hover:bg-surface-elevated text-secondary hover:text-foreground transition-colors">
            Hoy
          </button>
          <div className="flex items-center border-line border rounded-lg overflow-hidden bg-surface">
            <button onClick={prevMonth} className="p-2 hover:bg-surface-elevated border-r border-line transition-colors">
              <ChevronLeft className="h-4 w-4 text-secondary hover:text-foreground" />
            </button>
            <button onClick={nextMonth} className="p-2 hover:bg-surface-elevated transition-colors">
              <ChevronRight className="h-4 w-4 text-secondary hover:text-foreground" />
            </button>
          </div>
          <button 
            onClick={() => handleOpenModal(null)}
            className="flex items-center gap-1.5 ml-4 rounded-lg bg-surface-elevated border border-line px-4 py-1.5 text-sm font-semibold text-foreground transition-colors hover:bg-[#2A2A2A]"
          >
            <Plus className="h-4 w-4" />
            Programar
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 border-b border-line bg-surface">
        {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((day) => (
          <div key={day} className="py-3 text-center text-xs font-semibold tracking-wide text-secondary uppercase">
            {day}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 flex-1 bg-background auto-rows-fr">
        {days.map((day, idx) => {
          const isCurrentMonth = isSameMonth(day, monthStart);
          const isCurrentDay = isToday(day);

          return (
            <div
              key={day.toISOString()}
              className={clsx(
                "min-h-[140px] border-r border-b border-line p-2 transition-colors cursor-pointer group flex flex-col",
                !isCurrentMonth ? "bg-surface hover:bg-surface-elevated" : "bg-background hover:bg-surface/50",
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
                      : "text-muted opacity-50"
                  )}
                >
                  {format(day, "d")}
                </span>
                
                {/* Botón flotante para subir contenido ese día */}
                <button 
                  onClick={(e) => { e.stopPropagation(); handleOpenModal(day); }}
                  className="opacity-0 group-hover:opacity-100 transition-opacity text-xs font-semibold text-secondary hover:text-white px-2 py-0.5 rounded bg-surface hover:bg-surface-elevated border-base"
                >
                  + Añadir
                </button>
              </div>
              
              {/* Espacio para los eventos/posteos (Vacío hasta conectar Supabase) */}
              <div className="flex-1 mt-2 space-y-1.5 overflow-y-auto no-scrollbar pb-1">
                {items
                  .filter((item) => new Date(item.publishedAt).toDateString() === day.toDateString())
                  .map((item) => (
                    <a 
                      key={item.id}
                      href={item.permalink ?? "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block w-full text-left truncate px-2 py-1 text-[10px] sm:text-xs font-medium rounded border border-line text-foreground/80 hover:text-foreground bg-surface hover:bg-surface-elevated transition-colors"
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
    </div>
  );
}
