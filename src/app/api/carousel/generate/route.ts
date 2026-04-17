import { NextResponse } from "next/server";
import { z } from "zod";
import { generateCarouselStructure } from "@/lib/carousel/generator";
import { renderCarouselHtml } from "@/lib/carousel/renderer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RequestSchema = z.object({
  topic: z.string().min(3).max(5000),
  connectionId: z.string().nullable().optional(),
});

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const { topic, connectionId } = RequestSchema.parse(body);

    console.log("[carousel/generate] topic:", topic.slice(0, 80));
    const structure = await generateCarouselStructure(topic, connectionId ?? null);
    const html = renderCarouselHtml(structure);

    return NextResponse.json({ html, structure });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Datos inválidos: " + error.issues.map((i) => i.message).join(", ") },
        { status: 400 },
      );
    }
    console.error("[carousel/generate]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "No se pudo generar el carrusel." },
      { status: 500 },
    );
  }
}
