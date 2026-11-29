"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { getWorkspaceInitials, isSafeLogoUrl } from "./workspace-model";

const SIZE_CLASS = {
  xs: "size-5 text-micro",
  sm: "size-6 text-label",
  md: "size-8 text-body-sm",
  lg: "size-16 text-xl",
} as const;

export type WorkspaceLogoSize = keyof typeof SIZE_CLASS;

export type WorkspaceLogoProps = {
  /** Used for the initials fallback. The logo itself is decorative (`alt=""`). */
  name: string;
  /** Rendered only when it is a safe URL; otherwise the initials are shown. */
  logoUrl?: string | null;
  size?: WorkspaceLogoSize;
  /** Accept `blob:` URLs. Only for local previews created by the uploader. */
  allowBlobUrl?: boolean;
  className?: string;
};

function LogoVisual({ src, initials }: { src: string | null; initials: string }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return <span aria-hidden="true">{initials}</span>;
  }

  return (
    // The logo URL is user-provided and often remote or authenticated, so next/image would need per-host config.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={(image) => {
        // An error fired before hydration is never seen by onError: catch it here.
        if (image && image.complete && image.naturalWidth === 0) setFailed(true);
      }}
      src={src}
      alt=""
      draggable={false}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="size-full object-cover"
    />
  );
}

/**
 * Square workspace avatar: the logo when a safe URL is supplied and loads,
 * neutral initials otherwise. Purely presentational and decorative.
 */
export function WorkspaceLogo({ name, logoUrl, size = "md", allowBlobUrl = false, className }: WorkspaceLogoProps) {
  const src = isSafeLogoUrl(logoUrl, { allowBlob: allowBlobUrl }) ? (logoUrl as string).trim() : null;

  return (
    <span
      data-slot="workspace-logo"
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-elevated font-semibold text-foreground ring-1 ring-inset ring-border select-none",
        SIZE_CLASS[size],
        className,
      )}
    >
      {/* key: a new URL gets a fresh "failed" state. */}
      <LogoVisual key={src ?? "initials"} src={src} initials={getWorkspaceInitials(name)} />
    </span>
  );
}
