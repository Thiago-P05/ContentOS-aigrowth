"use client";

import { ImageOff } from "lucide-react";
import { useCallback, useState } from "react";
import { getPlatformLabel } from "@/lib/platforms";
import type { Platform } from "@/lib/types";

type ContentLibraryThumbnailProps = {
  sources: string[];
  title: string;
  platform: Platform;
};

export function ContentLibraryThumbnail(props: ContentLibraryThumbnailProps) {
  return <ThumbnailAttempt key={JSON.stringify(props.sources)} {...props} />;
}

function ThumbnailAttempt({ sources, title, platform }: ContentLibraryThumbnailProps) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const source = sources[sourceIndex] ?? null;
  const tryNext = useCallback(() => {
    setSourceIndex((current) => current === sourceIndex ? current + 1 : current);
  }, [sourceIndex]);
  const checkLoadedImage = useCallback((image: HTMLImageElement | null) => {
    // The prerendered image can fail before React attaches onError.
    if (image?.complete && image.naturalWidth === 0) {
      tryNext();
    }
  }, [tryNext]);

  if (!source) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-4 text-center text-caption text-muted-foreground">
        <ImageOff aria-hidden="true" className="size-5" />
        <span>Sin preview · {getPlatformLabel(platform)}</span>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={source}
      ref={checkLoadedImage}
      src={source}
      alt={title}
      loading="lazy"
      onError={tryNext}
      className="h-full w-full object-cover object-center transition-transform duration-200 group-hover:scale-[1.02]"
    />
  );
}
