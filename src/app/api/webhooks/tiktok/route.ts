import { NextResponse } from "next/server";
import { disconnectTikTokConnectionByExternalId } from "@/lib/supabase/repository";
import { revokeTikTokWorkspaceConnections } from "@/lib/workspace-connections";
import {
  getTikTokAuthorizationRemovedOpenId,
  verifyTikTokWebhookSignature,
} from "@/lib/tiktok-webhook";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 64 * 1024;
const noStore = { "Cache-Control": "private, no-store" };

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

export async function POST(request: Request) {
  const signature = request.headers.get("TikTok-Signature");
  if (!signature) return failure("Invalid signature", 401);

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    reader = request.body?.getReader();
  } catch {
    return failure("Invalid payload", 400);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BODY_BYTES) {
          void reader.cancel().catch(() => undefined);
          return failure("Payload too large", 413);
        }
        chunks.push(value);
      }
    } catch {
      return failure("Invalid payload", 400);
    } finally {
      reader.releaseLock();
    }
  }

  // Match Request.text() decoding, including its treatment of malformed UTF-8
  // and BOM, so the existing verifier receives exactly the same string.
  const rawBody = new TextDecoder().decode(Buffer.concat(chunks));
  try {
    if (!verifyTikTokWebhookSignature(signature, rawBody)) return failure("Invalid signature", 401);
  } catch {
    return failure("Unable to process webhook", 500);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return failure("Invalid payload", 400);
  }

  const openId = getTikTokAuthorizationRemovedOpenId(payload);
  if (openId) {
    try {
      await disconnectTikTokConnectionByExternalId(openId);
      await revokeTikTokWorkspaceConnections(openId);
    } catch {
      return failure("Unable to process webhook", 500);
    }
  }

  return NextResponse.json({ ok: true }, { headers: noStore });
}
