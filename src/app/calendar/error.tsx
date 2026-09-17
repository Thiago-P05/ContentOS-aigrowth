"use client";

import { DataRouteErrorFallback } from "@/components/data-route-error-fallback";

export default function CalendarError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <DataRouteErrorFallback
      title="No se pudo cargar el calendario"
      reset={reset}
      homeHref="/calendar"
      homeLabel="Ir a Calendario"
    />
  );
}
