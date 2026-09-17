"use client";

import { DataRouteErrorFallback } from "@/components/data-route-error-fallback";

export default function WorkbenchError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <DataRouteErrorFallback
      title="No se pudo cargar el workbench"
      reset={reset}
      homeHref="/scripts"
      homeLabel="Ir a Guiones"
    />
  );
}
