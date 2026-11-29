import { requireAllowedUser } from "@/lib/server-auth";
import { assertAllowedOrigin, getErrorStatus, getPublicErrorMessage } from "@/lib/request-security";
import { getDashboardSchedule, parseDashboardSchedule, updateDashboardSchedule } from "@/lib/sync/dashboard-schedule";
import { SecurityError } from "@/lib/security-error";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(error: unknown) {
  return json({ error: getPublicErrorMessage(error, "No se pudo acceder a la programación.") }, getErrorStatus(error));
}

async function readBoundedJson(request: Request): Promise<unknown> {
  const limit = 4096;
  const declared = request.headers.get("content-length");
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > limit)) {
    throw new SecurityError(413, "Solicitud demasiado grande.");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new SecurityError(400, "Configuración inválida.");
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => undefined);
        throw new SecurityError(413, "Solicitud demasiado grande.");
      }
      parts.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof SecurityError) throw error;
    throw new SecurityError(400, "Configuración inválida.");
  } finally {
    reader.releaseLock();
  }
}

export async function GET() {
  try {
    await requireAllowedUser();
    return json(await getDashboardSchedule());
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAllowedUser();
    assertAllowedOrigin(request);
    return json(await updateDashboardSchedule(parseDashboardSchedule(await readBoundedJson(request))));
  } catch (error) {
    return failure(error);
  }
}
