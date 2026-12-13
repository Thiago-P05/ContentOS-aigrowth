import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { runManualContentAnalysis } from "@/lib/manual-content-analysis";
import { SecurityError } from "@/lib/security-error";
import { getContentDetail } from "@/lib/supabase/repository";
import { NextResponse } from "next/server";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type RouteProps = {
  params: Promise<{
    id: string;
  }>;
};

export async function POST(request: Request, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "manual-content-analysis",
      rateLimit: { limit: 8, windowSeconds: 300 },
    });

    const { id } = await params;
    if (!z.uuid().safeParse(id).success) {
      throw new SecurityError(400, "Contenido invalido.");
    }

    const detail = await getContentDetail(id);
    if (!detail) {
      throw new SecurityError(404, "Contenido no encontrado.");
    }

    if (detail.item.analysisStatus === "ready" || detail.item.analysisStatus === "fallback") {
      throw new SecurityError(409, "Este contenido ya tiene un analisis listo.");
    }

    const result = await runManualContentAnalysis(detail.item);
    if (!result.claimed) {
      throw new SecurityError(409, "Este contenido ya se está analizando.");
    }

    // The response never echoes provider errors; the persisted state and the
    // analysis card surface the detailed (sanitized) error instead.
    const analysis = {
      attempted: result.analysis.attempted,
      outcome: result.analysis.outcome,
    };

    if (result.analysis.outcome === "failed") {
      return NextResponse.json(
        { error: "No se pudo analizar el contenido.", analysis },
        { status: 502 },
      );
    }

    if (result.analysis.outcome === "skipped") {
      return NextResponse.json(
        { error: "El análisis ya está en proceso.", analysis },
        { status: 409 },
      );
    }

    return NextResponse.json({ analysis });
  } catch (error) {
    logRouteError("api-manual-content-analysis", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo analizar el contenido.") },
      { status: getErrorStatus(error) },
    );
  }
}
