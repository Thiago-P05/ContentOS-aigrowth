import { disconnectPlatformConnection } from "@/lib/supabase/repository";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

type RouteProps = {
  params: Promise<{
    id: string;
  }>;
};

export async function POST(request: Request, { params }: RouteProps) {
  const { id } = await params;

  try {
    await disconnectPlatformConnection(id);

    return NextResponse.redirect(new URL("/account?disconnected=1", request.url), 303);
  } catch (error) {
    return NextResponse.redirect(
      new URL(
        `/account?error=${encodeURIComponent(
          error instanceof Error ? error.message : "disconnect",
        )}`,
        request.url,
      ),
      303,
    );
  }
}
