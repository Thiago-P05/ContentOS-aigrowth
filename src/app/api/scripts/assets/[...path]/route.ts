import { NextRequest, NextResponse } from "next/server";
import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { SecurityError } from "@/lib/security-error";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteProps = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "script-images-read",
      rateLimit: { limit: 240, windowSeconds: 60 },
      requireOrigin: false,
    });
    const storagePath = (await params).path.join("/");
    if (!/^scripts\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|gif)$/.test(storagePath)) {
      throw new SecurityError(400, "Imagen invalida.");
    }
    const { data, error } = await getSupabaseAdmin().storage.from("script-assets").download(storagePath);
    if (error || !data) {
      throw new SecurityError(404, "Imagen no encontrada.");
    }

    return new NextResponse(data, {
      headers: {
        "Cache-Control": "private, max-age=3600",
        "Content-Type": data.type || "application/octet-stream",
      },
    });
  } catch (error) {
    logRouteError("api-script-images-read", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo cargar la imagen.") },
      { status: getErrorStatus(error) },
    );
  }
}
