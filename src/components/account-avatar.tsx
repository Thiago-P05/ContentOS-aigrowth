"use client";

import { Avatar as AvatarPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";
import { accountInitials } from "./account-profile";

/**
 * Profile photo with initials as the fallback (also while the image loads or when it is broken).
 * Shared by the account menu and the profile dialog; the menu re-exports it for existing imports.
 */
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
