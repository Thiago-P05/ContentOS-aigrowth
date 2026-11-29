import { LoaderCircle } from "lucide-react";

export default function WorkspacesLoading() {
  return (
    <main aria-busy="true" className="flex min-h-dvh items-center justify-center bg-background text-foreground">
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
        Cargando tus espacios de trabajo…
      </p>
    </main>
  );
}
