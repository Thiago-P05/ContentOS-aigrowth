import { getContentDetail, updateContentItemFormat } from "@/lib/supabase/repository";
import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { NextResponse } from "next/server";
import { z } from "zod";
import { SecurityError } from "@/lib/security-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteProps = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(request: Request, { params }: RouteProps) {
  const { id } = await params;

  try {
    await enforceApiRouteSecurity(request, {
      bucket: "content-detail",
      rateLimit: { limit: 120, windowSeconds: 60 },
      requireOrigin: false,
    });

    const payload = await getContentDetail(id);

    if (!payload) {
      return NextResponse.json({ error: "Contenido no encontrado." }, { status: 404 });
    }

    return NextResponse.json(payload);
  } catch (error) {
    logRouteError("api-content-detail", error);
    return NextResponse.json(
      {
        error: getPublicErrorMessage(error, "No se pudo obtener el detalle."),
      },
      { status: getErrorStatus(error) },
    );
  }
}

export async function PATCH(request: Request, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "content-format",
      rateLimit: { limit: 40, windowSeconds: 60 },
    });
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) {
      throw new SecurityError(400, "Contenido invalido.");
    }
    const parsed = z.object({ contentFormat: z.string().max(100).nullable() }).safeParse(await request.json());
    if (!parsed.success) {
      throw new SecurityError(400, "Formato invalido.");
    }
    const item = await updateContentItemFormat(id, parsed.data.contentFormat);
    if (!item) {
      throw new SecurityError(404, "Contenido no encontrado.");
    }
    return NextResponse.json({ contentFormat: item.contentFormat });
  } catch (error) {
    logRouteError("api-content-format", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo guardar el formato.") },
      { status: getErrorStatus(error) },
    );
  }
}
