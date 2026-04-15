/* eslint-disable @next/next/no-img-element */

import type { ContentPreviewAsset } from "@/lib/content-media";

type ContentPreviewProps = {
  assets: ContentPreviewAsset[];
  title: string;
  variant?: "default" | "portrait";
};

function isVideoAsset(asset: ContentPreviewAsset) {
  const mediaType = asset.mediaType?.toUpperCase() ?? "";
  const mediaUrl = asset.mediaUrl?.toLowerCase() ?? "";

  return (
    mediaType.includes("VIDEO") ||
    mediaUrl.endsWith(".mp4") ||
    mediaUrl.endsWith(".mov") ||
    mediaUrl.includes(".mp4?")
  );
}

function PreviewCard({
  asset,
  alt,
  index,
  expanded = false,
  portrait = false,
}: {
  asset: ContentPreviewAsset;
  alt: string;
  index: number;
  expanded?: boolean;
  portrait?: boolean;
}) {
  const isVideo = isVideoAsset(asset);
  const frameClass = portrait
    ? "mx-auto w-full max-w-[22rem] xl:max-w-[50%]"
    : "w-full";
  const mediaWrapperClass = portrait
    ? "aspect-[9/16] min-h-0 w-full"
    : expanded
      ? "min-h-[32rem]"
      : "min-h-[24rem]";
  const mediaClass = portrait
    ? "h-full w-full"
    : expanded
      ? "max-h-[28rem]"
      : "max-h-[20rem]";

  return (
    <article
      className={`overflow-hidden rounded-[var(--r-md)] border border-line bg-[#0d0d0c] ${frameClass}`}
    >
      <div
        className={`flex items-center justify-center bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.035),transparent_58%)] px-5 py-5 ${mediaWrapperClass}`}
      >
        {isVideo && asset.mediaUrl ? (
          <video
            controls
            muted
            playsInline
            preload="metadata"
            poster={asset.thumbnailUrl ?? undefined}
            className={`mx-auto max-w-full rounded-[var(--r-sm)] object-contain ${mediaClass}`}
          >
            <source src={asset.mediaUrl} />
          </video>
        ) : asset.mediaUrl || asset.thumbnailUrl ? (
          <img
            src={asset.mediaUrl ?? asset.thumbnailUrl ?? ""}
            alt={alt}
            className={`mx-auto max-w-full rounded-[var(--r-sm)] object-contain ${mediaClass}`}
          />
        ) : (
          <div className="px-6 text-center text-[13px] text-muted">
            La plataforma no devolvio una media utilizable para esta lamina.
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-line px-3.5 py-3">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
          {index + 1 < 10 ? `0${index + 1}` : index + 1}
        </span>
        <span className="text-[12px] text-muted">{isVideo ? "Video" : "Imagen"}</span>
      </div>
    </article>
  );
}

export function ContentPreview({
  assets,
  title,
  variant = "default",
}: ContentPreviewProps) {
  if (assets.length === 0) {
    return (
      <div className="rounded-[var(--r-md)] border border-dashed border-line px-6 py-14 text-center text-[13px] text-muted">
        La API de Instagram no devolvio una preview usable para esta pieza.
      </div>
    );
  }

  const isSingleAsset = assets.length === 1;
  const portrait = variant === "portrait" && isSingleAsset;

  return (
    <div className="space-y-3">
      <div className={isSingleAsset ? "grid grid-cols-1" : "grid gap-3 md:grid-cols-2 xl:grid-cols-2"}>
        {assets.map((asset, index) => (
          <PreviewCard
            key={asset.id}
            asset={asset}
            alt={`${title} - vista previa ${index + 1}`}
            index={index}
            expanded={isSingleAsset}
            portrait={portrait}
          />
        ))}
      </div>

      <p className="text-[12px] leading-6 text-muted">
        La preview usa la URL de media o thumbnail disponible en la plataforma. Si una pieza vieja
        no carga, alcanza con volver a sincronizar para refrescarla.
      </p>
    </div>
  );
}
