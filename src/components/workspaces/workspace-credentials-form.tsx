"use client";

/**
 * Presentational form to load or replace the credentials (IDs, secrets, tokens) of one workspace.
 *
 * Contract in short (the caller owns fetching, persistence and navigation):
 * - Only a `configured` flag per field crosses into this component. A stored value is never a prop,
 *   never pre-filled and never rendered, so there is nothing here that could reveal it.
 * - `onSave` receives ONLY the values typed in this session, keyed by `field.key`, trimmed. Blank
 *   fields are omitted, so leaving a field empty never overwrites what is stored.
 * - Mount it with `key={workspaceId}`: typed values live in local state and the key discards them
 *   when the workspace changes. They are also cleared after a successful save.
 * - Nothing is persisted (no storage, no URL) and nothing is logged. Even a native submit (before
 *   hydration, or without JS) carries no value: the inputs are unnamed and the form is `method="post"`.
 * - The form never flips a field to «Guardada» by itself. After a successful save, update `sections`
 *   (e.g. re-fetch the `configured` flags, or set them inside the promise `onSave` returns).
 */

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CheckIcon, ChevronRightIcon, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type WorkspaceCredentialField = {
  /**
   * Unique across ALL sections: it is the key of the object `onSave` receives
   * (e.g. `instagram.accessToken`). Use the API's credential key, so `configured` maps from
   * `credentials[key].configured` and the saved values go back under the same keys.
   * Treat it as a constant chosen by the caller.
   */
  key: string;
  label: string;
  /** Whether a value is already stored. Only this boolean is needed; never pass the value. */
  configured: boolean;
  /** Optional help under the label, e.g. where this value comes from. */
  description?: string;
};

export type WorkspaceCredentialSection = {
  /** Stable identifier of the group (`instagram`, `tiktok`, `youtube`, `openrouter`…). */
  key: string;
  label: string;
  description?: string;
  /**
   * How to get this group's credentials, shown in a collapsed «Instrucciones» disclosure.
   * A plain `string[]` renders as a numbered list; any other React node is rendered as is.
   */
  instructions?: ReactNode;
  /** Sections without fields are not rendered. */
  fields: readonly WorkspaceCredentialField[];
};

/** `field.key → new value`. Trimmed, never empty, only fields the user filled in. */
export type WorkspaceCredentialValues = Record<string, string>;

/**
 * Resolve (or return) anything but `false` = saved: typed values are cleared and a success message
 * is shown. Resolve `false` or reject/throw = failed: typed values are kept so the user can retry.
 * A synchronous return counts as saved, so return the promise of the request you start.
 */
export type WorkspaceCredentialsSaveResult = void | boolean;

export type WorkspaceCredentialsFormProps = {
  /** Shown in the header copy and used only as text. Identity (reset on switch) comes from `key`. */
  workspaceName: string;
  sections: readonly WorkspaceCredentialSection[];
  onSave: (values: WorkspaceCredentialValues) => WorkspaceCredentialsSaveResult | PromiseLike<WorkspaceCredentialsSaveResult>;
  /** Controlled «a save request is in flight» state, for callers that track the request themselves. */
  isLoading?: boolean;
  /**
   * Server/request error, shown above the actions. It takes precedence over the generic message the
   * form shows when `onSave` rejects. Clear it from the caller on the next attempt.
   */
  errorMessage?: string | null;
  /** Locks every control, e.g. while the caller has no permission to edit. */
  disabled?: boolean;
  /** Hide the «Credenciales» heading and intro, e.g. when the page already provides its own. */
  hideHeader?: boolean;
  className?: string;
};

const GENERIC_ERROR = "No pudimos guardar las credenciales. Probá de nuevo.";
// Constant on purpose: a mask or a length-shaped placeholder would leak information about the stored value.
const PLACEHOLDER_FIRST = "Pegá el valor";
const PLACEHOLDER_REPLACE = "Pegá el valor nuevo";

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";
}

function without<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}

/**
 * Pure: what `onSave` would receive. A configured field only counts while it is being replaced
 * (otherwise its input is not on screen), values are trimmed, blank ones are dropped, and keys that
 * are not in `sections` (e.g. after the list changed) are ignored.
 */
export function collectCredentialValues(
  sections: readonly WorkspaceCredentialSection[],
  drafts: Readonly<Record<string, string>>,
  replacing: Readonly<Record<string, boolean>>,
): WorkspaceCredentialValues {
  const values: WorkspaceCredentialValues = {};
  for (const section of sections) {
    for (const field of section.fields) {
      if (field.configured && replacing[field.key] !== true) continue;
      const draft = drafts[field.key];
      const value = typeof draft === "string" ? draft.trim() : "";
      if (value) values[field.key] = value;
    }
  }
  return values;
}

function hasInstructions(value: ReactNode) {
  if (value === undefined || value === null || value === false || value === "") return false;
  return !(Array.isArray(value) && value.length === 0);
}

function Instructions({ value }: { value: ReactNode }) {
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return (
      <ol className="list-decimal space-y-1 pl-4">
        {value.map((item, index) => (
          <li key={`${index}-${item}`}>{item}</li>
        ))}
      </ol>
    );
  }
  return <>{value}</>;
}

type CredentialFieldProps = {
  field: WorkspaceCredentialField;
  sectionLabel: string;
  baseId: string;
  value: string;
  isReplacing: boolean;
  busy: boolean;
  disabled: boolean;
  onChange: (value: string) => void;
  onToggleReplace: () => void;
};

function CredentialField({ field, sectionLabel, baseId, value, isReplacing, busy, disabled, onChange, onToggleReplace }: CredentialFieldProps) {
  const inputId = `${baseId}-input`;
  const labelId = `${baseId}-label`;
  const statusId = `${baseId}-status`;
  const descriptionId = `${baseId}-description`;
  const hintId = `${baseId}-hint`;
  // A saved value is never shown: its input only exists once the user explicitly chooses «Reemplazar».
  const showInput = !field.configured || isReplacing;
  const describedBy = [statusId, field.description ? descriptionId : null, field.configured ? hintId : null].filter(Boolean).join(" ");

  return (
    <div data-slot="workspace-credential-field" data-configured={field.configured ? "true" : "false"} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {showInput ? (
            <Label id={labelId} htmlFor={inputId} className="min-w-0 break-words">
              {field.label}
            </Label>
          ) : (
            <span id={labelId} className="min-w-0 text-sm leading-none font-medium break-words">
              {field.label}
            </span>
          )}
          <Badge id={statusId} variant={field.configured ? "success" : "outline"}>
            {field.configured ? <CheckIcon data-icon="inline-start" aria-hidden="true" /> : null}
            {field.configured ? "Guardada" : "No guardada"}
          </Badge>
        </div>
        {field.configured ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || disabled}
            aria-label={`${isReplacing ? "Cancelar" : "Reemplazar"} ${field.label} (${sectionLabel})`}
            // 36px touch target on small screens, the compact size from `sm` up.
            className="h-9 sm:h-7"
            onClick={onToggleReplace}
          >
            {isReplacing ? "Cancelar" : "Reemplazar"}
          </Button>
        ) : null}
      </div>

      {field.description ? (
        <p id={descriptionId} className="text-xs text-muted-foreground">
          {field.description}
        </p>
      ) : null}

      {showInput ? (
        <>
          {/*
            No `name`: an unnamed control is never part of a native submission, so a form posted before
            hydration (or with scripts blocked) cannot put a secret in the URL. `new-password` is the
            reliable way to stop browsers/password managers from autofilling or offering to save these.
          */}
          <Input
            id={inputId}
            type="password"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={field.configured ? PLACEHOLDER_REPLACE : PLACEHOLDER_FIRST}
            autoComplete="new-password"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus={isReplacing}
            readOnly={busy}
            disabled={disabled}
            aria-describedby={describedBy}
            data-1p-ignore
            data-lpignore="true"
            data-bwignore="true"
            data-form-type="other"
            className="h-9"
          />
          {field.configured ? (
            <p id={hintId} className="text-xs text-muted-foreground">
              Si lo dejás en blanco, se conserva la clave guardada.
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function WorkspaceCredentialsForm({
  workspaceName,
  sections,
  onSave,
  isLoading = false,
  errorMessage = null,
  disabled = false,
  hideHeader = false,
  className,
}: WorkspaceCredentialsFormProps) {
  const uid = useId();
  const titleId = `${uid}-title`;
  const notesId = `${uid}-notes`;
  const hintId = `${uid}-save-hint`;
  const inFlight = useRef(false);

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [replacing, setReplacing] = useState<Record<string, boolean>>({});
  const [pendingLocal, setPendingLocal] = useState(false);
  const [rejection, setRejection] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState<number | null>(null);

  const visibleSections = sections.filter((section) => section.fields.length > 0);
  const pending = isLoading || pendingLocal;
  const error = errorMessage ?? rejection;
  const values = collectCredentialValues(visibleSections, drafts, replacing);
  const changeCount = Object.keys(values).length;
  const canSave = changeCount > 0 && !pending && !disabled;

  function handleChange(key: string, value: string) {
    setDrafts((current) => ({ ...current, [key]: value }));
    setRejection(null);
    setSavedCount(null);
  }

  function handleToggleReplace(key: string) {
    setSavedCount(null);
    setRejection(null);
    if (replacing[key] === true) {
      // Cancelling discards what was typed for this field.
      setReplacing((current) => without(current, key));
      setDrafts((current) => without(current, key));
    } else {
      setReplacing((current) => ({ ...current, [key]: true }));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !canSave) return;

    const payload = collectCredentialValues(visibleSections, drafts, replacing);
    const count = Object.keys(payload).length;
    inFlight.current = true;
    setRejection(null);
    setSavedCount(null);
    try {
      const outcome = onSave(payload);
      let result: WorkspaceCredentialsSaveResult;
      if (isPromiseLike(outcome)) {
        setPendingLocal(true);
        result = await outcome;
      } else {
        result = outcome;
      }
      if (result === false) {
        setRejection(GENERIC_ERROR);
      } else {
        setDrafts({});
        setReplacing({});
        setSavedCount(count);
      }
    } catch {
      // Never surface the thrown error: its text is outside this component's control.
      setRejection(GENERIC_ERROR);
    } finally {
      inFlight.current = false;
      setPendingLocal(false);
    }
  }

  const savedMessage = savedCount === 1 ? "Guardamos 1 credencial." : `Guardamos ${savedCount} credenciales.`;

  return (
    <div data-slot="workspace-credentials-form" className={cn("flex w-full max-w-2xl flex-col gap-5", className)}>
      {hideHeader ? null : (
        <header className="flex flex-col gap-1.5">
          <h2 id={titleId} className="text-lg font-semibold text-foreground">
            Credenciales
          </h2>
          <p className="text-sm break-words text-muted-foreground">Cargá o reemplazá las credenciales de «{workspaceName}».</p>
        </header>
      )}

      <div id={notesId} className="flex flex-col gap-1 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
        <p>Las claves guardadas nunca se muestran. Para cambiar una, reemplazala por un valor nuevo.</p>
        <p>Las claves de instalación del servidor no se gestionan acá.</p>
      </div>

      {visibleSections.length === 0 ? (
        <p data-slot="workspace-credentials-empty" className="text-sm text-muted-foreground">
          No hay credenciales para configurar en este espacio de trabajo.
        </p>
      ) : (
        // Defence in depth for a submit before hydration or without JS: the controls are unnamed (see
        // CredentialField), so there is nothing to serialise, and `post` (no `action`, no GET) keeps even
        // an empty submission out of the URL. `onSubmit` takes over once the component is hydrated.
        <form
          method="post"
          noValidate
          autoComplete="off"
          onSubmit={handleSubmit}
          aria-busy={pending || undefined}
          aria-describedby={notesId}
          {...(hideHeader ? { "aria-label": "Credenciales" } : { "aria-labelledby": titleId })}
          className="flex flex-col gap-6"
        >
          {visibleSections.map((section, sectionIndex) => {
            const headingId = `${uid}-s${sectionIndex}`;
            return (
              <div
                key={section.key}
                role="group"
                aria-labelledby={headingId}
                data-slot="workspace-credentials-section"
                data-section={section.key}
                className="flex flex-col gap-4 border-t border-line pt-5 first:border-t-0 first:pt-0"
              >
                <div className="flex flex-col gap-1">
                  <h3 id={headingId} className="text-sm font-semibold text-foreground">
                    {section.label}
                  </h3>
                  {section.description ? <p className="text-xs text-muted-foreground">{section.description}</p> : null}
                </div>

                {hasInstructions(section.instructions) ? (
                  <details className="group/instructions text-xs">
                    <summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-1 rounded-md font-medium text-muted-foreground outline-none select-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30 sm:min-h-7 [&::-webkit-details-marker]:hidden">
                      <ChevronRightIcon
                        aria-hidden="true"
                        className="size-3.5 transition-transform group-open/instructions:rotate-90 motion-reduce:transition-none"
                      />
                      Instrucciones
                    </summary>
                    <div className="mt-1 leading-5 text-muted-foreground">
                      <Instructions value={section.instructions} />
                    </div>
                  </details>
                ) : null}

                <div className="flex flex-col gap-4">
                  {section.fields.map((field, fieldIndex) => (
                    <CredentialField
                      key={field.key}
                      field={field}
                      sectionLabel={section.label}
                      baseId={`${uid}-s${sectionIndex}-f${fieldIndex}`}
                      value={typeof drafts[field.key] === "string" ? drafts[field.key] : ""}
                      isReplacing={replacing[field.key] === true}
                      busy={pending}
                      disabled={disabled}
                      onChange={(value) => handleChange(field.key, value)}
                      onToggleReplace={() => handleToggleReplace(field.key)}
                    />
                  ))}
                </div>
              </div>
            );
          })}

          {error ? (
            <p role="alert" data-slot="workspace-credentials-error" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            {/* `sm:pt-2.5` centres the hint on the 36px button; the status line sits right under it. */}
            <div className="flex min-w-0 flex-col gap-1 sm:pt-2.5">
              <p id={hintId} className="text-xs text-muted-foreground">
                Los campos en blanco no se modifican.
              </p>
              {/* Always mounted so screen readers announce changes; the height is reserved to avoid layout shift. */}
              <div role="status" data-slot="workspace-credentials-status" className="min-h-5 text-sm text-success">
                {pending ? <span className="sr-only">Guardando credenciales…</span> : null}
                {!pending && !error && savedCount !== null ? <span>{savedMessage}</span> : null}
              </div>
            </div>
            {/* aria-disabled (not disabled) keeps keyboard focus on the button while it saves and after it clears. */}
            <Button
              type="submit"
              size="lg"
              disabled={disabled}
              aria-disabled={!canSave || undefined}
              aria-describedby={hintId}
              className={cn("w-full sm:w-auto", !canSave && "pointer-events-none opacity-60")}
            >
              {pending ? <LoaderCircle data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
              {pending ? "Guardando…" : changeCount > 0 ? `Guardar (${changeCount})` : "Guardar"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
