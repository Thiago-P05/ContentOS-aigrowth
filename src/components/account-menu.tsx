"use client";

import { useRef, useState } from "react";
import { KeyRound, LogOut, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/workspaces/workspace-menu";
import { AccountAvatar } from "./account-avatar";
import { ChangePasswordDialog } from "./account-password-dialog";
import { AccountProfileDialog } from "./account-profile-dialog";
import { FALLBACK_ACCOUNT_NAME, useAccountProfile } from "./account-profile";

export { AccountAvatar };

type AccountDialog = "profile" | "password";

export type AccountMenuProps = {
  /** `sidebar`: avatar + name filling the footer. `compact`: avatar only, for mobile headers. */
  variant?: "sidebar" | "compact";
  className?: string;
};

/**
 * Account entry point: profile photo and name that open a menu with the user's identity and the
 * explicit actions «Ver perfil», «Cambiar contraseña» and «Salir». Logout stays a POST form; it is
 * never triggered by a GET. The menu keeps working (profile dialog, password and logout) when the
 * profile could not be loaded: the dialog then offers to retry.
 */
export function AccountMenu({ variant = "sidebar", className }: AccountMenuProps) {
  const { status, profile, reload } = useAccountProfile();
  const [dialog, setDialog] = useState<AccountDialog | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const openingDialog = useRef(false);

  const openDialog = (next: AccountDialog) => {
    openingDialog.current = true;
    setDialog(next);
  };
  // Focus goes to the dialog while it opens; when it closes it comes back to the menu trigger.
  const restoreTriggerFocus = (event: Event) => {
    event.preventDefault();
    triggerRef.current?.focus();
  };

  const compact = variant === "compact";
  const name = profile?.name ?? FALLBACK_ACCOUNT_NAME;
  const email = profile?.email ?? null;
  const label = `Cuenta: ${name}`;

  return (
    <>
      {/* modal={false}: the dialogs open right after the menu closes (same handoff as the workspace switcher). */}
      <DropdownMenu
        modal={false}
        onOpenChange={(open) => {
          if (open && status === "error") reload();
        }}
      >
        <DropdownMenuTrigger asChild>
          <button
            ref={triggerRef}
            type="button"
            data-slot="account-menu-trigger"
            data-compact={compact || undefined}
            aria-label={label}
            aria-busy={status === "loading" || undefined}
            title={compact ? name : undefined}
            className={cn(
              "flex min-w-0 items-center rounded-md text-left text-sm transition-colors hover:bg-surface-elevated aria-expanded:bg-surface-elevated",
              compact ? "size-10 shrink-0 justify-center lg:size-8" : "h-9 w-full gap-2 px-2",
              className,
            )}
          >
            <AccountAvatar name={profile ? name : null} avatarUrl={profile?.avatarUrl ?? null} className={compact ? "size-7" : undefined} />
            {compact ? null : (
              <span className="min-w-0 flex-1 truncate text-foreground" title={name}>
                {name}
              </span>
            )}
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align={compact ? "end" : "start"}
          side={compact ? "bottom" : "top"}
          onCloseAutoFocus={(event) => {
            // Focus goes to the dialog while it opens; the dialog hands it back to the trigger when it closes.
            if (openingDialog.current) {
              event.preventDefault();
              openingDialog.current = false;
            }
          }}
        >
          <div className="flex min-w-0 flex-col gap-0.5 px-2 py-1.5">
            <span className="truncate text-sm font-medium text-foreground" title={name}>
              {name}
            </span>
            {email ? (
              <span className="truncate text-xs text-muted-foreground" title={email}>
                {email}
              </span>
            ) : status === "error" ? (
              <span role="status" className="text-xs text-muted-foreground">
                No se pudo cargar tu perfil.
              </span>
            ) : null}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => openDialog("profile")}>
              <UserRound aria-hidden="true" className="text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">Ver perfil</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openDialog("password")}>
              <KeyRound aria-hidden="true" className="text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">Cambiar contraseña</span>
            </DropdownMenuItem>
            <form action="/api/auth/logout" method="post">
              {/* preventDefault keeps the form mounted so the browser's own submit goes through. */}
              <DropdownMenuItem asChild onSelect={(event) => event.preventDefault()}>
                <button type="submit">
                  <LogOut aria-hidden="true" className="text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-left">Salir</span>
                </button>
              </DropdownMenuItem>
            </form>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <AccountProfileDialog
        open={dialog === "profile"}
        onOpenChange={(open) => setDialog(open ? "profile" : null)}
        onCloseAutoFocus={restoreTriggerFocus}
      />
      <ChangePasswordDialog
        open={dialog === "password"}
        onOpenChange={(open) => setDialog(open ? "password" : null)}
        onCloseAutoFocus={restoreTriggerFocus}
      />
    </>
  );
}
