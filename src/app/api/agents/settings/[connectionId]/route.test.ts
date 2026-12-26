import { beforeEach, describe, expect, it, vi } from "vitest";

const { enforceSecurityMock, updateSettingsMock, listConnectionsMock, triggerMock } = vi.hoisted(() => ({
  enforceSecurityMock: vi.fn(),
  updateSettingsMock: vi.fn(),
  listConnectionsMock: vi.fn(),
  triggerMock: vi.fn(),
}));

vi.mock("@/lib/sync/trigger-transcriptions", () => ({
  triggerPendingTranscriptions: triggerMock,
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
  updatePlatformConnectionAgentSettings: updateSettingsMock,
  listPlatformConnections: listConnectionsMock,
}));

import { POST } from "@/app/api/agents/settings/[connectionId]/route";

const connectionId = "11111111-1111-4111-8111-111111111111";

function request(payload: unknown) {
  return new Request("https://content.test/api/agents/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

describe("POST /api/agents/settings/[connectionId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enforceSecurityMock.mockResolvedValue({ id: "user-1" });
    listConnectionsMock.mockResolvedValue([]);
    updateSettingsMock.mockResolvedValue({
      autoAnalysisEnabled: false,
      autoTranscriptionEnabled: true,
    });
  });

  it("guarda ambos controles con seguridad de ruta", async () => {
    const response = await POST(
      request({ autoAnalysisEnabled: false, autoTranscriptionEnabled: true }),
      { params: Promise.resolve({ connectionId }) },
    );

    expect(response.status).toBe(200);
    expect(enforceSecurityMock).toHaveBeenCalledWith(expect.any(Request), {
      bucket: "agent-settings",
      rateLimit: { limit: 20, windowSeconds: 300 },
    });
    expect(updateSettingsMock).toHaveBeenCalledWith(connectionId, {
      autoAnalysisEnabled: false,
      autoTranscriptionEnabled: true,
    });
  });

  it.each([
    [false, true, 1],
    [true, true, 0],
    [true, false, 0],
    [false, false, 0],
  ])("con Transcripcion %s -> %s inicia %s runs", async (before, after, runs) => {
    listConnectionsMock.mockResolvedValue([{ id: connectionId, autoTranscriptionEnabled: before }]);
    updateSettingsMock.mockResolvedValue({ autoAnalysisEnabled: true, autoTranscriptionEnabled: after });

    const response = await POST(
      request({ autoAnalysisEnabled: true, autoTranscriptionEnabled: after }),
      { params: Promise.resolve({ connectionId }) },
    );

    expect(response.status).toBe(200);
    expect(triggerMock).toHaveBeenCalledTimes(runs);
  });

  it("rechaza payloads incompletos", async () => {
    const response = await POST(request({ autoAnalysisEnabled: true }), {
      params: Promise.resolve({ connectionId }),
    });

    expect(response.status).toBe(400);
    expect(updateSettingsMock).not.toHaveBeenCalled();
  });
});
