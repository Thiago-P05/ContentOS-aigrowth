import "server-only";

import { createHmac } from "node:crypto";
import { env } from "@/lib/env";
import { getWorkspaceCredentialValues } from "@/lib/workspace-credentials";
import type { CredentialKey } from "@/lib/workspace-credential-types";
import type { Platform } from "@/lib/types";
import type { OAuthAppCredentials } from "@/lib/oauth";

const keys: Record<Platform, readonly [CredentialKey, CredentialKey]> = {
  instagram: ["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET"],
  tiktok: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
  youtube: ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"],
};

export type WorkspaceOAuthApp = OAuthAppCredentials & {
  source: "workspace" | "legacy";
  fingerprint: string;
};

/** The getter performs its own authenticated ownership check. Never call without a session. */
export async function getWorkspaceOAuthApp(workspaceId: string, platform: Platform): Promise<WorkspaceOAuthApp | null> {
  const [idKey, secretKey] = keys[platform];
  const stored = await getWorkspaceCredentialValues(workspaceId, [idKey, secretKey]);
  const storedId = stored[idKey];
  const storedSecret = stored[secretKey];
  if (Boolean(storedId) !== Boolean(storedSecret)) return null;
  const source = storedId ? "workspace" : "legacy";
  const clientId = storedId ?? env[idKey];
  const clientSecret = storedSecret ?? env[secretKey];
  if (!clientId || !clientSecret) return null;
  const hmacKey = env.CONNECTION_ENCRYPTION_SECRET ?? env.AUTH_SECRET;
  if (!hmacKey) throw new Error("OAuth unavailable");
  const fingerprint = createHmac("sha256", hmacKey)
    .update(JSON.stringify(["workspace-oauth-v1", platform, source, clientId, clientSecret]))
    .digest("hex");
  return { clientId, clientSecret, source, fingerprint };
}
