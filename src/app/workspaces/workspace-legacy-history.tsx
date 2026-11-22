import { CalendarDays, FileText, FolderKanban, LayoutDashboard, Link2, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  LEGACY_ACCOUNTS_HREF,
  LEGACY_DESTINATIONS,
  LEGACY_HEADING_ID,
  LEGACY_SECONDARY_DESTINATIONS,
  type LegacyDestinationId,
} from "./legacy-history-model";

const ICONS: Record<LegacyDestinationId, LucideIcon> = {
  dashboard: LayoutDashboard,
  content: FolderKanban,
  scripts: FileText,
  calendar: CalendarDays,
  accounts: Link2,
};

const TEXT_LINK = "font-medium text-foreground underline underline-offset-4 outline-none focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/30";

/**
 * Access to the history that already existed (dashboard, library, scripts, calendar, previous accounts)
 * for the workspace that the server linked to it. The caller renders it ONLY for that workspace: it
 * does not decide anything itself. The name is rendered as a React text child, so it is escaped.
 *
 * Plain anchors on purpose: those pages render the legacy shell and are guarded on their own, so this
 * is a full navigation, never a prefetch from a screen that does not need them.
 */
export function WorkspaceLegacyHistory({ workspaceName }: { workspaceName: string }) {
  return (
    <section
      aria-labelledby={LEGACY_HEADING_ID}
      data-slot="legacy-history"
      className="flex flex-col gap-4 rounded-lg border border-border p-4"
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 id={LEGACY_HEADING_ID} className="min-w-0 text-base font-semibold break-words">
            Historial de {workspaceName}
          </h2>
          <Badge variant="secondary">Datos existentes</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          Este espacio de trabajo usa el mismo historial que ya tenías. No copiamos ni movimos datos, y no hace falta volver a conectar tus cuentas.
        </p>
      </div>

      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {LEGACY_DESTINATIONS.map((destination) => {
          const Icon = ICONS[destination.id];
          return (
            <li key={destination.id} className={destination.id === "accounts" ? "sm:col-span-2" : undefined}>
              <Button asChild variant="outline" size="lg" className="h-11 w-full justify-start sm:h-9">
                <a href={destination.href} data-slot="legacy-link" data-destination={destination.id}>
                  <Icon data-icon="inline-start" aria-hidden="true" />
                  {destination.label}
                </a>
              </Button>
            </li>
          );
        })}
      </ul>

      <p data-slot="legacy-secondary" className="text-sm text-muted-foreground">
        También podés abrir{" "}
        {LEGACY_SECONDARY_DESTINATIONS.map((destination, index) => (
          <span key={destination.href}>
            {index > 0 ? " y " : null}
            <a href={destination.href} className={TEXT_LINK}>
              {destination.label}
            </a>
          </span>
        ))}
        .
      </p>
    </section>
  );
}

/**
 * Sits right above the workspace's own «Cuentas conectadas»: that list only has what is connected from
 * this workspace and may be empty. It says where the earlier accounts live without presenting them,
 * or their tokens, as if they had moved here.
 */
export function WorkspaceLegacyAccountsNote() {
  return (
    <p data-slot="legacy-accounts-note" className="rounded-md bg-muted px-3 py-2 text-sm">
      Las cuentas que conectaste antes se siguen administrando en{" "}
      <a href={LEGACY_ACCOUNTS_HREF} className={TEXT_LINK}>
        Cuentas anteriores
      </a>
      . La sección de abajo solo muestra las que conectes desde este espacio de trabajo y puede aparecer vacía: no se copiaron cuentas ni credenciales.
    </p>
  );
}
