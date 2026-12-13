import { beforeEach, describe, expect, it, vi } from "vitest";
import { SecurityError } from "@/lib/security-error";

const { enforceSecurityMock, getContentDetailMock, runManualAnalysisMock } = vi.hoisted(() => ({
  enforceSecurityMock: vi.fn(),
  getContentDetailMock: vi.fn(),
  runManualAnalysisMock: vi.fn(),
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
  runManualContentAnalysis: runManualAnalysisMock,
}));

import { POST } from "@/app/api/content/[id]/analyze/route";

const contentId = "22222222-2222-4222-8222-222222222222";

function post(id = contentId) {
  return POST(
    new Request(`https://content.test/api/content/${id}/analyze`, { method: "POST" }),
    { params: Promise.resolve({ id }) },
  );
}

describe("POST /api/content/[id]/analyze", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enforceSecurityMock.mockResolvedValue({ id: "user-1" });
    getContentDetailMock.mockResolvedValue({
      item: { id: contentId, analysisStatus: "pending" },
    });
    runManualAnalysisMock.mockResolvedValue({
      claimed: true,
      analysis: { attempted: true, outcome: "ready" },
    });
  });

  it("ejecuta solo el analisis manual del contenido pendiente", async () => {
    const response = await post();
    const payload = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(enforceSecurityMock).toHaveBeenCalledWith(expect.any(Request), {
      bucket: "manual-content-analysis",
      rateLimit: { limit: 8, windowSeconds: 300 },
    });
    expect(runManualAnalysisMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: contentId, analysisStatus: "pending" }),
    );
    expect(payload).toEqual({ analysis: { attempted: true, outcome: "ready" } });
    expect(payload).not.toHaveProperty("transcription");
  });

  it("no vuelve a pagar un analisis terminal", async () => {
    getContentDetailMock.mockResolvedValue({
      item: { id: contentId, analysisStatus: "ready" },
    });

    const response = await post();

    expect(response.status).toBe(409);
    expect(runManualAnalysisMock).not.toHaveBeenCalled();
  });

  it("rechaza una ejecucion cuando otro proceso obtuvo el claim", async () => {
    runManualAnalysisMock.mockResolvedValue({ claimed: false });

    const response = await post();

    expect(response.status).toBe(409);
  });

  it("responde 502 sin filtrar el error del proveedor cuando el analisis falla", async () => {
    runManualAnalysisMock.mockResolvedValue({
      claimed: true,
      analysis: {
        attempted: true,
        outcome: "failed",
        error: "provider-secret-detail: rate limited",
      },
    });

    const response = await post();
    const body = await response.text();

    expect(response.status).toBe(502);
    expect(body).toContain("No se pudo analizar el contenido.");
    expect(body).not.toContain("provider-secret-detail");
  });

  it("responde 409 cuando el analisis ya esta en proceso", async () => {
    runManualAnalysisMock.mockResolvedValue({
      claimed: true,
      analysis: { attempted: false, outcome: "skipped" },
    });

    const response = await post();

    expect(response.status).toBe(409);
  });

  it("devuelve 404 cuando el contenido no existe", async () => {
    getContentDetailMock.mockResolvedValue(null);

    const response = await post();

    expect(response.status).toBe(404);
    expect(runManualAnalysisMock).not.toHaveBeenCalled();
  });

  it("rechaza ids invalidos sin consultar el contenido", async () => {
    const response = await post("no-es-uuid");

    expect(response.status).toBe(400);
    expect(getContentDetailMock).not.toHaveBeenCalled();
    expect(runManualAnalysisMock).not.toHaveBeenCalled();
  });

  it("respeta el rechazo de seguridad y el rate limit", async () => {
    enforceSecurityMock.mockRejectedValue(
      new SecurityError(429, "Demasiadas solicitudes. Intenta nuevamente en unos minutos."),
    );

    const response = await post();
    const payload = (await response.json()) as { error: string };

    expect(response.status).toBe(429);
    expect(payload.error).toContain("Demasiadas solicitudes");
    expect(runManualAnalysisMock).not.toHaveBeenCalled();
  });
});
