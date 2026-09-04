"use client";

import { Check, Pencil, Plus, Settings2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ScriptWorkflowColumn } from "@/lib/scripts";

export function WorkflowColumnManager({
  columns,
  visibleColumnIds,
  onVisibilityChange,
  onCreate,
  onRename,
  disabled = false,
}: {
  columns: ScriptWorkflowColumn[];
  visibleColumnIds: Set<string>;
  onVisibilityChange: (columnId: string, visible: boolean) => void;
  onCreate: (name: string) => Promise<void>;
  onRename: (column: ScriptWorkflowColumn, name: string) => Promise<void>;
  disabled?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [newColumnName, setNewColumnName] = useState("");
  const [editingColumnId, setEditingColumnId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const createColumn = async () => {
    if (!newColumnName.trim()) return;
    setIsSaving(true);
    try {
      await onCreate(newColumnName);
      setNewColumnName("");
    } finally {
      setIsSaving(false);
    }
  };

  const renameColumn = async (column: ScriptWorkflowColumn) => {
    if (!editingName.trim() || editingName.trim() === column.name) {
      setEditingColumnId(null);
      return;
    }
    setIsSaving(true);
    try {
      await onRename(column, editingName);
      setEditingColumnId(null);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="relative">
      <Button type="button" variant="outline" size="sm" onClick={() => setIsOpen((current) => !current)} aria-expanded={isOpen} aria-controls="workflow-column-manager">
        <Settings2 data-icon="inline-start" />
        Columnas
      </Button>
      {isOpen ? (
        <section id="workflow-column-manager" className="absolute right-0 z-30 mt-2 w-80 rounded-lg border border-line bg-background p-4 shadow-lg" aria-label="Configurar columnas del Kanban">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-foreground">Columnas del Kanban</p>
              <p className="mt-1 text-xs text-muted-foreground">Los nombres se comparten; la visibilidad es personal.</p>
            </div>
          </div>
          <div className="mt-4 space-y-2">
            {columns.map((column) => (
              <div key={column.id} className="flex items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-2">
                <input
                  id={`workflow-column-visible-${column.id}`}
                  type="checkbox"
                  checked={visibleColumnIds.has(column.id)}
                  onChange={(event) => onVisibilityChange(column.id, event.target.checked)}
                  className="size-4"
                />
                {editingColumnId === column.id ? (
                  <input value={editingName} onChange={(event) => setEditingName(event.target.value)} className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none" autoFocus />
                ) : (
                  <label htmlFor={`workflow-column-visible-${column.id}`} className="min-w-0 flex-1 truncate text-sm text-foreground">{column.name}</label>
                )}
                {editingColumnId === column.id ? (
                  <button type="button" onClick={() => void renameColumn(column)} disabled={isSaving || disabled} className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground" aria-label={`Guardar ${column.name}`}><Check className="size-3.5" /></button>
                ) : (
                  <button type="button" onClick={() => { setEditingColumnId(column.id); setEditingName(column.name); }} disabled={disabled} className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground" aria-label={`Renombrar ${column.name}`}><Pencil className="size-3.5" /></button>
                )}
              </div>
            ))}
          </div>
          <form className="mt-4 flex gap-2 border-t border-line pt-4" onSubmit={(event) => { event.preventDefault(); void createColumn(); }}>
            <input value={newColumnName} onChange={(event) => setNewColumnName(event.target.value)} maxLength={80} placeholder="Nueva columna" className="ds-input min-w-0 flex-1 py-1.5 text-sm" />
            <Button type="submit" variant="secondary" size="sm" disabled={disabled || isSaving || !newColumnName.trim()} aria-label="Crear columna"><Plus /></Button>
          </form>
        </section>
      ) : null}
    </div>
  );
}
