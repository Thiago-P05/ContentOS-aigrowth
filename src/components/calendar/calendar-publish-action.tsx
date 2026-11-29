"use client";

import { Send } from "lucide-react";
import { Dialog } from "radix-ui";
import { useId, useRef, useState, type FormEvent } from "react";
import { ScriptPublicationDialog, type ScriptPublicationDialogProps } from "@/components/scripts/script-publication-dialog";
import type { PendingPublicationAttempts } from "@/components/scripts/script-publication-session";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PlatformConnection } from "@/lib/types";
import { calendarDayKey } from "./calendar-day-index";
import { useCalendarScripts } from "./calendar-scripts";

const NO_SCRIPT = "no-script";
type PublicationChoice = { script: ScriptPublicationDialogProps["script"] };

export function CalendarPublishAction({ connections }: { connections: PlatformConnection[] }) {
  const [scripts] = useCalendarScripts();
  const [selecting, setSelecting] = useState(false);
  const [selectedId, setSelectedId] = useState(NO_SCRIPT);
  const [publication, setPublication] = useState<PublicationChoice | null>(null);
  const [pendingAttempts] = useState<PendingPublicationAttempts>(() => new Map());
  const opener = useRef<HTMLButtonElement>(null);
  const handoff = useRef<PublicationChoice | null>(null);
  const selectId = useId();
  const selectedScript = scripts.find((script) => script.id === selectedId) ?? null;
  const options = selecting
    ? scripts.map((script) => ({ script, day: calendarDayKey(script.scheduledAt) }))
      .sort((a, b) => Number(b.day !== null) - Number(a.day !== null))
    : [];

  function continueToPublication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    handoff.current = { script: selectedScript };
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
        onClick={() => { setSelectedId(NO_SCRIPT); setSelecting(true); }}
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
                const next = handoff.current;
                handoff.current = null;
                if (next) {
                  event.preventDefault();
                  setPublication(next);
                } else {
                  restoreFocus(event);
                }
              }}
              className="fixed top-1/2 left-1/2 z-[80] max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-popover p-5 text-popover-foreground shadow-sm ring-1 ring-foreground/10 outline-hidden [@media(max-height:480px)]:top-4 [@media(max-height:480px)]:translate-y-0"
            >
              <Dialog.Title className="text-lg font-semibold">Publicar video</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted-foreground">
                {options.length
                  ? "Podés publicar sin guion o vincular uno, aunque no tenga fecha."
                  : "Todavía no hay guiones. Podés publicar tu video sin vincular uno."}
              </Dialog.Description>

              <form className="mt-4 space-y-4" onSubmit={continueToPublication}>
                <div className="space-y-1.5">
                  <label htmlFor={selectId} className="text-sm font-medium">Guion (opcional)</label>
                  <Select value={selectedScript?.id ?? NO_SCRIPT} onValueChange={setSelectedId}>
                    <SelectTrigger id={selectId} className="w-full min-w-0 data-[size=default]:h-11 *:data-[slot=select-value]:min-w-0">
                      <SelectValue />
                    </SelectTrigger>
                    {/* Keep the menu below and let Radix's remaining-height variable cap the scrolling viewport. */}
                    <SelectContent
                      position="popper"
                      side="bottom"
                      align="start"
                      sideOffset={4}
                      collisionPadding={8}
                      avoidCollisions={false}
                      className="z-[90] flex max-h-[min(15rem,var(--radix-select-content-available-height))] w-(--radix-select-trigger-width) min-w-0 flex-col overflow-hidden data-[side=bottom]:translate-y-0 [&_[data-slot=select-scroll-down-button]]:shrink-0 [&_[data-slot=select-scroll-up-button]]:shrink-0 [&_[data-radix-select-viewport]]:h-auto!"
                    >
                      <SelectItem value={NO_SCRIPT}>Sin guion</SelectItem>
                      {options.map(({ script, day }) => {
                        const date = day ? day.split("-").reverse().join("/") : "Sin fecha";
                        return (
                          <SelectItem key={script.id} value={script.id} className="*:last:min-w-0">
                            <span className="truncate">{script.title || "Sin título"}</span>
                            <span className="shrink-0 text-xs opacity-75">{` · ${date}`}</span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <Dialog.Close asChild><Button type="button" variant="outline" size="lg">Cancelar</Button></Dialog.Close>
                  <Button type="submit" size="lg">Continuar</Button>
                </div>
              </form>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}

      {publication && (
        <ScriptPublicationDialog
          script={publication.script}
          connections={connections}
          pendingAttempts={pendingAttempts}
          onClose={() => setPublication(null)}
          onCloseAutoFocus={restoreFocus}
        />
      )}
    </>
  );
}
