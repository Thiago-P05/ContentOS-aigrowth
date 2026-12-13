import { useEffect, type Dispatch, type SetStateAction } from "react";
import type { ContentScript } from "@/lib/types";

type Version = Pick<ContentScript, "id" | "updatedAt">;

export function versionsChanged(current: Version[], remote: Version[]) {
  if (current.length !== remote.length) return true;
  const versions = new Map(current.map(({ id, updatedAt }) => [id, updatedAt]));
  return remote.some(({ id, updatedAt }) => versions.get(id) !== updatedAt);
}

export function useLiveScripts(
  scripts: ContentScript[],
  setScripts: Dispatch<SetStateAction<ContentScript[]>>,
  paused: boolean,
  editingId: string | null,
) {
  useEffect(() => {
    if (paused) return;
    const controller = new AbortController();
    const { signal } = controller;
    let pending = false;

    async function check() {
      if (document.hidden || pending || signal.aborted) return;
      pending = true;
      try {
        const options = { signal, cache: "no-store" as const };
        const versions = await fetch("/api/scripts?versions=1", options);
        if (!versions.ok) return;
        const remote: Version[] = await versions.json();
        if (signal.aborted || !Array.isArray(remote)) return;
        const comparable = editingId && !remote.some(({ id }) => id === editingId)
          ? scripts.filter(({ id }) => id !== editingId)
          : scripts;
        if (!versionsChanged(comparable, remote)) return;
        const response = await fetch("/api/scripts", options);
        if (!response.ok) return;
        const next: ContentScript[] = await response.json();
        if (signal.aborted || !Array.isArray(next)) return;
        // Keep the editor mounted if another client deletes the open script.
        const open = scripts.find(({ id }) => id === editingId);
        if (open && !next.some(({ id }) => id === editingId)) next.push(open);
        if (versionsChanged(scripts, next)) {
          setScripts(current => current === scripts ? next : current);
        }
      } catch {
        // Keep the last successful snapshot while offline; retry on the next tick.
      } finally {
        pending = false;
      }
    }

    const timer = window.setInterval(check, 4000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [scripts, setScripts, paused, editingId]);
}
