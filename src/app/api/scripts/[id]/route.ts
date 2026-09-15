import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteContentScript, getActivePlatformConnections, getContentScript, updateContentScript } from "@/lib/supabase/repository";
import { scriptInputSchema } from "@/lib/scripts-schema";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { SecurityError } from "@/lib/security-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteProps = { params: Promise<{ id: string }> };

async function getValidatedId(params: RouteProps["params"]) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    throw new SecurityError(400, "Guion invalido.");
  }
  return id;
}

async function validateTargetConnections(targetConnectionIds: string[] | undefined) {
  if (!targetConnectionIds?.length) return [];
  const connections = await getActivePlatformConnections();
  const selected = connections.filter((connection) => targetConnectionIds.includes(connection.id));
  if (selected.length !== targetConnectionIds.length) {
    throw new SecurityError(400, "Una o mas cuentas seleccionadas no estan disponibles.");
  }
  return selected;
}

export async function GET(request: Request, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "scripts-detail",
      rateLimit: { limit: 120, windowSeconds: 60 },
      requireOrigin: false,
    });
    const script = await getContentScript(await getValidatedId(params));
    if (!script) throw new SecurityError(404, "Guion no encontrado.");
    return NextResponse.json(script);
  } catch (error) {
    logRouteError("api-scripts-detail", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo obtener el guion.") },
      { status: getErrorStatus(error) },
    );
  }
}

export async function PATCH(request: Request, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "scripts-write",
      rateLimit: { limit: 80, windowSeconds: 60 },
    });
    const parsed = scriptInputSchema.safeParse(await request.json());
    if (!parsed.success || Object.keys(parsed.data).length === 0) {
      throw new SecurityError(400, "Los cambios del guion no son validos.");
    }
    const selectedConnections = await validateTargetConnections(parsed.data.targetConnectionIds);
    const script = await updateContentScript(await getValidatedId(params), {
      ...parsed.data,
      ...(parsed.data.targetConnectionIds !== undefined
        ? { targetPlatforms: [...new Set([...(parsed.data.targetPlatforms ?? []), ...selectedConnections.map((connection) => connection.platform)])] }
        : {}),
    });
    if (!script) throw new SecurityError(404, "Guion no encontrado.");
    return NextResponse.json(script);
  } catch (error) {
    logRouteError("api-scripts-update", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo guardar el guion.") },
      { status: getErrorStatus(error) },
    );
  }
}

export async function DELETE(request: Request, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "scripts-write",
      rateLimit: { limit: 30, windowSeconds: 60 },
    });
    const scriptId = await getValidatedId(params);
    const script = await getContentScript(scriptId);
    if (!script) {
      throw new SecurityError(404, "Guion no encontrado.");
    }
    if (!(await deleteContentScript(scriptId))) {
      throw new SecurityError(404, "Guion no encontrado.");
    }

    const storagePaths = script.document.images.map((image) => image.storagePath);
    if (storagePaths.length > 0) {
      const { error } = await getSupabaseAdmin().storage.from("script-assets").remove(storagePaths);
      if (error) {
        console.warn(`No se pudieron eliminar ${storagePaths.length} assets del guion ${scriptId}.`, error);
      }
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    logRouteError("api-scripts-delete", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo eliminar el guion.") },
      { status: getErrorStatus(error) },
    );
  }
}
