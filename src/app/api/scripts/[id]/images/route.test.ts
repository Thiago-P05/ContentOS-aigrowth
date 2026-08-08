import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { enforceSecurityMock, getScriptMock, uploadMock, removeMock } = vi.hoisted(() => ({
  enforceSecurityMock: vi.fn(),
  getScriptMock: vi.fn(),
  uploadMock: vi.fn(),
  removeMock: vi.fn(),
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

vi.mock("@/lib/supabase/repository", () => ({ getContentScript: getScriptMock }));
vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: () => ({
    storage: {
      from: () => ({ upload: uploadMock, remove: removeMock }),
    },
  }),
}));

import { DELETE, POST } from "@/app/api/scripts/[id]/images/route";

const scriptId = "11111111-1111-4111-8111-111111111111";

function request(body?: FormData) {
  return new NextRequest("https://content.test/api/scripts/script/images", {
    method: body ? "POST" : "DELETE",
    headers: { Origin: "https://content.test" },
    body,
  });
}

describe("script image routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enforceSecurityMock.mockResolvedValue({ id: "user-1" });
    getScriptMock.mockResolvedValue({ id: scriptId });
    uploadMock.mockResolvedValue({ error: null });
    removeMock.mockResolvedValue({ error: null });
  });

  it("carga una imagen admitida en el bucket privado del guion", async () => {
    const formData = new FormData();
    formData.set("image", new File(["image"], "referencia.png", { type: "image/png" }));

    const response = await POST(request(formData), { params: Promise.resolve({ id: scriptId }) });
    const payload = await response.json() as { image: { id: string; storagePath: string; alt: string } };

    expect(response.status).toBe(201);
    expect(payload.image.storagePath).toMatch(new RegExp(`^scripts/${scriptId}/[0-9a-f-]{36}\\.png$`));
    expect(payload.image.alt).toBe("referencia");
    expect(uploadMock).toHaveBeenCalledWith(
      payload.image.storagePath,
      expect.any(File),
      { contentType: "image/png", upsert: false, cacheControl: "31536000" },
    );
  });

  it("rechaza archivos que no son imagenes admitidas", async () => {
    const formData = new FormData();
    formData.set("image", new File(["file"], "nota.pdf", { type: "application/pdf" }));

    const response = await POST(request(formData), { params: Promise.resolve({ id: scriptId }) });

    expect(response.status).toBe(400);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("elimina solo una imagen asociada al guion", async () => {
    const path = `scripts/${scriptId}/22222222-2222-4222-8222-222222222222.webp`;
    const response = await DELETE(
      new NextRequest(`https://content.test/api/scripts/script/images?path=${encodeURIComponent(path)}`, {
        method: "DELETE",
        headers: { Origin: "https://content.test" },
      }),
      { params: Promise.resolve({ id: scriptId }) },
    );

    expect(response.status).toBe(204);
    expect(removeMock).toHaveBeenCalledWith([path]);
  });
});
