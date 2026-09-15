"use client";

import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ScriptDocument, ScriptImage } from "@/lib/scripts";

function scriptImageUrl(storagePath: string) {
  return `/api/scripts/assets/${storagePath.split("/").map(encodeURIComponent).join("/")}`;
}

export function ScriptBlockEditor({
  scriptId,
  value,
  onChange,
  allowImageUploads = true,
}: {
  scriptId: string;
  value: ScriptDocument;
  onChange: (document: ScriptDocument) => void;
  allowImageUploads?: boolean;
}) {
  const block = value.blocks[0];
  const imageInputRef = useRef<HTMLInputElement>(null);
  const documentRef = useRef(value);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    documentRef.current = value;
  }, [value]);

  const uploadImage = async (image: File) => {
    setUploading(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      formData.set("image", image);
      const response = await fetch(`/api/scripts/${scriptId}/images`, { method: "POST", body: formData });
      const payload = await response.json() as { image?: ScriptImage; error?: string };
      if (!response.ok || !payload.image) throw new Error(payload.error ?? "No se pudo cargar la imagen.");
      onChange({ ...documentRef.current, images: [...documentRef.current.images, payload.image] });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "No se pudo cargar la imagen.");
    } finally {
      setUploading(false);
    }
  };

  const removeImage = async (image: ScriptImage) => {
    const response = await fetch(`/api/scripts/${scriptId}/images?path=${encodeURIComponent(image.storagePath)}`, { method: "DELETE" });
    if (!response.ok) {
      setUploadError("No se pudo eliminar la imagen.");
      return;
    }
    onChange({ ...documentRef.current, images: documentRef.current.images.filter((item) => item.id !== image.id) });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-xl bg-background">
      {allowImageUploads ? (
        <div className="mb-3 flex items-center gap-3">
          <input ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(event) => { const image = event.target.files?.[0]; event.target.value = ""; if (image) void uploadImage(image); }} className="sr-only" />
          <Button type="button" variant="outline" size="sm" onClick={() => imageInputRef.current?.click()} disabled={uploading}>
            {uploading ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <ImagePlus data-icon="inline-start" />}
            {uploading ? "Cargando..." : "Agregar imagen"}
          </Button>
          <span className="text-xs text-muted-foreground">JPG, PNG, WebP o GIF hasta 8 MB. Tambien podes pegar una imagen con Ctrl+V.</span>
        </div>
      ) : null}
      <textarea
        value={block.content}
        onChange={(event) => onChange({ ...value, blocks: [{ ...block, content: event.target.value }] })}
        onPaste={(event) => {
          if (!allowImageUploads) return;
          const image = Array.from(event.clipboardData.files).find((file) => file.type.startsWith("image/"))
            ?? Array.from(event.clipboardData.items)
              .find((item) => item.type.startsWith("image/"))
              ?.getAsFile();
          if (!image) return;
          event.preventDefault();
          void uploadImage(image);
        }}
        placeholder="Escribí el guion, los hooks, el desarrollo y el cierre..."
        className="min-h-[420px] w-full flex-1 resize-y border-0 bg-transparent px-0 py-3 text-[15px] leading-7 text-foreground outline-none placeholder:text-muted-foreground focus-visible:!outline-none focus-visible:!shadow-none"
        aria-label="Contenido del guion"
      />
      {uploadError ? <p role="alert" className="mt-2 text-sm text-destructive">{uploadError}</p> : null}
      {value.images.length ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {value.images.map((image) => (
            <div key={image.id} className="relative overflow-hidden rounded-lg border border-line bg-surface-elevated">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={scriptImageUrl(image.storagePath)} alt={image.alt} className="max-h-[28rem] w-full object-contain" />
              <Button type="button" variant="secondary" size="icon-xs" onClick={() => void removeImage(image)} className="absolute right-2 top-2" aria-label={`Eliminar ${image.alt}`}>
                <X />
              </Button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
