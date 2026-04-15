import { listContentCatalog } from "@/lib/supabase/repository";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const rawLimit = Number(searchParams.get("limit"));
  const rawOffset = Number(searchParams.get("offset"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.trunc(rawLimit) : undefined;
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.trunc(rawOffset) : undefined;

  try {
    const payload = await listContentCatalog({
      platform:
        searchParams.get("platform") === "instagram" ||
        searchParams.get("platform") === "tiktok"
          ? (searchParams.get("platform") as "instagram" | "tiktok")
          : "all",
      query: searchParams.get("q") ?? undefined,
      limit,
      offset,
    });

    return NextResponse.json(payload);
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "No se pudo listar contenido.",
      },
      { status: 500 },
    );
  }
}
