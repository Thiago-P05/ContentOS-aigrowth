import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { readTabAudio } from "@/lib/tab-audio";
import { isVideoEligibleForTranscript } from "@/lib/content-media";
import { runManualContentTranscription } from "@/lib/manual-content-analysis";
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

function youtubeFailure(diagnostic?: import("@/lib/clients/youtube-captions").CaptionDiagnostic) {
  const messages = {
    connection: "No se pudo validar la conexión del canal.",
    scope: "Falta el permiso de subtítulos; reconectá el canal en Cuentas y aceptá el permiso.",
    list: "Falló la consulta de pistas.",
    download: "Se encontró una pista pero falló su descarga.",
    noTrack: "La API no devolvió pistas utilizables.",
    empty: "La pista descargada no contenía texto SRT utilizable.",
    timeout: "Se agotó el tiempo al consultar los subtítulos.",
  };
  const reason = diagnostic ? messages[diagnostic.stage] : "No se pudieron obtener subtítulos.";
  const code = diagnostic?.status ? ` (HTTP ${diagnostic.status})` : "";
  return `YouTube${code}: ${reason} Sin audio accesible. No se envió nada a OpenRouter.`;
}

export async function POST(request: Request, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "manual-content-transcription",
      rateLimit: { limit: 12, windowSeconds: 300 },
    });

    const { id } = await params;
    if (!z.uuid().safeParse(id).success) {
      throw new SecurityError(400, "Contenido inválido.");
    }

    const detail = await getContentDetail(id);
    if (!detail) {
      throw new SecurityError(404, "Contenido no encontrado.");
    }

    // Transcription only depends on the media being transcribable. The analysis
    // model and analysis status are never read or required here.
    if (!isVideoEligibleForTranscript(detail.item)) {
      throw new SecurityError(409, "Este contenido no es un video transcribible.");
    }

    const result = request.headers.has("content-type")
      ? await runManualContentTranscription(detail.item, await readTabAudio(request, detail.item.platform))
      : await runManualContentTranscription(detail.item);
    if (result.outcome === "not_applicable") {
      throw new SecurityError(409, "Este contenido no es un video transcribible.");
    }

    // The response never echoes provider errors; the persisted state and the
    // transcription card surface the detailed (sanitized) error instead.
    const transcription = {
      eligible: result.eligible,
      attempted: result.attempted,
      outcome: result.outcome,
    };

    if (result.youtubeUrlFailure) {
      const status = result.youtubeUrlFailure.status;
      const reason = status ? ` (OpenRouter HTTP ${status})` : "";
      return NextResponse.json({
        error: `YouTube: Gemini no pudo transcribir el enlace${reason}. Podés grabar el audio de la pestaña.`,
        transcription,
      }, { status: 422 });
    }
    if (result.sourceUnavailable) {
      const error = detail.item.platform === "youtube"
        ? youtubeFailure(result.captionDiagnostic)
        : "No se pudo obtener audio ni subtítulos de TikTok. No se envió nada a OpenRouter.";
      return NextResponse.json({
        error,
        transcription,
      }, { status: 422 });
    }
    if (result.outcome === "failed") {
      return NextResponse.json(
        { error: "No se pudo transcribir el contenido.", transcription },
        { status: 502 },
      );
    }

    if (result.outcome === "skipped") {
      return NextResponse.json(
        {
          error: "La transcripción ya está en proceso. Intenta nuevamente en unos minutos.",
          transcription,
        },
        { status: 409 },
      );
    }

    return NextResponse.json({ transcription });
  } catch (error) {
    logRouteError("api-manual-content-transcription", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo transcribir el contenido.") },
      { status: getErrorStatus(error) },
    );
  }
}
