import type { ScriptWorkflowColumn } from "@/lib/scripts";
import { SCRIPT_WORKFLOW_FILTER_ALL, SCRIPT_WORKFLOW_FILTER_NONE } from "./scripts-list-filters";

/**
 * Helpers puros del estado de un guion (columna de flujo).
 * «Sin estado» no es una columna: es `workflowColumnId === null`. Siempre existe, no se renombra,
 * no se elimina ni se oculta, y nunca sale de la lista de columnas configuradas.
 */
export const NO_WORKFLOW_STATE_LABEL = "Sin estado";

/** Mismo criterio que el backend: «Sin estado» (sin importar mayúsculas ni espacios) está reservado. */
export function isReservedWorkflowStateName(name: string) {
  return /^sin\s+estado$/iu.test(name.trim());
}

/** Solo columnas activas, en el orden configurado. */
export function activeWorkflowColumns<T extends Pick<ScriptWorkflowColumn, "lifecycle" | "position">>(columns: readonly T[]): T[] {
  return columns.filter((column) => column.lifecycle === "active").sort((left, right) => left.position - right.position);
}

/** Id de columna efectivo: una columna que ya no está activa equivale a «Sin estado» (`null`). */
export function resolveWorkflowColumnId(workflowColumnId: string | null, knownColumnIds: ReadonlySet<string>): string | null {
  return workflowColumnId !== null && knownColumnIds.has(workflowColumnId) ? workflowColumnId : null;
}

/** Un filtro guardado que apunta a una columna inexistente vuelve a «Todas» en lugar de quedar en un id zombi. */
export function safeWorkflowFilter(filter: string, knownColumnIds: ReadonlySet<string>) {
  if (filter === SCRIPT_WORKFLOW_FILTER_ALL || filter === SCRIPT_WORKFLOW_FILTER_NONE) return filter;
  return knownColumnIds.has(filter) ? filter : SCRIPT_WORKFLOW_FILTER_ALL;
}

export type WorkflowStateOption = { id: string | null; name: string };

/** Opciones para cualquier selector de estado: «Sin estado» primero y después las columnas configuradas. */
export function workflowStateOptions(columns: ReadonlyArray<Pick<ScriptWorkflowColumn, "id" | "name">>): WorkflowStateOption[] {
  return [{ id: null, name: NO_WORKFLOW_STATE_LABEL }, ...columns.map(({ id, name }) => ({ id, name }))];
}

export function countScriptsByWorkflowColumn(scripts: ReadonlyArray<{ workflowColumnId: string | null }>) {
  const counts = new Map<string, number>();
  for (const script of scripts) {
    if (script.workflowColumnId !== null) counts.set(script.workflowColumnId, (counts.get(script.workflowColumnId) ?? 0) + 1);
  }
  return counts;
}

/**
 * Refleja en el cliente lo que hace la FK al borrar una columna: solo cambia `workflowColumnId` a `null`.
 * Texto, asociación a piezas, fechas y `updatedAt` quedan intactos; los guiones sin cambios conservan su referencia.
 */
export function clearWorkflowColumnFromScripts<T extends { workflowColumnId: string | null }>(scripts: readonly T[], columnId: string): T[] {
  return scripts.map((script) => (script.workflowColumnId === columnId ? { ...script, workflowColumnId: null } : script));
}

/** Deja en las columnas ocultas solo ids de columnas que siguen existiendo (sin ids zombis). */
export function pruneHiddenColumnIds(hiddenColumnIds: ReadonlySet<string>, columns: ReadonlyArray<{ id: string }>) {
  const known = new Set(columns.map((column) => column.id));
  return new Set([...hiddenColumnIds].filter((id) => known.has(id)));
}

function scriptsLabel(count: number) {
  return count === 1 ? "1 guion" : `${count} guiones`;
}

/** Texto fijo de la confirmación: los guiones no se borran, pasan a «Sin estado». */
export const WORKFLOW_COLUMN_DELETE_KEEPS_SCRIPTS = `Los guiones de este estado no se eliminan: pasarán a «${NO_WORKFLOW_STATE_LABEL}».`;

export function workflowColumnDeleteImpact(columnName: string, scriptCount: number) {
  return scriptCount === 0
    ? `Ahora no hay guiones en «${columnName}».`
    : `Ahora hay ${scriptsLabel(scriptCount)} en «${columnName}»; conservan su texto, redes, cuentas y fechas.`;
}

export function workflowColumnDeletedNotice(columnName: string, scriptCount: number) {
  return scriptCount === 0
    ? `Estado «${columnName}» eliminado.`
    : `Estado «${columnName}» eliminado. ${scriptCount === 1 ? "1 guion pasó" : `${scriptCount} guiones pasaron`} a «${NO_WORKFLOW_STATE_LABEL}».`;
}
