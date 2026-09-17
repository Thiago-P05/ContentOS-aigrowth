"use client";

import { DataRouteErrorFallback } from "@/components/data-route-error-fallback";

export default function DashboardError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <DataRouteErrorFallback
      title="No se pudo cargar el dashboard"
      reset={reset}
      homeHref="/content"
      homeLabel="Ir a Biblioteca"
    />
  );
}
