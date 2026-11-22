"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WORKSPACE_NAME_MAX_LENGTH, validateWorkspaceName } from "./workspace-model";

export type WorkspaceOnboardingValues = {
  /** Trimmed, 1–80 characters. */
  name: string;
};

export type WorkspaceOnboardingProps = {
  /**
   * "first": the user's first workspace (h1 «Creá tu espacio de trabajo»). Fills its parent up to
   * `max-w-sm`; center it from the page.
   * "next": creating another workspace (h2 «Nuevo espacio de trabajo»), compact and flat, meant for
   * a dialog or panel. Shows «Cancelar» when `onCancel` is provided.
   */
  mode?: "first" | "next";
  /**
   * Called with a valid name. If it returns a promise, the form shows its loading state until it
   * settles; a rejection shows a generic error unless `errorMessage` is provided.
   */
  onSubmit: (values: WorkspaceOnboardingValues) => void | Promise<void>;
  /** Only used in "next" mode. */
  onCancel?: () => void;
  /** Controlled loading state, for callers that track the request themselves. */
  isSubmitting?: boolean;
  /** Server/request error to show above the actions. Clear it from the caller on the next attempt. */
  errorMessage?: string | null;
  defaultName?: string;
  /** Hide the heading and description, e.g. when a Dialog supplies its own title. */
  hideHeader?: boolean;
  /** Defaults to true in "first" mode, false in "next". */
  autoFocus?: boolean;
  className?: string;
};

const COUNTER_FROM = 60;
const REQUEST_FAILED_MESSAGE = "No pudimos crear el espacio de trabajo. Probá de nuevo.";

const COPY = {
  first: {
    title: "Creá tu espacio de trabajo",
    description: "Elegí un nombre para empezar. Vas a poder crear otros más adelante.",
  },
  next: {
    title: "Nuevo espacio de trabajo",
    description: "Elegí un nombre para el nuevo espacio.",
  },
} as const;

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";
}

export function WorkspaceOnboarding({
  mode = "first",
  onSubmit,
  onCancel,
  isSubmitting = false,
  errorMessage = null,
  defaultName = "",
  hideHeader = false,
  autoFocus,
  className,
}: WorkspaceOnboardingProps) {
  const uid = useId();
  const titleId = `${uid}-title`;
  const inputId = `${uid}-name`;
  const fieldErrorId = `${uid}-name-error`;
  const requestErrorId = `${uid}-request-error`;
  const inputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(defaultName);
  const [attempted, setAttempted] = useState(false);
  const [pendingLocal, setPendingLocal] = useState(false);
  const [rejection, setRejection] = useState<string | null>(null);

  const copy = COPY[mode];
  const pending = isSubmitting || pendingLocal;
  const validation = validateWorkspaceName(name);
  const length = name.trim().length;
  const tooLong = length > WORKSPACE_NAME_MAX_LENGTH;
  // Too-long feedback is immediate (nothing to wait for); "empty" waits for a submit attempt.
  const fieldError = (attempted || tooLong) && !validation.ok ? validation.message : null;
  const requestError = errorMessage ?? rejection;
  const describedBy = [fieldError ? fieldErrorId : null, requestError ? requestErrorId : null].filter(Boolean).join(" ") || undefined;
  const Heading = mode === "first" ? "h1" : "h2";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    setAttempted(true);
    const result = validateWorkspaceName(name);
    if (!result.ok) {
      inputRef.current?.focus();
      return;
    }

    setRejection(null);
    try {
      const outcome = onSubmit({ name: result.name });
      if (isPromiseLike(outcome)) {
        setPendingLocal(true);
        await outcome;
      }
    } catch {
      setRejection(REQUEST_FAILED_MESSAGE);
    } finally {
      setPendingLocal(false);
    }
  }

  return (
    <div
      data-slot="workspace-onboarding"
      data-mode={mode}
      className={cn("flex w-full flex-col gap-6", mode === "first" ? "max-w-sm" : "max-w-md", className)}
    >
      {hideHeader ? null : (
        <header className="flex flex-col gap-1.5">
          <Heading id={titleId} className={cn("font-semibold text-foreground", mode === "first" ? "text-2xl" : "text-lg")}>
            {copy.title}
          </Heading>
          <p className="text-sm text-muted-foreground">{copy.description}</p>
        </header>
      )}

      <form
        noValidate
        onSubmit={handleSubmit}
        aria-busy={pending || undefined}
        {...(hideHeader ? { "aria-label": copy.title } : { "aria-labelledby": titleId })}
        className="flex flex-col gap-3"
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor={inputId}>Nombre del espacio de trabajo</Label>
          <Input
            ref={inputRef}
            id={inputId}
            name="name"
            type="text"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setRejection(null);
            }}
            placeholder="Ej.: Mi marca"
            autoComplete="off"
            autoCapitalize="sentences"
            spellCheck={false}
            autoFocus={autoFocus ?? mode === "first"}
            required
            readOnly={pending}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={describedBy}
            className="h-9"
          />
          {/* Reserved height: the error/counter row appearing must not push the button down. */}
          <div className="flex min-h-5 items-start justify-between gap-3 text-sm">
            <p id={fieldErrorId} aria-live="polite" className="min-w-0 text-destructive">
              {fieldError}
            </p>
            {length >= COUNTER_FROM || tooLong ? (
              <span
                aria-hidden="true"
                className={cn("ml-auto shrink-0 text-xs tabular-nums", tooLong ? "text-destructive" : "text-muted-foreground")}
              >
                {length}/{WORKSPACE_NAME_MAX_LENGTH}
              </span>
            ) : null}
          </div>
        </div>

        {requestError ? (
          <p
            id={requestErrorId}
            role="alert"
            data-slot="workspace-onboarding-error"
            className="rounded-md bg-danger-bg px-3 py-2 text-sm text-destructive"
          >
            {requestError}
          </p>
        ) : null}

        <span role="status" className="sr-only">
          {pending ? "Creando espacio de trabajo…" : ""}
        </span>

        <div className={cn("flex gap-2", mode === "next" ? "justify-end" : "flex-col")}>
          {mode === "next" && onCancel ? (
            <Button type="button" variant="ghost" size="lg" onClick={onCancel} disabled={pending}>
              Cancelar
            </Button>
          ) : null}
          {/* aria-disabled (not disabled) keeps keyboard focus on the button while the request runs. */}
          <Button
            type="submit"
            size="lg"
            aria-disabled={pending || undefined}
            className={cn(pending && "pointer-events-none opacity-60", mode === "first" && "w-full")}
          >
            {pending ? <LoaderCircle data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
            {pending ? "Creando…" : "Crear"}
          </Button>
        </div>
      </form>
    </div>
  );
}
