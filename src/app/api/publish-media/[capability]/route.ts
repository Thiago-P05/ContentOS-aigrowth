import { serveTikTokMedia } from "@/lib/social-publishing/provider-media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ capability: string }> };

export async function GET(request: Request, { params }: Context) {
  return serveTikTokMedia(request, (await params).capability);
}

export const HEAD = GET;
