"use client";

import { useId, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DEFAULT_OPTION_VALUE,
  buildPickerOptions,
  effectiveModelId,
  filterOptions,
  isListed,
  type ModelOption,
  type ModelTask,
} from "./workspace-openrouter-models-model";

export type ModelPickerProps = {
  task: ModelTask;
  label: string;
  /** What this model is used for, one sentence. */
  description: string;
  /** What the server lists for THIS task, or `null` if it could not be loaded. */
  catalog: readonly ModelOption[] | null;
  /** What the server has saved (`null` = default). */
  saved: string | null;
  /** What is selected now (`null` = default). */
  value: string | null;
  defaultId: string;
  /** A save is in flight: nothing can change meanwhile. */
  busy: boolean;
  onChange: (value: string | null) => void;
};

// Same look as `Input`, for a native control: it keeps the OS list, the keyboard and the touch behaviour.
const SELECT_CLASS =
  "h-9 w-full min-w-0 rounded-2xl border border-transparent bg-input/50 px-2.5 py-1 text-base text-ellipsis transition-[color,box-shadow] duration-200 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

function countText(count: number) {
  return count === 1 ? "1 modelo" : `${count} modelos`;
}

/** What the live region says about the search: how many models are left, or that none is. */
function searchSummary(searching: boolean, matches: number, total: number) {
  if (!searching) return `${countText(total)} compatibles.`;
  if (matches === 0) return "Ningún modelo coincide con la búsqueda.";
  return matches === 1 ? "1 modelo coincide con la búsqueda." : `${matches} modelos coinciden con la búsqueda.`;
}

/**
 * ONE model picker: a search box that narrows the list, and a native select with the result.
 * The select always holds its current value («Predeterminado», the saved model or the one picked,
 * even if the search hides it or the catalog does not list it), so it never shows a value it does
 * not have. The search text is local to this picker and is never stored anywhere.
 */
export function WorkspaceOpenRouterModelPicker({ task, label, description, catalog, saved, value, defaultId, busy, onChange }: ModelPickerProps) {
  const uid = useId();
  const labelId = `${uid}-label`;
  const selectId = `${uid}-select`;
  const searchId = `${uid}-search`;
  const descriptionId = `${uid}-description`;
  const idLineId = `${uid}-id`;
  const countId = `${uid}-count`;
  const [query, setQuery] = useState("");

  const options = buildPickerOptions({ catalog, saved, draft: value, defaultId, query });
  const total = catalog?.length ?? 0;
  const matches = catalog ? filterOptions(catalog, query).length : 0;
  const searching = query.trim().length > 0;
  const dirty = value !== saved;
  const unlisted = catalog !== null && value !== null && !isListed(catalog, value);
  const effectiveId = effectiveModelId(value, defaultId);

  return (
    <div role="group" aria-labelledby={labelId} data-slot="openrouter-model-picker" data-task={task} className="flex flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <Label id={labelId} htmlFor={selectId} className="min-w-0 break-words">
          {label}
        </Label>
        <Badge variant={saved === null ? "outline" : "success"}>{saved === null ? "Predeterminado" : "Personalizado"}</Badge>
        {dirty ? <Badge variant="warning">Sin guardar</Badge> : null}
      </div>
      <p id={descriptionId} className="text-xs text-muted-foreground">
        {description}
      </p>

      {catalog ? (
        <>
          {/* No `name`: nothing here is ever part of a native submission. */}
          <Input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            // Enter in a search box must not submit the form: it would save pending picks the user did not ask to save.
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            placeholder="Buscar por nombre o ID"
            aria-label={`Buscar: ${label}`}
            aria-controls={selectId}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={100}
            readOnly={busy}
            className="h-9"
          />
          <p id={countId} role="status" data-slot="openrouter-model-count" className="text-xs text-muted-foreground">
            {searchSummary(searching, matches, total)}
          </p>
        </>
      ) : null}

      <select
        id={selectId}
        value={value ?? DEFAULT_OPTION_VALUE}
        onChange={(event) => onChange(event.target.value === DEFAULT_OPTION_VALUE ? null : event.target.value)}
        disabled={busy}
        aria-describedby={`${descriptionId} ${idLineId}`}
        className={SELECT_CLASS}
      >
        {options.map((option) => (
          <option key={`${option.kind}:${option.value}`} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>

      <p id={idLineId} data-slot="openrouter-model-id" className="text-xs break-all text-muted-foreground">
        ID: <span className="font-mono text-foreground">{effectiveId}</span>
        {value === null ? " (predeterminado)" : ""}
      </p>

      {unlisted ? (
        <p data-slot="openrouter-model-unlisted" className="flex items-start gap-2 rounded-md bg-warning-bg px-3 py-2 text-xs text-foreground">
          <TriangleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0 text-warning" />
          <span>
            Este modelo no figura en la lista de compatibles. Podés conservarlo o volver al predeterminado, pero no podemos validarlo.
          </span>
        </p>
      ) : null}
    </div>
  );
}
