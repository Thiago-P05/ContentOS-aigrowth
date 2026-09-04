import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { SecurityError } from "@/lib/security-error";
import { getContentScript } from "@/lib/supabase/repository";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const allowedImageTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);
const maxImageSize = 8 * 1024 * 1024;

type RouteProps = { params: Promise<{ id: string }> };

async function getValidatedScriptId(params: RouteProps["params"]) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    throw new SecurityError(400, "Guion invalido.");
  }
  if (!(await getContentScript(id))) {
    throw new SecurityError(404, "Guion no encontrado.");
  }
  return id;
}

function getImagePath(scriptId: string, path: string | null) {
  const pattern = new RegExp(`^scripts/${scriptId}/[0-9a-f-]{36}\\.(jpg|jpeg|png|webp|gif)$`);
  if (!path || !pattern.test(path)) {
    throw new SecurityError(400, "Imagen invalida.");
  }
  return path;
}

export async function POST(request: NextRequest, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "script-images-write",
      rateLimit: { limit: 30, windowSeconds: 300 },
    });
    const scriptId = await getValidatedScriptId(params);
    const image = (await request.formData()).get("image");
    if (!image || typeof image === "string") {
      throw new SecurityError(400, "Selecciona una imagen para cargar.");
    }
    const extension = allowedImageTypes.get(image.type);
    if (!extension || image.size > maxImageSize) {
      throw new SecurityError(400, "La imagen debe ser JPG, PNG, WebP o GIF y pesar hasta 8 MB.");
    }

    const imageId = randomUUID();
    const storagePath = `scripts/${scriptId}/${imageId}.${extension}`;
    const { error } = await getSupabaseAdmin()
      .storage
      .from("script-assets")
      .upload(storagePath, image, { contentType: image.type, upsert: false, cacheControl: "31536000" });
    if (error) {
      throw new SecurityError(502, "No se pudo cargar la imagen.");
    }

    return NextResponse.json({
      image: {
        id: imageId,
        storagePath,
        alt: image.name.replace(/\.[^.]+$/, "") || "Imagen del guion",
      },
    }, { status: 201 });
  } catch (error) {
    logRouteError("api-script-images-upload", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo cargar la imagen.") },
      { status: getErrorStatus(error) },
    );
  }
}

export async function DELETE(request: NextRequest, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "script-images-write",
      rateLimit: { limit: 30, windowSeconds: 300 },
    });
    const scriptId = await getValidatedScriptId(params);
    const storagePath = getImagePath(scriptId, request.nextUrl.searchParams.get("path"));
    const { error } = await getSupabaseAdmin().storage.from("script-assets").remove([storagePath]);
    if (error) {
      throw new SecurityError(502, "No se pudo eliminar la imagen.");
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    logRouteError("api-script-images-delete", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo eliminar la imagen.") },
      { status: getErrorStatus(error) },
    );
  }
}
