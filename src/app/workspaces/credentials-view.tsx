import { LoaderCircle } from "lucide-react";
import type { Ref } from "react";
import { Button } from "@/components/ui/button";
import {
  WorkspaceCredentialsForm,
  type WorkspaceCredentialsFormProps,
} from "@/components/workspaces/workspace-credentials-form";
import type { CredentialStatus } from "@/lib/workspace-credential-types";
import { CREDENTIALS_HEADING_ID, CREDENTIALS_SECTION_ID, buildCredentialSections } from "./credentials-model";

export type CredentialsPhase = "loading" | "ready" | "error";

export type CredentialsViewProps = {
  workspaceName: string;
  phase: CredentialsPhase;
  /** What the API returned for THIS workspace: flags only, never values. Null until it has loaded. */
  status: CredentialStatus | null;
  /** Why the load failed. Always one of our fixed messages, never server text. */
  error: string | null;
  /** Why the last save failed (same rule). Passed to the form, which keeps what the user typed. */
  saveError: string | null;
  saving: boolean;
  headingRef?: Ref<HTMLHeadingElement>;
  onRetry: () => void;
  onSave: WorkspaceCredentialsFormProps["onSave"];
};

/**
 * Stateless view of a workspace's credentials. It renders exactly what it is given; the container
 * owns fetching, stale-response protection and the save flow. The form is only mounted once a
 * status has been read, so a failed or pending load can never show a made-up «No guardada».
 */
export function CredentialsView({
  workspaceName,
  phase,
  status,
  error,
  saveError,
  saving,
  headingRef,
  onRetry,
  onSave,
}: CredentialsViewProps) {
  return (
    <section
      id={CREDENTIALS_SECTION_ID}
      aria-labelledby={CREDENTIALS_HEADING_ID}
      data-slot="workspace-credentials"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        {/* scroll-mt: when the nav/shortcut brings it to the top of the scroll area it must not touch the header. */}
        <h2 id={CREDENTIALS_HEADING_ID} ref={headingRef} tabIndex={-1} className="scroll-mt-5 text-base font-semibold outline-none">
          Credenciales
        </h2>
        <p className="text-sm text-muted-foreground">Cargá o reemplazá los IDs, secretos y claves de este espacio de trabajo.</p>
      </div>

      {phase === "error" ? (
        <div
          role="alert"
          data-slot="workspace-credentials-load-error"
          className="flex flex-col items-start gap-3 rounded-md bg-danger-bg px-3 py-3 text-sm text-destructive"
        >
          <p>{error ?? "No pudimos cargar las credenciales. Probá de nuevo."}</p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Reintentar
          </Button>
        </div>
      ) : phase === "ready" && status ? (
        <WorkspaceCredentialsForm
          workspaceName={workspaceName}
          sections={buildCredentialSections(status)}
          onSave={onSave}
          isLoading={saving}
          errorMessage={saveError}
          hideHeader
        />
      ) : (
        <p role="status" aria-busy="true" className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
          Cargando credenciales…
        </p>
      )}
    </section>
  );
}
