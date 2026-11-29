import { Play } from "lucide-react";

export function VideoSlot({ videoId }: { videoId: string | null }) {
  if (!videoId) {
    return (
      <div
        data-slot="video-empty"
        className="flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line-strong bg-surface px-4 text-center"
      >
        <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-full border border-line-strong text-muted-foreground sm:size-14">
          <Play className="ml-0.5 size-4 sm:size-5" />
        </span>
        <p className="ds-label text-foreground">Video todavía no configurado</p>
      </div>
    );
  }

  return (
    <figure data-slot="video">
      <div className="aspect-video w-full overflow-hidden rounded-xl border border-line bg-surface">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${videoId}`}
          title="Video de presentación de ContentOS"
          className="size-full border-0"
          loading="lazy"
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      <figcaption className="mt-2 text-body text-muted-foreground">
        ¿No carga el reproductor?{" "}
        <a
          href={`https://www.youtube.com/watch?v=${videoId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-foreground underline underline-offset-4"
        >
          Ver en YouTube<span className="sr-only"> (se abre en una pestaña nueva)</span>
        </a>
      </figcaption>
    </figure>
  );
}
