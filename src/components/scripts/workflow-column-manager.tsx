"use client";

import { Check, Lock, Pencil, Plus, Settings2, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ScriptWorkflowColumn } from "@/lib/scripts";
import { WorkflowColumnDeleteDialog } from "./workflow-column-delete-dialog";
import { NO_WORKFLOW_STATE_LABEL, isReservedWorkflowStateName } from "./workflow-states";

const iconButtonClass = "inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors duration-150 hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-50";

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Crear, renombrar, ocultar (solo en Kanban, preferencia personal) y eliminar estados.
 * «Sin estado» se muestra como fila fija: no se renombra, no se elimina y no se oculta.
 * Eliminar siempre pasa por una confirmación; `onDelete` debe rechazar si el servidor no confirma.
 */
export function WorkflowColumnManager({
  columns,
  visibleColumnIds,
  scriptCounts,
  onVisibilityChange,
  onCreate,
  onRename,
  onDelete,
  disabled = false,
  deleteBlocked = false,
}: {
  columns: ScriptWorkflowColumn[];
  visibleColumnIds: ReadonlySet<string>;
  /** Guiones por estado, solo para informar en la confirmación. */
  scriptCounts: ReadonlyMap<string, number>;
  onVisibilityChange: (columnId: string, visible: boolean) => void;
  onCreate: (name: string) => Promise<void>;
  onRename: (column: ScriptWorkflowColumn, name: string) => Promise<void>;
  onDelete: (column: ScriptWorkflowColumn) => Promise<void>;
  /** Bloquea toda edición (hay un borrado de estado en curso). */
  disabled?: boolean;
  /** Bloquea solo el borrado (hay guiones moviéndose, guardándose o editándose). */
  deleteBlocked?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [newColumnName, setNewColumnName] = useState("");
  const [editingColumnId, setEditingColumnId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ScriptWorkflowColumn | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Al abrir el diálogo el popover se cierra: su re-foco automático al botón no debe robarle el foco a «Cancelar».
  const skipPopoverRefocusRef = useRef(false);
  const locked = disabled || isSaving || isDeleting;

  const cancelEdit = () => {
    setEditingColumnId(null);
    setEditingName("");
  };

  const changeOpen = (open: boolean) => {
    setIsOpen(open);
    if (!open) {
      cancelEdit();
      setFeedback(null);
    }
  };

  const createColumn = async () => {
    const name = newColumnName.trim();
    if (!name || locked) return;
    if (isReservedWorkflowStateName(name)) {
      setFeedback(`«${NO_WORKFLOW_STATE_LABEL}» es un estado reservado. Elegí otro nombre.`);
      return;
    }
    setIsSaving(true);
    setFeedback(null);
    try {
      await onCreate(name);
      setNewColumnName("");
    } catch (error) {
      setFeedback(messageOf(error, "No se pudo crear el estado."));
    } finally {
      setIsSaving(false);
    }
  };

  const renameColumn = async (column: ScriptWorkflowColumn) => {
    const name = editingName.trim();
    if (locked) return;
    if (!name || name === column.name) {
      cancelEdit();
      return;
    }
    if (isReservedWorkflowStateName(name)) {
      setFeedback(`«${NO_WORKFLOW_STATE_LABEL}» es un estado reservado. Elegí otro nombre.`);
      return;
    }
    setIsSaving(true);
    setFeedback(null);
    try {
      await onRename(column, name);
      cancelEdit();
    } catch (error) {
      setFeedback(messageOf(error, "No se pudo renombrar el estado."));
    } finally {
      setIsSaving(false);
    }
  };

  const requestDelete = (column: ScriptWorkflowColumn) => {
    if (locked || deleteBlocked) return;
    setDeleteError(null);
    setPendingDelete(column);
    skipPopoverRefocusRef.current = true;
    changeOpen(false);
  };

  const confirmDelete = async () => {
    if (!pendingDelete || locked || deleteBlocked) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(pendingDelete);
      setPendingDelete(null);
    } catch (error) {
      setDeleteError(messageOf(error, "No se pudo eliminar el estado."));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <Popover open={isOpen} onOpenChange={changeOpen}>
        <PopoverTrigger asChild>
          <Button ref={triggerRef} type="button" variant="outline" size="sm">
            <Settings2 data-icon="inline-start" />
            Estados
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          collisionPadding={8}
          onEscapeKeyDown={(event) => {
            // Escape primero cancela el renombrado en curso; recién después cierra el panel.
            if (editingColumnId) {
              event.preventDefault();
              cancelEdit();
            }
          }}
          onCloseAutoFocus={(event) => {
            if (skipPopoverRefocusRef.current) {
              skipPopoverRefocusRef.current = false;
              event.preventDefault();
            }
          }}
          aria-label="Configurar estados de los guiones"
          className="max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1rem)] gap-0 overflow-y-auto rounded-xl border border-line bg-popover p-4 shadow-[var(--shadow-card-full)]"
        >
          <p className="text-sm font-medium text-foreground">Estados de los guiones</p>
          <p className="mt-1 text-xs text-muted-foreground">Los nombres se comparten; qué estados ves en el Kanban es personal.</p>

          <div className="mt-4 space-y-2">
            <div className="flex items-center gap-2 rounded-md border border-dashed border-line px-2.5 py-2" data-fixed-state="true">
              <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-sm text-foreground">{NO_WORKFLOW_STATE_LABEL}</span>
              <span className="text-xs text-muted-foreground">Fijo</span>
            </div>
            {columns.length === 0 ? (
              <p className="px-1 text-xs text-muted-foreground">Todavía no hay estados propios: los guiones quedan en «{NO_WORKFLOW_STATE_LABEL}». Creá el primero abajo.</p>
            ) : null}
            {columns.map((column) => {
              const isEditing = editingColumnId === column.id;
              return (
                <div key={column.id} className="flex items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-2">
                  <input
                    id={`workflow-column-visible-${column.id}`}
                    type="checkbox"
                    checked={visibleColumnIds.has(column.id)}
                    onChange={(event) => onVisibilityChange(column.id, event.target.checked)}
                    aria-label={`Mostrar ${column.name} en el Kanban`}
                    disabled={disabled}
                    className="size-4 shrink-0"
                  />
                  {isEditing ? (
                    <input
                      value={editingName}
                      onChange={(event) => { setEditingName(event.target.value); setFeedback(null); }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void renameColumn(column);
                        }
                      }}
                      maxLength={80}
                      aria-label={`Nuevo nombre para ${column.name}`}
                      className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none"
                      autoFocus
                    />
                  ) : (
                    <label htmlFor={`workflow-column-visible-${column.id}`} className="min-w-0 flex-1 truncate text-sm text-foreground">{column.name}</label>
                  )}
                  {isEditing ? (
                    <>
                      <button type="button" onClick={() => void renameColumn(column)} disabled={locked} className={iconButtonClass} aria-label={`Guardar ${column.name}`}><Check className="size-3.5" /></button>
                      <button type="button" onClick={cancelEdit} disabled={isSaving} className={iconButtonClass} aria-label={`Cancelar renombrado de ${column.name}`}><X className="size-3.5" /></button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => { setEditingColumnId(column.id); setEditingName(column.name); setFeedback(null); }} disabled={locked} className={iconButtonClass} aria-label={`Renombrar ${column.name}`}><Pencil className="size-3.5" /></button>
                      <button type="button" onClick={() => requestDelete(column)} disabled={locked || deleteBlocked} className={`${iconButtonClass} hover:text-destructive`} aria-label={`Eliminar ${column.name}`}><Trash2 className="size-3.5" /></button>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {feedback ? <p role="alert" className="mt-3 rounded-md bg-danger-bg px-2.5 py-2 text-xs text-destructive">{feedback}</p> : null}

          <form className="mt-4 flex gap-2 border-t border-line pt-4" onSubmit={(event) => { event.preventDefault(); void createColumn(); }}>
            <input
              value={newColumnName}
              onChange={(event) => { setNewColumnName(event.target.value); setFeedback(null); }}
              maxLength={80}
              placeholder="Nuevo estado"
              aria-label="Nombre del nuevo estado"
              disabled={locked}
              className="ds-input min-w-0 flex-1 py-1.5 text-sm"
            />
            <Button type="submit" variant="secondary" size="sm" disabled={locked || !newColumnName.trim()} aria-label="Crear estado"><Plus /></Button>
          </form>
        </PopoverContent>
      </Popover>
      <WorkflowColumnDeleteDialog
        column={pendingDelete}
        scriptCount={pendingDelete ? scriptCounts.get(pendingDelete.id) ?? 0 : 0}
        isDeleting={isDeleting}
        isBlocked={disabled || deleteBlocked}
        errorMessage={deleteError}
        onConfirm={() => void confirmDelete()}
        onCancel={() => { setPendingDelete(null); setDeleteError(null); }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          triggerRef.current?.focus();
        }}
      />
    </>
  );
}
