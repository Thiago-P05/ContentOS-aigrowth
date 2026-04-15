"use client";

import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  endOfYear,
  format,
  isAfter,
  isBefore,
  isSameDay,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subMonths,
} from "date-fns";
import { es } from "date-fns/locale";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  getDashboardCurrentAnchor,
  getDashboardPreviousAnchor,
  getDashboardRangeLabel,
} from "@/lib/dashboard-range";
import type { DashboardRange } from "@/lib/types";

type Props = {
  range: DashboardRange;
  selectedAnchor: string | null;
};

const WEEKDAY_LABELS = ["L", "M", "X", "J", "V", "S", "D"] as const;

function formatDisplayDate(value: string) {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function parseAnchorDate(value: string) {
  const [yearRaw, monthRaw, dayRaw] = value.split("-").map(Number);
  const year = Number.isFinite(yearRaw) ? yearRaw : 1970;
  const month = Number.isFinite(monthRaw) ? monthRaw : 1;
  const day = Number.isFinite(dayRaw) ? dayRaw : 1;
  return new Date(year, month - 1, day);
}

function formatAnchorDate(value: Date) {
  return format(value, "yyyy-MM-dd");
}

function formatMonthLabel(value: Date) {
  const label = format(value, "MMMM yyyy", { locale: es });
  return `${label.slice(0, 1).toUpperCase()}${label.slice(1)}`;
}

function getPreviewBounds(range: DashboardRange, anchor: Date) {
  switch (range) {
    case "day":
      return { start: anchor, end: anchor };
    case "week": {
      const start = startOfWeek(anchor, { weekStartsOn: 1 });
      return { start, end: endOfWeek(start, { weekStartsOn: 1 }) };
    }
    case "month": {
      const start = startOfMonth(anchor);
      return { start, end: endOfMonth(start) };
    }
    case "quarter": {
      const quarterStartMonth = Math.floor(anchor.getMonth() / 3) * 3;
      const start = new Date(anchor.getFullYear(), quarterStartMonth, 1);
      const end = endOfMonth(new Date(anchor.getFullYear(), quarterStartMonth + 2, 1));
      return { start, end };
    }
    case "year": {
      const start = startOfYear(anchor);
      return { start, end: endOfYear(start) };
    }
    case "all":
      return null;
    default:
      return null;
  }
}

export function DashboardDateFilter({ range, selectedAnchor }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const currentAnchor = getDashboardCurrentAnchor();
  const resolvedAnchor = selectedAnchor ?? currentAnchor;
  const resolvedAnchorDate = useMemo(() => parseAnchorDate(resolvedAnchor), [resolvedAnchor]);
  const [localAnchor, setLocalAnchor] = useState(resolvedAnchor);
  const [visibleMonth, setVisibleMonth] = useState(() => startOfMonth(resolvedAnchorDate));
  const selectedDate = useMemo(() => parseAnchorDate(localAnchor), [localAnchor]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const onPointerDown = (event: MouseEvent) => {
      if (!popoverRef.current) {
        return;
      }
      if (!popoverRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const previousAnchor = getDashboardPreviousAnchor(range, resolvedAnchor);

  const pushAnchor = (anchor: string) => {
    const next = new URLSearchParams(searchParams.toString());
    next.set("anchor", anchor);
    router.push(`${pathname}?${next.toString()}`);
    setOpen(false);
  };

  const openPicker = () => {
    setLocalAnchor(resolvedAnchor);
    setVisibleMonth(startOfMonth(resolvedAnchorDate));
    setOpen(true);
  };

  const monthStart = startOfMonth(visibleMonth);
  const monthEnd = endOfMonth(monthStart);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const calendarDays = eachDayOfInterval({ start: gridStart, end: gridEnd });
  const previewBounds = getPreviewBounds(range, selectedDate);

  if (range === "all") {
    return null;
  }

  return (
    <section className="animate-in delay-1 relative isolate z-[120] flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => pushAnchor(currentAnchor)}
        className="rounded-full border border-line bg-surface px-3.5 py-2 text-[12px] text-muted transition hover:border-line-strong hover:bg-surface-elevated hover:text-foreground"
      >
        Actual
      </button>
      <button
        type="button"
        onClick={() => pushAnchor(previousAnchor)}
        className="rounded-full border border-line bg-surface px-3.5 py-2 text-[12px] text-muted transition hover:border-line-strong hover:bg-surface-elevated hover:text-foreground"
      >
        Anterior
      </button>

      <div ref={popoverRef} className="relative">
        <button
          type="button"
          onClick={openPicker}
          className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-2 text-[12px] text-muted transition hover:border-line-strong hover:bg-surface-elevated hover:text-foreground"
        >
          <CalendarDays className="size-3.5" />
          Fecha: {formatDisplayDate(resolvedAnchor)}
        </button>

        {open ? (
          <div className="absolute left-0 top-[calc(100%+10px)] z-[220] w-[21rem] rounded-[16px] border border-line bg-[#090c10] p-3.5 shadow-[0_18px_48px_rgba(0,0,0,0.6)]">
            <p className="text-[10px] uppercase tracking-[0.12em] text-muted">Fecha ancla</p>
            <p className="mt-1 text-[12px] text-secondary">Rango activo: {getDashboardRangeLabel(range)}</p>

            <div className="mt-3 rounded-[12px] border border-line bg-[#06090d] px-3 py-2.5">
              <p className="text-[22px] font-semibold leading-none text-white">
                {formatDisplayDate(localAnchor)}
              </p>
            </div>

            <div className="mt-3 rounded-[12px] border border-line bg-[#070a0e] p-2.5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setVisibleMonth((month) => subMonths(month, 1))}
                  className="inline-flex size-8 items-center justify-center rounded-full border border-line text-secondary transition hover:border-line-strong hover:bg-surface-elevated hover:text-foreground"
                  aria-label="Mes anterior"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <p className="text-[12px] font-medium text-foreground">{formatMonthLabel(visibleMonth)}</p>
                <button
                  type="button"
                  onClick={() => setVisibleMonth((month) => addMonths(month, 1))}
                  className="inline-flex size-8 items-center justify-center rounded-full border border-line text-secondary transition hover:border-line-strong hover:bg-surface-elevated hover:text-foreground"
                  aria-label="Mes siguiente"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>

              <div className="mt-2.5 grid grid-cols-7 gap-1 text-center text-[10px] font-medium uppercase tracking-[0.08em] text-muted">
                {WEEKDAY_LABELS.map((label) => (
                  <span key={label}>{label}</span>
                ))}
              </div>

              <div className="mt-1.5 grid grid-cols-7 gap-0 overflow-hidden rounded-[10px]">
                {calendarDays.map((day, index) => {
                  const inCurrentMonth = isSameMonth(day, monthStart);
                  const today = isToday(day);
                  const inRange = previewBounds
                    ? !isBefore(day, previewBounds.start) && !isAfter(day, previewBounds.end)
                    : false;
                  const isRangeStart = previewBounds
                    ? isSameDay(day, previewBounds.start)
                    : false;
                  const isRangeEnd = previewBounds
                    ? isSameDay(day, previewBounds.end)
                    : false;
                  const isRangeMiddle = inRange && !isRangeStart && !isRangeEnd;
                  const isRowStart = index % 7 === 0;
                  const isRowEnd = index % 7 === 6;
                  const needsLeftRounding = isRangeStart || (isRangeMiddle && isRowStart);
                  const needsRightRounding = isRangeEnd || (isRangeMiddle && isRowEnd);

                  return (
                    <button
                      key={day.toISOString()}
                      type="button"
                      onClick={() => setLocalAnchor(formatAnchorDate(day))}
                      className={[
                        "h-9 border-0 text-[12px] transition",
                        isRangeStart || isRangeEnd
                          ? "bg-[#4ADE80] font-semibold text-black"
                          : isRangeMiddle
                            ? "bg-[rgba(74,222,128,0.18)] text-[#d4f7df]"
                            : inCurrentMonth
                              ? "text-foreground hover:bg-surface-elevated"
                              : "text-muted/40 hover:text-muted",
                        needsLeftRounding ? "rounded-l-[10px]" : "rounded-none",
                        needsRightRounding ? "rounded-r-[10px]" : "rounded-none",
                        today && !inRange
                          ? "shadow-[0_0_0_1px_rgba(255,255,255,0.14)_inset]"
                          : "",
                      ].join(" ")}
                    >
                      {format(day, "d")}
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="mt-3 text-[10.5px] text-muted">
              Selecciona un dia ancla. El calendario marca todo el periodo del rango activo.
            </p>

            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const today = parseAnchorDate(currentAnchor);
                  setLocalAnchor(currentAnchor);
                  setVisibleMonth(startOfMonth(today));
                }}
                className="rounded-full border border-line px-3 py-1.5 text-[11px] text-muted transition hover:border-line-strong hover:bg-surface-elevated hover:text-foreground"
              >
                Hoy
              </button>
              <button
                type="button"
                onClick={() => pushAnchor(localAnchor)}
                className="rounded-full border border-line-strong bg-surface-elevated px-3 py-1.5 text-[11px] font-medium text-foreground transition hover:border-line-accent hover:bg-surface-hover"
              >
                Aplicar
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-full border border-line px-3 py-1.5 text-[11px] text-muted transition hover:border-line-strong hover:bg-surface-elevated hover:text-foreground"
              >
                Cerrar
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
