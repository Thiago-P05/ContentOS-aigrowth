import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteContentScript, getActivePlatformConnections, getContentScript, updateContentScript } from "@/lib/supabase/repository";
import { scriptInputSchema } from "@/lib/scripts-schema";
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

type RouteProps = { params: Promise<{ id: string }> };

async function getValidatedId(params: RouteProps["params"]) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    throw new SecurityError(400, "Guion invalido.");
  }
  return id;
}

async function validateTargetConnections(targetConnectionIds: string[] | undefined, existingIds: string[]) {
  if (!targetConnectionIds?.length) return [];
  const connections = await getActivePlatformConnections();
  const selected = connections.filter((connection) => targetConnectionIds.includes(connection.id));
  const activeIds = new Set(selected.map((connection) => connection.id));
  const historicalIds = new Set(existingIds);
  if (targetConnectionIds.some((id) => !activeIds.has(id) && !historicalIds.has(id))) {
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
    return NextResponse.json(script, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    logRouteError("api-scripts-detail", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo obtener el guion.") },
      { status: getErrorStatus(error), headers: { "Cache-Control": "private, no-store" } },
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
    const scriptId = await getValidatedId(params);
    const current = await getContentScript(scriptId);
    if (!current) throw new SecurityError(404, "Guion no encontrado.");
    const expectedUpdatedAt = request.headers.get("X-Script-Version");
    const conflict = "El guion cambió en otra sesión. Copiá tus cambios antes de descartarlos.";
    if (expectedUpdatedAt !== null && expectedUpdatedAt !== current.updatedAt) {
      throw new SecurityError(409, conflict);
    }
    if (expectedUpdatedAt !== null && parsed.data.sourceContentItemId !== undefined) {
      throw new SecurityError(400, "Los vínculos se editan por separado.");
    }
    const selectedConnections = await validateTargetConnections(parsed.data.targetConnectionIds, current.targetConnectionIds);
    const activeIds = new Set(selectedConnections.map((connection) => connection.id));
    // Historical IDs have no platform mapping here, so preserve the saved platforms
    // whenever an inactive historical ID remains selected.
    const retainsInactive = parsed.data.targetConnectionIds?.some((id) => !activeIds.has(id)) ?? false;
    const script = await updateContentScript(scriptId, {
      ...parsed.data,
      ...(expectedUpdatedAt !== null ? { expectedUpdatedAt } : {}),
      ...(parsed.data.targetConnectionIds !== undefined
        ? { targetPlatforms: [...new Set([...(parsed.data.targetPlatforms ?? []), ...(retainsInactive ? current.targetPlatforms : []), ...selectedConnections.map((connection) => connection.platform)])] }
        : {}),
    });
    if (!script && expectedUpdatedAt !== null) throw new SecurityError(409, conflict);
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
