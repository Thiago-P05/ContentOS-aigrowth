"use client";

import { useCallback, useState } from "react";

type ContentLibraryThumbnailProps = {
  sources: string[];
  title: string;
};

export function ContentLibraryThumbnail({ sources, title }: ContentLibraryThumbnailProps) {
  return <ThumbnailSources key={JSON.stringify(sources)} sources={sources} title={title} />;
}

function ThumbnailSources({ sources, title }: ContentLibraryThumbnailProps) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const source = sources[sourceIndex] ?? null;
  const advance = useCallback(() => {
    setSourceIndex((current) => current === sourceIndex ? current + 1 : current);
  }, [sourceIndex]);
  const imageRef = useCallback((image: HTMLImageElement | null) => {
    // The browser may have reported an error before React hydrated the SSR image.
    if (image?.complete && image.naturalWidth === 0) advance();
  }, [advance]);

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
      key={source}
      src={source}
      ref={imageRef}
      alt={title}
      loading="lazy"
      onError={advance}
      className="h-full w-full object-cover object-center transition-transform duration-200 group-hover:scale-[1.02]"
    />
  );
}
