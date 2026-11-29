import { upsertPlatformConnectionBrief } from "@/lib/supabase/repository";
import { enforceApiRouteSecurity, logRouteError } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { canonicalUrl } from "@/lib/app-origin";

export const runtime = "nodejs";

type RouteProps = {
  params: Promise<{
    id: string;
  }>;
};

function readField(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function POST(request: Request, { params }: RouteProps) {
  const { id } = await params;

  try {
    await enforceApiRouteSecurity(request, {
      bucket: "connection-brief",
      rateLimit: { limit: 15, windowSeconds: 300 },
    });

    const formData = await request.formData();
    await upsertPlatformConnectionBrief(id, {
      offer: readField(formData, "offer"),
      idealCustomerProfile: readField(formData, "idealCustomerProfile"),
      corePain: readField(formData, "corePain"),
      desiredOutcome: readField(formData, "desiredOutcome"),
      differentiator: readField(formData, "differentiator"),
      toneGuidelines: readField(formData, "toneGuidelines"),
      avoidGuidelines: readField(formData, "avoidGuidelines"),
      primaryCta: readField(formData, "primaryCta"),
      notes: readField(formData, "notes"),
    });

    const target = canonicalUrl(request, "/account");
    target.searchParams.set("briefSaved", id);
    return NextResponse.redirect(target, 303);
  } catch (error) {
    logRouteError("api-connection-brief", error);
    return NextResponse.redirect(canonicalUrl(request, "/account?error=brief"), 303);
  }
}
