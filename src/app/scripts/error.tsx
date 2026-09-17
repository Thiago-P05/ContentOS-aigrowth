"use client";

import { DataRouteErrorFallback } from "@/components/data-route-error-fallback";

export default function ScriptsError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <DataRouteErrorFallback
      title="No se pudo cargar guiones"
      reset={reset}
      homeHref="/scripts"
      homeLabel="Ir a Guiones"
    />
  );
}
