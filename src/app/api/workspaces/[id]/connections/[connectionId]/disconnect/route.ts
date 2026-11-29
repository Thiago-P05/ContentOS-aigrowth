import { NextResponse } from "next/server";
import { disconnectWorkspaceConnection } from "@/lib/workspace-connections";
import { isSameOrigin, workspaceError } from "@/lib/workspace-http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; connectionId: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const { id, connectionId } = await params;
    await disconnectWorkspaceConnection(id, connectionId);
    return NextResponse.json({ status: "disconnected" }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const response = workspaceError(error);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
