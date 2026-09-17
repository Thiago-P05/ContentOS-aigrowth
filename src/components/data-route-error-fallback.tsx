"use client";

import Link from "next/link";

export function DataRouteErrorFallback({
  title,
  reset,
  homeHref,
  homeLabel,
}: {
  title: string;
  reset: () => void;
  homeHref: string;
  homeLabel: string;
}) {
  return (
    <div className="space-y-4 py-6" role="alert">
      <h1 className="text-xl font-semibold tracking-[-0.03em] text-foreground">{title}</h1>
      <p className="max-w-xl text-sm leading-6 text-muted-foreground">
        No se pudo cargar esta seccion. Podes reintentar o salir a otra parte de la app.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={reset}
          className="inline-flex h-8 items-center rounded-md bg-foreground px-3 text-sm font-medium text-background transition-[background-color,transform] duration-150 hover:bg-foreground/90 active:scale-[0.96]"
        >
          Reintentar
        </button>
        <Link
          href={homeHref}
          className="inline-flex h-8 items-center rounded-md border border-line px-3 text-sm font-medium text-secondary-foreground transition-colors duration-150 hover:bg-surface-hover"
        >
          {homeLabel}
        </Link>
      </div>
    </div>
  );
}
