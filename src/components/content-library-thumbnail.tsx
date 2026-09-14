"use client";

import { useState } from "react";

type ContentLibraryThumbnailProps = {
  sources: string[];
  title: string;
};

export function ContentLibraryThumbnail({ sources, title }: ContentLibraryThumbnailProps) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const source = sources[sourceIndex] ?? null;

  if (!source) {
    return (
      <div className="flex h-full w-full items-center justify-center px-4 text-center text-caption text-muted-foreground">
        Sin preview
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={source}
      alt={title}
      loading="lazy"
      onError={() => setSourceIndex((current) => current + 1)}
      className="h-full w-full object-cover object-center transition-transform duration-200 group-hover:scale-[1.02]"
    />
  );
}
