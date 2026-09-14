import { NextResponse } from "next/server";
import { z } from "zod";
import { replaceContentItemScriptAssociation } from "@/lib/supabase/repository";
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

const associationSchema = z.object({
  scriptId: z.uuid().nullable(),
  expectedCurrentScriptId: z.uuid().nullable(),
});

async function getValidatedContentItemId(params: RouteProps["params"]) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    throw new SecurityError(400, "Pieza publicada inválida.");
  }
  return id;
}

export async function PUT(request: Request, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "content-script-association-write",
      rateLimit: { limit: 40, windowSeconds: 60 },
    });
    const parsed = associationSchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new SecurityError(400, "La asociación de guion no es válida.");
    }

    const scripts = await replaceContentItemScriptAssociation({
      contentItemId: await getValidatedContentItemId(params),
      ...parsed.data,
    });
    return NextResponse.json({ scripts });
  } catch (error) {
    logRouteError("api-content-script-association", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo guardar el guion asociado.") },
      { status: getErrorStatus(error) },
    );
  }
}
