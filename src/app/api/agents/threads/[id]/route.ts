import { deleteAgentThread, renameAgentThread } from "@/lib/supabase/repository";
import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "agent-thread-rename",
      rateLimit: { limit: 20, windowSeconds: 60 },
    });

    const { id } = await context.params;
    const payload = (await request.json()) as { title?: string };
    const thread = await renameAgentThread(id, payload.title?.trim() || "Chat sin titulo");
    return NextResponse.json({ thread });
  } catch (error) {
    logRouteError("api-agent-thread-rename", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo renombrar el chat.") },
      { status: getErrorStatus(error) },
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "agent-thread-delete",
      rateLimit: { limit: 20, windowSeconds: 60 },
    });

    const { id } = await context.params;
    await deleteAgentThread(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    logRouteError("api-agent-thread-delete", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo eliminar el chat.") },
      { status: getErrorStatus(error) },
    );
  }
}
