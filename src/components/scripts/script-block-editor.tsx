"use client";

import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { createClipboardProps, createScriptPlugins } from "./script-editor-plugins";
import { docToMarkdown, markdownToDoc } from "./script-markdown-model";
import styles from "./script-wysiwyg-editor.module.css";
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
  onSerializationErrorChange,
}: {
  scriptId: string;
  value: ScriptDocument;
  onChange: (document: ScriptDocument) => void;
  allowImageUploads?: boolean;
  disabled?: boolean;
  onAttachmentWriteStart?: () => boolean;
  onAttachmentWriteEnd?: () => void;
  onSerializationErrorChange?: (failed: boolean) => void;
}) {
  const block = value.blocks[0];
  const imageInputRef = useRef<HTMLInputElement>(null);
  const editorHostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<EditorView | null>(null);
  const documentRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const onErrorRef = useRef(onSerializationErrorChange);
  const imageHandlerRef = useRef<((file: File) => void) | undefined>(undefined);
  const initialRef = useRef({ content: block.content });
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [serializationError, setSerializationError] = useState(false);
  const [ready, setReady] = useState(false);
  const attachmentWriteRef = useRef(false);

  useEffect(() => {
    documentRef.current = value;
  }, [value]);

  useEffect(() => {
    onChangeRef.current = onChange;
    onErrorRef.current = onSerializationErrorChange;
  }, [onChange, onSerializationErrorChange]);

  useEffect(() => {
    const host = editorHostRef.current;
    if (!host) return;
    const source = initialRef.current.content;
    const doc = markdownToDoc(source);
    let originalSnapshot: string | null = null;
    let lastSnapshot: string | null = null;
    let hasBaseline = false;
    let failed = false;
    const state = EditorState.create({
      doc,
      plugins: createScriptPlugins({ placeholder: "Escribí el guion, los hooks, el desarrollo y el cierre..." }),
    });
    const view = new EditorView(host, {
      state,
      attributes: {
        role: "textbox",
        "aria-label": "Contenido del guion",
        "aria-multiline": "true",
        "aria-describedby": "script-editor-help",
      },
      ...createClipboardProps(() => imageHandlerRef.current),
      dispatchTransaction(transaction) {
        const previous = view.state;
        const result = previous.applyTransaction(transaction);
        view.updateState(result.state);
        if (!result.transactions.some((item) => item.docChanged)) return;
        if (!hasBaseline) {
          hasBaseline = true;
          try { originalSnapshot = lastSnapshot = docToMarkdown(previous.doc); } catch { /* Keep the original source until a representable edit. */ }
        }
        try {
          const markdown = docToMarkdown(result.state.doc);
          if (failed) {
            failed = false;
            setSerializationError(false);
            onErrorRef.current?.(false);
          }
          if (markdown === lastSnapshot) return;
          lastSnapshot = markdown;
          const current = documentRef.current;
          const content = originalSnapshot !== null && markdown === originalSnapshot ? source : markdown;
          if (current.blocks[0].content === content) return;
          const next = { ...current, blocks: [{ ...current.blocks[0], content }] };
          documentRef.current = next;
          onChangeRef.current(next);
        } catch {
          if (!failed) {
            failed = true;
            setSerializationError(true);
            onErrorRef.current?.(true);
          }
        }
      },
    });
    editorRef.current = view;
    setReady(true);
    return () => {
      editorRef.current = null;
      view.destroy();
    };
  }, []);

  useEffect(() => {
    editorRef.current?.setProps({
      editable: () => !disabled,
      attributes: {
        role: "textbox",
        "aria-label": "Contenido del guion",
        "aria-multiline": "true",
        "aria-readonly": String(disabled),
        "aria-describedby": serializationError ? "script-editor-help script-editor-error" : "script-editor-help",
      },
    });
  }, [disabled, serializationError, ready]);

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

  useEffect(() => {
    imageHandlerRef.current = allowImageUploads && !disabled ? (file) => { void uploadImage(file); } : undefined;
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-xl bg-background">
      <div className="mb-3 flex flex-wrap items-center gap-3">
      {allowImageUploads ? (
        <>
          <input ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(event) => { const image = event.target.files?.[0]; event.target.value = ""; if (image) void uploadImage(image); }} className="sr-only" />
          <Button type="button" variant="outline" size="sm" onClick={() => imageInputRef.current?.click()} disabled={uploading || disabled}>
            {uploading ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <ImagePlus data-icon="inline-start" />}
            {uploading ? "Cargando..." : "Agregar imagen"}
          </Button>
          <span className="text-xs text-muted-foreground">JPG, PNG, WebP o GIF hasta 8 MB. También podés pegar una imagen.</span>
        </>
      ) : null}
      </div>
      <p id="script-editor-help" className="text-xs leading-5 text-muted-foreground">Escribí # o ## y un espacio para crear un título. Ctrl o ⌘ + B: negrita; + I: cursiva; Shift + Enter: salto de línea. Al pegar se usa el texto o Markdown, sin formato HTML externo.</p>
      {!ready ? <p role="status" className="py-3 text-sm text-muted-foreground">Preparando editor…</p> : null}
      <div ref={editorHostRef} className={styles.root} />
      {serializationError ? <p id="script-editor-error" role="alert" className="mt-2 text-sm text-destructive">No se puede guardar este formato sin perder contenido. Corregí el último cambio o deshacelo con Ctrl o ⌘ + Z. El texto sigue en el editor; no cierres esta pestaña.</p> : null}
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
