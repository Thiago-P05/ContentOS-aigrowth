"use client";

import { DataRouteErrorFallback } from "@/components/data-route-error-fallback";

export default function ContentError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <DataRouteErrorFallback
      title="No se pudo cargar el contenido"
      reset={reset}
      homeHref="/dashboard"
      homeLabel="Ir al dashboard"
    />
  );
}
