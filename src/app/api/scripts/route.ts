import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createContentScript, getActivePlatformConnections, listContentScripts } from "@/lib/supabase/repository";
import { fetchScriptVersions } from "@/lib/supabase/queries";
import { scriptInputSchema } from "@/lib/scripts-schema";
import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { SecurityError } from "@/lib/security-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function validateTargets(input: z.infer<typeof scriptInputSchema>) {
  if (!input.targetConnectionIds?.length) {
    return input;
  }

  const connections = await getActivePlatformConnections();
  const selected = connections.filter((connection) => input.targetConnectionIds?.includes(connection.id));
  if (selected.length !== input.targetConnectionIds.length) {
    throw new SecurityError(400, "Una o mas cuentas seleccionadas no estan disponibles.");
  }

  return {
    ...input,
    targetPlatforms: [...new Set([...(input.targetPlatforms ?? []), ...selected.map((connection) => connection.platform)])],
  };
}

export async function GET(request: Request) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "scripts-list",
      rateLimit: { limit: 120, windowSeconds: 60 },
      requireOrigin: false,
    });
    const versionsOnly = new URL(request.url).searchParams.get("versions") === "1";
    return NextResponse.json(versionsOnly ? await fetchScriptVersions() : await listContentScripts(), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    logRouteError("api-scripts-list", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudieron listar los guiones.") },
      { status: getErrorStatus(error), headers: { "Cache-Control": "private, no-store" } },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "scripts-write",
      rateLimit: { limit: 40, windowSeconds: 60 },
    });
    const parsed = scriptInputSchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new SecurityError(400, "Los datos del guion no son validos.");
    }
    const script = await createContentScript(await validateTargets(parsed.data));
    return NextResponse.json(script, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    logRouteError("api-scripts-create", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo crear el guion.") },
      { status: getErrorStatus(error), headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
