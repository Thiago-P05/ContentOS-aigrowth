import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireWorkspaceUser } from "@/lib/workspace-auth";
import { isSameOrigin, workspaceError } from "@/lib/workspace-http";
import { resolveWorkspace, workspaceIdPattern } from "@/lib/workspaces";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { MAX_WORKSPACE_LOGO_BYTES, WORKSPACE_LOGO_BUCKET, workspaceLogoMime, workspaceLogoPath } from "@/lib/workspace-logo";

type Context = { params: Promise<{ id: string }> };
const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

async function ownedWorkspace(id: string) {
  const user = await requireWorkspaceUser();
  if (!workspaceIdPattern.test(id)) return null;
  const workspace = await resolveWorkspace(id);
  if (!workspace || workspace.id.toLowerCase() !== id.toLowerCase() || !workspaceIdPattern.test(workspace.id)) return null;
  return { workspace, ownerId: user.id };
}

export async function GET(_request: Request, { params }: Context) {
  try {
    const owned = await ownedWorkspace((await params).id);
    if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404, headers: privateHeaders });
    const path = workspaceLogoPath(owned.workspace.id);
    if (owned.workspace.logo_path !== path) return NextResponse.json({ error: "Not found" }, { status: 404, headers: privateHeaders });
    const { data, error } = await getSupabaseAdmin().storage.from(WORKSPACE_LOGO_BUCKET)
      .download(path, {}, { cache: "no-store" });
    if (error || !data) return NextResponse.json({ error: "Not found" }, { status: 404, headers: privateHeaders });
    if (data.size > MAX_WORKSPACE_LOGO_BYTES) throw new Error("Invalid stored logo");
    const bytes = new Uint8Array(await data.arrayBuffer());
    const mime = workspaceLogoMime(bytes);
    if (!mime || data.type !== mime) throw new Error("Invalid stored logo");
    return new Response(bytes, { headers: { ...privateHeaders, "Content-Type": mime } });
  } catch (error) {
    const response = workspaceError(error);
    Object.entries(privateHeaders).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: privateHeaders });
  try {
    const owned = await ownedWorkspace((await params).id);
    if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404, headers: privateHeaders });

    // Bound the whole multipart body as well as the file, even without Content-Length.
    const maxBody = MAX_WORKSPACE_LOGO_BYTES + 64 * 1024;
    const reader = request.body?.getReader();
    if (!reader) return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: privateHeaders });
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBody) {
        await reader.cancel();
        return NextResponse.json({ error: "File too large" }, { status: 413, headers: privateHeaders });
      }
      chunks.push(value);
    }
    const body = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
    const form = await new Response(body, { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData().catch(() => null);
    if (!form || [...form.keys()].length !== 1 || !form.has("logo")) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: privateHeaders });
    }
    const logo = form.get("logo");
    if (!(logo instanceof File)) return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: privateHeaders });
    if (logo.size > MAX_WORKSPACE_LOGO_BYTES) return NextResponse.json({ error: "File too large" }, { status: 413, headers: privateHeaders });
    const bytes = new Uint8Array(await logo.arrayBuffer());
    const mime = workspaceLogoMime(bytes);
    if (!mime || mime !== logo.type) return NextResponse.json({ error: "Invalid image" }, { status: 400, headers: privateHeaders });

    // The shared admin client uses an intentionally empty database type.
    const admin = getSupabaseAdmin() as unknown as SupabaseClient;
    const path = workspaceLogoPath(owned.workspace.id);
    const { error: uploadError } = await admin.storage.from(WORKSPACE_LOGO_BUCKET)
      .upload(path, bytes, { contentType: mime, upsert: true });
    if (uploadError) throw new Error("Logo upload failed");
    const { data, error } = await admin.from("workspaces").update({ logo_path: path, updated_at: new Date().toISOString() })
      .eq("id", owned.workspace.id).eq("owner_id", owned.ownerId).select("id").maybeSingle();
    if (error || !data) throw new Error("Workspace update failed");
    return NextResponse.json({ logoUrl: `/api/workspaces/${owned.workspace.id}/logo` }, { headers: privateHeaders });
  } catch (error) {
    const response = workspaceError(error);
    Object.entries(privateHeaders).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  }
}
