"use client";

import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ScriptMarkdownPreview } from "@/components/scripts/script-markdown-preview";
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
  disabled = false,
  onAttachmentWriteStart,
  onAttachmentWriteEnd,
}: {
  scriptId: string;
  value: ScriptDocument;
  onChange: (document: ScriptDocument) => void;
  allowImageUploads?: boolean;
  disabled?: boolean;
  onAttachmentWriteStart?: () => boolean;
  onAttachmentWriteEnd?: () => void;
}) {
  const block = value.blocks[0];
  const imageInputRef = useRef<HTMLInputElement>(null);
  const documentRef = useRef(value);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(() => !block.content.trim());
  const attachmentWriteRef = useRef(false);

  useEffect(() => {
    documentRef.current = value;
  }, [value]);

  const uploadImage = async (image: File) => {
    if (disabled || attachmentWriteRef.current || onAttachmentWriteStart?.() === false) return;
    attachmentWriteRef.current = true;
    setUploading(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      formData.set("image", image);
      const response = await fetch(`/api/scripts/${scriptId}/images`, { method: "POST", body: formData });
      const payload = await response.json() as { image?: ScriptImage; error?: string };
      if (!response.ok || !payload.image) throw new Error(payload.error ?? "No se pudo cargar la imagen.");
      const next = { ...documentRef.current, images: [...documentRef.current.images, payload.image] };
      documentRef.current = next;
      onChange(next);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "No se pudo cargar la imagen.");
    } finally {
      setUploading(false);
      attachmentWriteRef.current = false;
      onAttachmentWriteEnd?.();
    }
  };

  const removeImage = async (image: ScriptImage) => {
    if (disabled || attachmentWriteRef.current || onAttachmentWriteStart?.() === false) return;
    attachmentWriteRef.current = true;
    setUploading(true);
    setUploadError(null);
    try {
      const response = await fetch(`/api/scripts/${scriptId}/images?path=${encodeURIComponent(image.storagePath)}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      const next = { ...documentRef.current, images: documentRef.current.images.filter((item) => item.id !== image.id) };
      documentRef.current = next;
      onChange(next);
    } catch {
      setUploadError("No se pudo eliminar la imagen.");
    } finally {
      setUploading(false);
      attachmentWriteRef.current = false;
      onAttachmentWriteEnd?.();
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-xl bg-background">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => setEditing((current) => !current)}>
          {editing ? "Vista previa" : "Editar Markdown"}
        </Button>
      {allowImageUploads ? (
        <>
          <input ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(event) => { const image = event.target.files?.[0]; event.target.value = ""; if (image) void uploadImage(image); }} className="sr-only" />
          <Button type="button" variant="outline" size="sm" onClick={() => imageInputRef.current?.click()} disabled={uploading || disabled}>
            {uploading ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <ImagePlus data-icon="inline-start" />}
            {uploading ? "Cargando..." : "Agregar imagen"}
          </Button>
          <span className="text-xs text-muted-foreground">JPG, PNG, WebP o GIF hasta 8 MB. En edición también podés pegar una imagen con Ctrl+V.</span>
        </>
      ) : null}
      </div>
      {editing ? <textarea
        value={block.content}
        disabled={disabled}
        onChange={(event) => {
          const current = documentRef.current;
          const next = { ...current, blocks: [{ ...current.blocks[0], content: event.target.value }] };
          documentRef.current = next;
          onChange(next);
        }}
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
        className="min-h-[420px] w-full flex-1 resize-y rounded-md border-0 bg-transparent px-0 py-3 text-[15px] leading-7 text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        aria-label="Contenido del guion"
      /> : (
        <ScriptMarkdownPreview
          content={block.content}
          className="min-h-[420px] min-w-0 flex-1 break-words py-3 text-[15px] leading-7 text-foreground [&_h1]:mb-4 [&_h1]:mt-6 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:mb-3 [&_h2]:mt-6 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mb-2 [&_h3]:mt-5 [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:font-semibold [&_h5]:font-semibold [&_h6]:font-semibold [&_p]:my-3 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_a]:underline [&_a]:underline-offset-4 [&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-line-strong [&_blockquote]:pl-4 [&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-surface-elevated [&_pre]:p-3 [&_code]:text-sm [&_hr]:my-5 [&_hr]:border-line [&>*:first-child]:mt-0"
        />
      )}
      {uploadError ? <p role="alert" className="mt-2 text-sm text-destructive">{uploadError}</p> : null}
      {value.images.length ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {value.images.map((image) => (
            <div key={image.id} className="relative overflow-hidden rounded-lg border border-line bg-surface-elevated">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={scriptImageUrl(image.storagePath)} alt={image.alt} className="max-h-[28rem] w-full object-contain" />
              <Button type="button" variant="secondary" size="icon-xs" disabled={uploading || disabled} onClick={() => void removeImage(image)} className="absolute right-2 top-2" aria-label={`Eliminar ${image.alt}`}>
                <X />
              </Button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
