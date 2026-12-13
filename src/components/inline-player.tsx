"use client";

import { useState } from "react";
import { Play, X } from "lucide-react";
import type { Playback } from "@/lib/video-player";

export function InlinePlayer({ source, title, autoplay = false }: { source: Playback; title: string; autoplay?: boolean }) {
  return source.kind === "embed" ? (
    <iframe src={source.url} title={title} className="size-full border-0 bg-black"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin" />
  ) : (
    <video src={source.url} aria-label={title} controls playsInline autoPlay={autoplay}
      className="size-full bg-black object-contain" />
  );
}

// Only mount an external player on demand, not once per card on every page load.
export function LibraryPlayButton({ source, title }: { source: Playback; title: string }) {
  const [playing, setPlaying] = useState(false);
  return playing ? (
    <div className="absolute inset-0 z-10 bg-black">
      <InlinePlayer source={source} title={title} autoplay />
      <button type="button" aria-label="Cerrar reproductor" onClick={() => setPlaying(false)}
        className="absolute right-2 top-2 rounded-full bg-black/80 p-2 text-white">
        <X className="size-4" />
      </button>
    </div>
  ) : (
    <button type="button" aria-label={`Reproducir ${title}`} onClick={() => setPlaying(true)}
      className="absolute left-1/2 top-1/2 grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/40 bg-black/70 text-white shadow-md hover:bg-black/90">
      <Play aria-hidden className="ml-0.5 size-5 fill-current" />
    </button>
  );
}
