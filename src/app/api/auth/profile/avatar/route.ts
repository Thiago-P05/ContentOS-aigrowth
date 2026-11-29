import { NextRequest, NextResponse } from "next/server";
import { avatarRevision, toAuthProfile } from "@/lib/auth-profile";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createRouteHandlerSupabaseClient } from "@/lib/supabase/server";
import { isSameOrigin } from "@/lib/workspace-http";
import { MAX_WORKSPACE_LOGO_BYTES, WORKSPACE_LOGO_BUCKET, workspaceLogoMime } from "@/lib/workspace-logo";
import { enforceVerifiedAvatarUploadLimit } from "@/lib/request-security";
import { SecurityError } from "@/lib/security-error";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function path(userId: string, revision: string) {
  return `account-avatars/${userId}/${revision}`;
}

function responder(cookies: NextResponse) {
  return (response: NextResponse) => {
    Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
    cookies.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    return response;
  };
}

export async function GET(request: NextRequest) {
  const cookies = NextResponse.next();
  const reply = responder(cookies);
  const fail = (status: number, message: string) => reply(NextResponse.json({ error: message }, { status }));
  try {
    const client = createRouteHandlerSupabaseClient(request, cookies);
    const { data, error } = await client.auth.getUser();
    if (error) return fail(error.name === "AuthSessionMissingError" || error.status === 401 || error.status === 403 ? 401 : 503, error.name === "AuthSessionMissingError" || error.status === 401 || error.status === 403 ? "Unauthorized" : "Authentication unavailable");
    const user = data.user;
    if (!user || user.is_anonymous || !uuid.test(user.id)) return fail(401, "Unauthorized");
    const revision = avatarRevision(user);
    if (!revision) return fail(404, "Not found");
    const { data: image, error: storageError } = await getSupabaseAdmin().storage.from(WORKSPACE_LOGO_BUCKET)
      .download(path(user.id, revision), {}, { cache: "no-store" });
    if (storageError || !image) return fail(404, "Not found");
    if (image.size > MAX_WORKSPACE_LOGO_BYTES) return fail(404, "Not found");
    const bytes = new Uint8Array(await image.arrayBuffer());
    const mime = workspaceLogoMime(bytes);
    if (!mime || image.type !== mime) return fail(404, "Not found");
    return reply(new NextResponse(bytes, { headers: { "Content-Type": mime } }));
  } catch {
    return fail(503, "Service unavailable");
  }
}

export async function POST(request: NextRequest) {
  const cookies = NextResponse.next();
  const reply = responder(cookies);
  const fail = (status: number, message: string) => reply(NextResponse.json({ error: message }, { status }));
  if (!isSameOrigin(request)) return fail(403, "Forbidden");
  try {
    const client = createRouteHandlerSupabaseClient(request, cookies);
    const { data, error } = await client.auth.getUser();
    if (error) return fail(error.name === "AuthSessionMissingError" || error.status === 401 || error.status === 403 ? 401 : 503, error.name === "AuthSessionMissingError" || error.status === 401 || error.status === 403 ? "Unauthorized" : "Authentication unavailable");
    const user = data.user;
    if (!user || user.is_anonymous || !uuid.test(user.id)) return fail(401, "Unauthorized");
    await enforceVerifiedAvatarUploadLimit({ id: user.id });
    const previousRevision = avatarRevision(user);
    const declared = request.headers.get("content-type");
    if (!["image/png", "image/jpeg", "image/webp"].includes(declared ?? "")) return fail(400, "Invalid image");
    const reader = request.body?.getReader();
    if (!reader) return fail(400, "Invalid image");
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_WORKSPACE_LOGO_BYTES) {
          void reader.cancel().catch(() => {});
          return fail(413, "File too large");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const mime = workspaceLogoMime(bytes);
    if (!mime || mime !== declared) return fail(400, "Invalid image");
    const revision = crypto.randomUUID();
    const { error: uploadError } = await getSupabaseAdmin().storage.from(WORKSPACE_LOGO_BUCKET)
      .upload(path(user.id, revision), bytes, { contentType: mime, upsert: false });
    if (uploadError) return fail(503, "Service unavailable");
    // Only update this key: Supabase merges user metadata; never trust it for paths.
    const { data: updated, error: updateError } = await client.auth.updateUser({ data: { contentos_avatar_revision: revision } });
    if (updateError || !updated.user || avatarRevision(updated.user) !== revision) return fail(503, "Service unavailable");
    if (previousRevision && previousRevision !== revision) {
      try {
        await getSupabaseAdmin().storage.from(WORKSPACE_LOGO_BUCKET).remove([path(user.id, previousRevision)]);
      } catch {
        // Cleanup is best-effort; the newly confirmed avatar remains usable.
      }
    }
    return reply(NextResponse.json({ profile: toAuthProfile(updated.user) }));
  } catch (error) {
    if (error instanceof SecurityError && error.status === 429) return fail(429, "Too many requests");
    return fail(503, "Service unavailable");
  }
}
