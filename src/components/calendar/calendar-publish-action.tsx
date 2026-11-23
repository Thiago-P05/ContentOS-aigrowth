"use client";

import { Send } from "lucide-react";
import { Dialog } from "radix-ui";
import { useId, useRef, useState, type FormEvent } from "react";
import { ScriptPublicationDialog } from "@/components/scripts/script-publication-dialog";
import type { PendingPublicationAttempts } from "@/components/scripts/script-publication-session";
import { Button } from "@/components/ui/button";
import type { PlatformConnection } from "@/lib/types";
import { calendarDayKey } from "./calendar-day-index";
import { useCalendarScripts } from "./calendar-scripts";

export function CalendarPublishAction({ connections }: { connections: PlatformConnection[] }) {
  const [scripts] = useCalendarScripts();
  const [selecting, setSelecting] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [pendingAttempts] = useState<PendingPublicationAttempts>(() => new Map());
  const opener = useRef<HTMLButtonElement>(null);
  const handoff = useRef<string | null>(null);
  const selectId = useId();
  const publishingScript = scripts.find((script) => script.id === publishingId);
  const canContinue = scripts.some((script) => script.id === selectedId);
  const options = selecting
    ? scripts.map((script) => ({ script, day: calendarDayKey(script.scheduledAt) }))
      .sort((a, b) => Number(b.day !== null) - Number(a.day !== null))
    : [];

  function continueToPublication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canContinue) return;
    handoff.current = selectedId;
    setSelecting(false);
  }

  function restoreFocus(event: Event) {
    event.preventDefault();
    opener.current?.focus();
  }

  return (
    <>
      <Button
        ref={opener}
        type="button"
        size="lg"
        aria-haspopup="dialog"
        className="h-10 gap-1.5 rounded-md sm:h-8"
        onClick={() => { setSelectedId(""); setSelecting(true); }}
      >
        <Send className="size-3.5" aria-hidden="true" />
        Publicar
      </Button>

      {selecting && (
        <Dialog.Root open onOpenChange={(open) => { if (!open) setSelecting(false); }}>
          <Dialog.Portal>
            <Dialog.Overlay className="modal-scrim fixed inset-0 z-[80]" />
            <Dialog.Content
              // Open the next modal after Radix has released this modal's focus scope.
              onCloseAutoFocus={(event) => {
                const nextId = handoff.current;
                handoff.current = null;
                if (nextId && scripts.some((script) => script.id === nextId)) {
                  event.preventDefault();
                  setPublishingId(nextId);
                } else {
                  restoreFocus(event);
                }
              }}
              className="fixed top-1/2 left-1/2 z-[80] max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-popover p-5 text-popover-foreground shadow-sm ring-1 ring-foreground/10 outline-hidden"
            >
              <Dialog.Title className="text-lg font-semibold">Elegí un guion</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted-foreground">
                {options.length
                  ? "Usá un guion existente para publicar tu video. No hace falta que tenga fecha."
                  : "Todavía no hay guiones. Creá uno en Guiones para poder publicar un video."}
              </Dialog.Description>

              {options.length ? (
                <form className="mt-4 space-y-4" onSubmit={continueToPublication}>
                  <div className="space-y-1.5">
                    <label htmlFor={selectId} className="text-sm font-medium">Guion</label>
                    <select
                      id={selectId}
                      value={selectedId}
                      onChange={(event) => setSelectedId(event.target.value)}
                      required
                      className="block h-11 w-full min-w-0 rounded-lg border border-line bg-background px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
                    >
                      <option value="" disabled>Seleccioná un guion</option>
                      {options.map(({ script, day }) => (
                        <option key={script.id} value={script.id}>
                          {script.title || "Sin título"} · {day ? day.split("-").reverse().join("/") : "Sin fecha"}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Dialog.Close asChild><Button type="button" variant="outline" size="lg">Cancelar</Button></Dialog.Close>
                    <Button type="submit" size="lg" disabled={!canContinue}>Continuar</Button>
                  </div>
                </form>
              ) : (
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <Dialog.Close asChild><Button type="button" variant="outline" size="lg">Cerrar</Button></Dialog.Close>
                  <Button asChild size="lg"><a href="/scripts">Ir a Guiones</a></Button>
                </div>
              )}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}

      {publishingScript && (
        <ScriptPublicationDialog
          key={publishingScript.id}
          script={publishingScript}
          connections={connections}
          pendingAttempts={pendingAttempts}
          onClose={() => setPublishingId(null)}
          onCloseAutoFocus={restoreFocus}
        />
      )}
    </>
  );
}
