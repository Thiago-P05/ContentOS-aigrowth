import { NextResponse } from "next/server";
import { SecurityError } from "@/lib/security-error";
import { hasCanonicalOrigin } from "@/lib/app-origin";

export function workspaceError(error: unknown) {
  if (error instanceof SecurityError) {
    return NextResponse.json({ error: error.status === 401 ? "Unauthorized" : "Service unavailable" }, { status: error.status });
  }
  return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
}

export function isSameOrigin(request: Request) {
  return hasCanonicalOrigin(request);
}
