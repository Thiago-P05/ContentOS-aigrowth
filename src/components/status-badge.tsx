import { cn } from "@/lib/utils";

const labels: Record<string, string> = {
  active: "Activa",
  disconnected: "Desconectada",
  error: "Error",
  running: "En curso",
  completed: "Completado",
  failed: "Error",
  pending: "Pendiente",
  ready: "Listo",
  fallback: "Fallback",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-[12px]",
        status === "active" && "text-secondary",
        status === "disconnected" && "text-muted",
        status === "error" && "text-danger",
        (status === "ready" || status === "completed") && "text-secondary",
        status === "fallback" && "text-warning",
        status === "pending" && "text-muted",
        status === "failed" && "text-danger",
        status === "running" && "text-foreground",
      )}
    >
      <span
        className={cn(
          "size-[5px] shrink-0 rounded-full",
          status === "active" && "bg-secondary",
          status === "disconnected" && "bg-muted",
          status === "error" && "bg-danger",
          (status === "ready" || status === "completed") && "bg-secondary",
          status === "fallback" && "bg-warning",
          status === "pending" && "bg-muted",
          status === "failed" && "bg-danger",
          status === "running" && "animate-pulse bg-foreground",
        )}
      />
      {labels[status] ?? status}
    </span>
  );
}
