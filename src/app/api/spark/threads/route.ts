import { isAgentType } from "@/lib/ai/agents";
import { createSparkThread, listSparkThreads } from "@/lib/supabase/repository";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const agentTypeParam = searchParams.get("agentType");
    const agentType = agentTypeParam && isAgentType(agentTypeParam) ? agentTypeParam : null;
    const threads = await listSparkThreads(50, {
      agentType,
    });
    return NextResponse.json({ threads });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "No se pudieron listar los chats." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const payload = (await request.json()) as {
      title?: string;
      platform?: string;
      connectionId?: string | null;
      agentType?: string | null;
    };

    const agentType = typeof payload.agentType === "string" && isAgentType(payload.agentType) ? payload.agentType : "copywriting";

    const thread = await createSparkThread({
      title: payload.title?.trim() || "Nuevo chat",
      agentType,
      platform: payload.platform === "tiktok" ? payload.platform : "instagram",
      connectionId: typeof payload.connectionId === "string" ? payload.connectionId : null,
    });

    return NextResponse.json({ thread }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "No se pudo crear el chat." },
      { status: 500 },
    );
  }
}
