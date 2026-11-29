import { NextResponse } from "next/server";
import { listWorkspaceConnections } from "@/lib/workspace-connections";
import { workspaceError } from "@/lib/workspace-http";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    return NextResponse.json(await listWorkspaceConnections((await params).id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const response = workspaceError(error);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
