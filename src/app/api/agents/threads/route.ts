import { isAgentType } from "@/lib/agents/definitions";
import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { createAgentThread, listAgentThreads } from "@/lib/supabase/repository";
import { NextResponse } from "next/server";
import { normalizePlatform } from "@/lib/platforms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "agent-threads-list",
      rateLimit: { limit: 90, windowSeconds: 60 },
      requireOrigin: false,
    });

    const { searchParams } = new URL(request.url);
    const agentTypeParam = searchParams.get("agentType");
    if (agentTypeParam && !isAgentType(agentTypeParam)) {
      return NextResponse.json({ error: "Tipo de agente no soportado." }, { status: 400 });
    }
    const agentType = agentTypeParam && isAgentType(agentTypeParam) ? agentTypeParam : null;
    const threads = await listAgentThreads(50, {
      agentType,
    });
    return NextResponse.json({ threads });
  } catch (error) {
    logRouteError("api-agent-threads-list", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudieron listar los chats.") },
      { status: getErrorStatus(error) },
    );
  }
}

export async function POST(request: Request) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "agent-threads-create",
      rateLimit: { limit: 20, windowSeconds: 60 },
    });

    const payload = (await request.json()) as {
      title?: string;
      platform?: string;
      connectionId?: string | null;
      agentType?: string | null;
    };

    if (typeof payload.agentType === "string" && !isAgentType(payload.agentType)) {
      return NextResponse.json({ error: "Tipo de agente no soportado." }, { status: 400 });
    }

    const agentType =
      typeof payload.agentType === "string" && isAgentType(payload.agentType)
        ? payload.agentType
        : "content_assistant";

    const thread = await createAgentThread({
      title: payload.title?.trim() || "Nuevo chat",
      agentType,
      platform: normalizePlatform(payload.platform) ?? "instagram",
      connectionId: typeof payload.connectionId === "string" ? payload.connectionId : null,
    });

    return NextResponse.json({ thread }, { status: 201 });
  } catch (error) {
    logRouteError("api-agent-threads-create", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo crear el chat.") },
      { status: getErrorStatus(error) },
    );
  }
}
