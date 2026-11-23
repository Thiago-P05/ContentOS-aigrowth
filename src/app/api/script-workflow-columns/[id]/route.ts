import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteScriptWorkflowColumn, renameScriptWorkflowColumn } from "@/lib/supabase/repository";
import { scriptWorkflowColumnSchema } from "@/lib/scripts-schema";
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

export async function PATCH(request: Request, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "script-workflow-columns-write",
      rateLimit: { limit: 40, windowSeconds: 60 },
    });
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) {
      throw new SecurityError(400, "Columna invalida.");
    }
    const parsed = scriptWorkflowColumnSchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new SecurityError(400, "El nombre de la columna no es valido.");
    }
    const column = await renameScriptWorkflowColumn(id, parsed.data.name);
    if (!column) {
      throw new SecurityError(404, "Columna no encontrada.");
    }
    return NextResponse.json(column);
  } catch (error) {
    logRouteError("api-script-workflow-columns-rename", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo cambiar el nombre de la columna.") },
      { status: getErrorStatus(error) },
    );
  }
}

export async function DELETE(request: Request, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "script-workflow-columns-write",
      rateLimit: { limit: 40, windowSeconds: 60 },
    });
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) throw new SecurityError(400, "Columna invalida.");
    if (!(await deleteScriptWorkflowColumn(id))) throw new SecurityError(404, "Columna no encontrada.");
    return new Response(null, { status: 204 });
  } catch (error) {
    logRouteError("api-script-workflow-columns-delete", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo eliminar la columna.") },
      { status: getErrorStatus(error) },
    );
  }
}
