"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";

const COPY = {
  service: {
    title: "No pudimos cargar tus espacios de trabajo",
    description: "Hubo un problema al consultar tus datos. Probá de nuevo en unos segundos.",
  },
  session: {
    title: "No pudimos verificar tu sesión",
    description: "Reintentá, o cerrá sesión y volvé a entrar.",
  },
} as const;

/**
 * Bounded fallback for `/workspaces` when the server could not load the page
 * (service down, or the session could not be verified). It retries with
 * `router.refresh()` and always offers the way out, instead of redirecting
 * to `/login`, which the proxy would bounce straight back here.
 */
export function WorkspacesUnavailable({ reason }: { reason: keyof typeof COPY }) {
  const router = useRouter();
  const [isRetrying, startTransition] = useTransition();
  const copy = COPY[reason];

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 text-foreground">
      <div className="flex w-full max-w-sm flex-col gap-4">
        <header className="flex flex-col gap-1.5">
          <h1 className="text-xl font-semibold">{copy.title}</h1>
          <p className="text-sm text-muted-foreground">{copy.description}</p>
        </header>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="lg"
            aria-disabled={isRetrying || undefined}
            className={isRetrying ? "pointer-events-none opacity-60" : undefined}
            onClick={() => {
              if (!isRetrying) startTransition(() => router.refresh());
            }}
          >
            {isRetrying ? <LoaderCircle data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
            {isRetrying ? "Reintentando…" : "Reintentar"}
          </Button>
          <form action="/api/auth/logout" method="post">
            <Button type="submit" variant="outline" size="lg">Salir</Button>
          </form>
        </div>
        <p role="status" className="sr-only">{isRetrying ? "Reintentando…" : ""}</p>
      </div>
    </main>
  );
}
