"use client";

import { useRef, useState } from "react";
import { Avatar as AvatarPrimitive } from "radix-ui";
import { KeyRound, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/workspaces/workspace-menu";
import { ChangePasswordDialog } from "./account-password-dialog";
import { FALLBACK_ACCOUNT_NAME, accountInitials, useAccountProfile } from "./account-profile";

export function AccountAvatar({
  name,
  avatarUrl,
  className,
}: {
  name: string | null;
  avatarUrl: string | null;
  className?: string;
}) {
  return (
    <AvatarPrimitive.Root
      data-slot="account-avatar"
      className={cn(
        "relative flex size-7 shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-surface-elevated text-[11px] font-medium text-foreground ring-1 ring-foreground/10",
        className,
      )}
    >
      {avatarUrl ? (
        // Rendered straight from the validated HTTPS URL: no proxy, and no Referer sent to the image host.
        <AvatarPrimitive.Image
          src={avatarUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="aspect-square size-full object-cover"
        />
      ) : null}
      <AvatarPrimitive.Fallback aria-hidden="true">{accountInitials(name)}</AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}

export type AccountMenuProps = {
  /** `sidebar`: avatar + name filling the footer. `compact`: avatar only, for mobile headers. */
  variant?: "sidebar" | "compact";
  className?: string;
};

/**
 * Account entry point: profile photo and name that open a menu with the user's identity,
 * «Cambiar contraseña» and «Salir». Logout stays a POST form; it is never triggered by a GET.
 * The menu keeps working (password and logout) when the profile could not be loaded.
 */
export function AccountMenu({ variant = "sidebar", className }: AccountMenuProps) {
  const { status, profile, reload } = useAccountProfile();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const openingDialog = useRef(false);

  const compact = variant === "compact";
  const name = profile?.name ?? FALLBACK_ACCOUNT_NAME;
  const email = profile?.email ?? null;
  const label = `Cuenta: ${name}`;

  return (
    <>
      {/* modal={false}: the password dialog opens right after the menu closes (same handoff as the workspace switcher). */}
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
            <DropdownMenuItem
              onSelect={() => {
                openingDialog.current = true;
                setPasswordOpen(true);
              }}
            >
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

      <ChangePasswordDialog
        open={passwordOpen}
        onOpenChange={setPasswordOpen}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          triggerRef.current?.focus();
        }}
      />
    </>
  );
}
