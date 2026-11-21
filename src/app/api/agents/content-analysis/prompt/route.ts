import { z } from "zod";
import { NextResponse } from "next/server";
import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { SecurityError } from "@/lib/security-error";
import {
  ContentAnalysisPromptStorageUnavailable,
  getContentAnalysisPrompt,
  setContentAnalysisPrompt,
} from "@/lib/supabase/content-analysis-prompt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PROMPT_LENGTH = 4000;
const promptSchema = z.strictObject({
  prompt: z.string().trim().min(1).max(MAX_PROMPT_LENGTH)
    .refine((text) => !text.includes("\0") && text.isWellFormed()).nullable(),
});
const responseHeaders = { "Cache-Control": "private, no-store" };

function errorResponse(error: unknown, fallback: string) {
  logRouteError("api-content-analysis-prompt", error);
  if (error instanceof ContentAnalysisPromptStorageUnavailable) {
    return NextResponse.json(
      { error: "La configuracion del prompt no esta disponible en Supabase." },
      { status: 503, headers: responseHeaders },
    );
  }
  return NextResponse.json(
    { error: getPublicErrorMessage(error, fallback) },
    { status: getErrorStatus(error), headers: responseHeaders },
  );
}

export async function GET(request: Request) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "content-analysis-prompt",
      rateLimit: { limit: 60, windowSeconds: 300 },
    });
    return NextResponse.json(await getContentAnalysisPrompt(), { headers: responseHeaders });
  } catch (error) {
    return errorResponse(error, "No se pudo leer el prompt de analisis.");
  }
}

export async function PATCH(request: Request) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "content-analysis-prompt",
      rateLimit: { limit: 20, windowSeconds: 300 },
    });
    const parsed = promptSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) {
      throw new SecurityError(400, `El prompt debe ser texto valido de 1 a ${MAX_PROMPT_LENGTH} caracteres o null.`);
    }
    return NextResponse.json(await setContentAnalysisPrompt(parsed.data.prompt), { headers: responseHeaders });
  } catch (error) {
    return errorResponse(error, "No se pudo guardar el prompt de analisis.");
  }
}
