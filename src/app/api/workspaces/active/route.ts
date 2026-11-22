import { NextResponse } from "next/server";
import { ACTIVE_WORKSPACE_COOKIE, resolveWorkspace, workspaceIdPattern } from "@/lib/workspaces";
import { isSameOrigin, workspaceError } from "@/lib/workspace-http";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Object.keys(body).some((key) => key !== "workspaceId") ||
        typeof body.workspaceId !== "string" || !workspaceIdPattern.test(body.workspaceId)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const workspace = await resolveWorkspace(body.workspaceId);
    if (!workspace) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const response = NextResponse.json({ workspace }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(ACTIVE_WORKSPACE_COOKIE, workspace.id, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/",
    });
    return response;
  } catch (error) { return workspaceError(error); }
}
