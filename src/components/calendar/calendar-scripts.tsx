"use client";

import { createContext, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { ContentScript } from "@/lib/types";

type CalendarScripts = [ContentScript[], Dispatch<SetStateAction<ContentScript[]>>];
const CalendarScriptsContext = createContext<CalendarScripts | null>(null);

export function CalendarScriptsProvider({ scripts, children }: { scripts: ContentScript[]; children: ReactNode }) {
  const state = useState(scripts);
  return <CalendarScriptsContext.Provider value={state}>{children}</CalendarScriptsContext.Provider>;
}

export function useCalendarScripts() {
  const state = useContext(CalendarScriptsContext);
  if (!state) throw new Error("Falta CalendarScriptsProvider.");
  return state;
}
