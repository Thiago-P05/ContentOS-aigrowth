import { NextResponse } from "next/server";
import { createWorkspace, listWorkspaces } from "@/lib/workspaces";
import { isSameOrigin, workspaceError } from "@/lib/workspace-http";

export async function GET() {
  try {
    return NextResponse.json({ workspaces: await listWorkspaces() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return workspaceError(error); }
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Object.keys(body).some((key) => key !== "name") ||
        typeof body.name !== "string" || !body.name.trim() || [...body.name.trim()].length > 80) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    return NextResponse.json({ workspace: await createWorkspace(body.name.trim()) }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return workspaceError(error); }
}
