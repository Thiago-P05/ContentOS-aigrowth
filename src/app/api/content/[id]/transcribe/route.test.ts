import { beforeEach, describe, expect, it, vi } from "vitest";
import { SecurityError } from "@/lib/security-error";

const { enforceSecurityMock, getContentDetailMock, runManualTranscriptionMock } = vi.hoisted(() => ({
  enforceSecurityMock: vi.fn(),
  getContentDetailMock: vi.fn(),
  runManualTranscriptionMock: vi.fn(),
}));

vi.mock("@/lib/request-security", async () => {
  const actual = await vi.importActual<typeof import("@/lib/request-security")>(
    "@/lib/request-security",
  );
  return {
    ...actual,
    enforceApiRouteSecurity: enforceSecurityMock,
    logRouteError: vi.fn(),
  };
});

vi.mock("@/lib/supabase/repository", () => ({
  getContentDetail: getContentDetailMock,
}));

vi.mock("@/lib/manual-content-analysis", () => ({
  runManualContentTranscription: runManualTranscriptionMock,
}));

import { POST } from "@/app/api/content/[id]/transcribe/route";

const contentId = "33333333-3333-4333-8333-333333333333";

const item = {
  id: contentId,
  platform: "instagram",
  mediaUrl: "https://example.com/reel.mp4",
  rawPayload: { media_product_type: "REELS" },
  analysisStatus: "failed",
  transcriptionStatus: "failed",
};

function post(id = contentId) {
  return POST(
    new Request(`https://content.test/api/content/${id}/transcribe`, { method: "POST" }),
    { params: Promise.resolve({ id }) },
  );
}

describe("POST /api/content/[id]/transcribe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enforceSecurityMock.mockResolvedValue({ id: "user-1" });
    getContentDetailMock.mockResolvedValue({ item });
    runManualTranscriptionMock.mockResolvedValue({
      eligible: true,
      attempted: true,
      durationMs: 15,
      outcome: "ready",
    });
  });

  it("transcribe sin exigir analisis y devuelve solo el resultado de transcripcion", async () => {
    const response = await post();
    const payload = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(enforceSecurityMock).toHaveBeenCalledWith(expect.any(Request), {
      bucket: "manual-content-transcription",
      rateLimit: { limit: 6, windowSeconds: 300 },
    });
    expect(runManualTranscriptionMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: contentId, analysisStatus: "failed" }),
    );
    expect(payload).toEqual({
      transcription: { eligible: true, attempted: true, outcome: "ready" },
    });
    expect(payload).not.toHaveProperty("analysis");
  });

  it("orienta a reconectar YouTube si no se pudo obtener texto ni audio", async () => {
    getContentDetailMock.mockResolvedValue({ item: { ...item, platform: "youtube", mediaUrl: null,
      permalink: "https://www.youtube.com/watch?v=cE1WIO-R5RY" } });
    runManualTranscriptionMock.mockResolvedValue({ eligible: true, attempted: false,
      outcome: "failed", sourceUnavailable: true, captionDiagnostic: { stage: "scope" } });
    const response = await post();
    expect(response.status).toBe(422);
    const { error } = await response.json();
    expect(error).toContain("reconectá el canal");
    expect(error).toContain("No se envió nada a OpenRouter");
    expect(error.length).toBeLessThanOrEqual(200);
  });

  it("does not suggest reconnection for a rejected caption download", async () => {
    getContentDetailMock.mockResolvedValue({ item: { ...item, platform: "youtube" } });
    runManualTranscriptionMock.mockResolvedValue({ eligible: true, attempted: false, outcome: "failed",
      sourceUnavailable: true, captionDiagnostic: { stage: "download", status: 403 }, error: "private" });
    const response = await post();
    const { error } = await response.json();
    expect(error).toContain("HTTP 403");
    expect(error).toContain("descarga");
    expect(error).not.toMatch(/reconect|private/i);
  });

  it("informa un trabajo ya en curso sin duplicarlo", async () => {
    runManualTranscriptionMock.mockResolvedValue({
      eligible: true,
      attempted: false,
      durationMs: 0,
      outcome: "skipped",
    });

    const response = await post();
    const payload = (await response.json()) as {
      error: string;
      transcription: { outcome: string };
    };

    expect(response.status).toBe(409);
    expect(payload.error).toContain("proceso");
    expect(payload.transcription.outcome).toBe("skipped");
    expect(runManualTranscriptionMock).toHaveBeenCalledOnce();
  });

  it("responde 502 sin filtrar el error del proveedor cuando la transcripcion falla", async () => {
    runManualTranscriptionMock.mockResolvedValue({
      eligible: true,
      attempted: true,
      durationMs: 15,
      outcome: "failed",
      error: "provider-secret-detail: rate limited",
    });

    const response = await post();
    const body = await response.text();

    expect(response.status).toBe(502);
    expect(body).toContain('"outcome":"failed"');
    expect(body).toContain("No se pudo transcribir el contenido.");
    expect(body).not.toContain("provider-secret-detail");
  });

  it("rechaza contenido que no es un video transcribible", async () => {
    getContentDetailMock.mockResolvedValue({
      item: { ...item, mediaUrl: null },
    });

    const response = await post();

    expect(response.status).toBe(409);
    expect(runManualTranscriptionMock).not.toHaveBeenCalled();
  });

  it("rechaza un not_applicable aunque el item parezca elegible", async () => {
    runManualTranscriptionMock.mockResolvedValue({
      eligible: false,
      attempted: false,
      durationMs: 0,
      outcome: "not_applicable",
    });

    const response = await post();

    expect(response.status).toBe(409);
  });

  it("devuelve 404 cuando el contenido no existe", async () => {
    getContentDetailMock.mockResolvedValue(null);

    const response = await post();

    expect(response.status).toBe(404);
    expect(runManualTranscriptionMock).not.toHaveBeenCalled();
  });

  it("rechaza ids invalidos sin consultar el contenido", async () => {
    const response = await post("no-es-uuid");

    expect(response.status).toBe(400);
    expect(getContentDetailMock).not.toHaveBeenCalled();
    expect(runManualTranscriptionMock).not.toHaveBeenCalled();
  });

  it("respeta el rechazo de seguridad y el rate limit", async () => {
    enforceSecurityMock.mockRejectedValue(
      new SecurityError(429, "Demasiadas solicitudes. Intenta nuevamente en unos minutos."),
    );

    const response = await post();
    const payload = (await response.json()) as { error: string };

    expect(response.status).toBe(429);
    expect(payload.error).toContain("Demasiadas solicitudes");
    expect(runManualTranscriptionMock).not.toHaveBeenCalled();
  });
});
