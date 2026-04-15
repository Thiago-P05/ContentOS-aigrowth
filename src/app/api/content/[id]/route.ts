import { getContentDetail } from "@/lib/supabase/repository";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteProps = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(_: Request, { params }: RouteProps) {
  const { id } = await params;

  try {
    const payload = await getContentDetail(id);

    if (!payload) {
      return NextResponse.json({ error: "Contenido no encontrado." }, { status: 404 });
    }

    return NextResponse.json(payload);
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "No se pudo obtener el detalle.",
      },
      { status: 500 },
    );
  }
}
