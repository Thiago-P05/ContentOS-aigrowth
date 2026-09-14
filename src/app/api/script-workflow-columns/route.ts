import { NextRequest, NextResponse } from "next/server";
import {
  createScriptWorkflowColumn,
  listScriptWorkflowColumns,
} from "@/lib/supabase/repository";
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

export async function GET(request: NextRequest) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "script-workflow-columns-list",
      rateLimit: { limit: 120, windowSeconds: 60 },
      requireOrigin: false,
    });
    return NextResponse.json(await listScriptWorkflowColumns());
  } catch (error) {
    logRouteError("api-script-workflow-columns-list", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudieron listar las columnas.") },
      { status: getErrorStatus(error) },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "script-workflow-columns-write",
      rateLimit: { limit: 20, windowSeconds: 60 },
    });
    const parsed = scriptWorkflowColumnSchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new SecurityError(400, "El nombre de la columna no es valido.");
    }
    return NextResponse.json(await createScriptWorkflowColumn(parsed.data.name), { status: 201 });
  } catch (error) {
    logRouteError("api-script-workflow-columns-create", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo crear la columna.") },
      { status: getErrorStatus(error) },
    );
  }
}
