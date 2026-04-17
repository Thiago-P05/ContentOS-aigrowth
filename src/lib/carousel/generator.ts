import OpenAI from "openai";
import { z } from "zod";
import { env } from "@/lib/env";
import { buildBriefSection } from "@/lib/ai/prompts/brief";
import { getDefaultPlatformConnectionBriefFields } from "@/lib/connection-briefs";
import { listContentCatalog, getPlatformConnectionBrief } from "@/lib/supabase/repository";
import type { CarouselStructure } from "@/lib/carousel/types";

function extractJsonObject(content: string): Record<string, unknown> {
  const attempts = [
    content,
    content.replace(/^```(?:json)?\s*/m, "").replace(/\s*```\s*$/m, "").trim(),
  ];
  for (const attempt of attempts) {
    try {
      let parsed = JSON.parse(attempt) as unknown;
      if (typeof parsed === "string") parsed = JSON.parse(parsed) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {}
  }
  // Last resort: extract first {...} block
  const match = content.match(/\{[\s\S]*\}/);
  if (match) return JSON.parse(match[0]) as Record<string, unknown>;
  throw new Error("No se pudo parsear la respuesta del modelo.");
}

const DesignSchema = z.object({
  brandColor: z.string().default("#7C3AED"),
  fontStyle: z.enum(["modern", "editorial", "bold", "rounded"]).default("modern"),
  brandName: z.string(),
  handle: z.string(),
});

const SlideSchema = z.object({
  index: z.number().optional(),
  type: z.enum(["hero", "problem", "solution", "step", "insight", "proof", "cta"]),
  tagLabel: z.string(),
  heading: z.string(),
  body: z.string(),
  darkBackground: z.boolean(),
}).passthrough();

const CarouselStructureSchema = z.object({
  topic: z.string().optional().default(""),
  // Nested: { design: {...}, slides: [...] } or { brand: {...}, slides: [...] }
  design: DesignSchema.optional(),
  brand: DesignSchema.optional(),
  // Flat: { brandName, handle, brandColor, fontStyle, slides: [...] }
  brandName: z.string().optional(),
  handle: z.string().optional(),
  brandColor: z.string().optional(),
  fontStyle: z.enum(["modern", "editorial", "bold", "rounded"]).optional(),
  slides: z.array(SlideSchema).min(5).max(9),
}).transform((val) => {
  const design = val.design ?? val.brand ?? (val.brandName
    ? { brandName: val.brandName, handle: val.handle ?? "@brand", brandColor: val.brandColor ?? "#7C3AED", fontStyle: val.fontStyle ?? "modern" }
    : null);
  if (!design) throw new Error("No design info in model response.");
  return {
    topic: val.topic ?? "",
    design: design as { brandName: string; handle: string; brandColor: string; fontStyle: "modern" | "editorial" | "bold" | "rounded" },
    slides: val.slides.map((s, i) => ({
      index: s.index ?? i,
      type: s.type,
      tagLabel: s.tagLabel,
      heading: s.heading,
      body: s.body,
      darkBackground: s.darkBackground,
    })),
  };
});

export async function generateCarouselStructure(
  topic: string,
  connectionId: string | null,
): Promise<CarouselStructure> {
  const client = new OpenAI({
    apiKey: env.OPENAI_API_KEY,
    baseURL: env.OPENAI_BASE_URL,
  });

  const [brief, topContent] = await Promise.all([
    connectionId
      ? getPlatformConnectionBrief(connectionId)
      : Promise.resolve({ connectionId: "default", id: "default", createdAt: "", updatedAt: "", ...getDefaultPlatformConnectionBriefFields() }),
    listContentCatalog({ limit: 3, connectionId }),
  ]);

  const briefText = buildBriefSection(brief);

  const topPostsSummary =
    topContent.length > 0
      ? topContent
          .map((item) => `- "${(item.caption ?? item.title ?? "Sin caption").slice(0, 100)}"`)
          .join("\n")
      : "Sin posts previos disponibles.";

  const systemPrompt = "Sos un diseñador experto de carruseles de Instagram de alta conversión. Siempre respondés con JSON válido y nada más.";

  const userPrompt = [
    `Creá una estructura JSON para un carrusel sobre el siguiente tema: "${topic}"`,
    "",
    "CONTEXTO DE LA MARCA:",
    briefText,
    "",
    "MEJORES POSTS RECIENTES (referencia de tono y estilo):",
    topPostsSummary,
    "",
    "REGLAS OBLIGATORIAS:",
    "- Generá exactamente 7 slides",
    "- Slide 1 (index 0): type='hero', darkBackground=false — hook poderoso + nombre de marca",
    "- Slide 2 (index 1): type='problem', darkBackground=true — dolor o problema central",
    "- Slides 3-5 (index 2-4): type='step' o 'insight', alternando darkBackground true/false",
    "- Slide 6 (index 5): type='proof', darkBackground=false — resultado o prueba social",
    "- Slide 7 (index 6): type='cta', darkBackground=true — llamado a acción con handle",
    "- heading: máximo 8 palabras, impactante, sin punto final",
    "- body: máximo 25 palabras, claro y directo",
    "- tagLabel: máximo 3 palabras (ej: 'El problema', 'Paso 1 de 3', 'La solución')",
    "- brandName: nombre corto de la marca (sin @, sin URL)",
    "- handle: handle de Instagram con @ (ej: @aicrecer)",
    "- brandColor: color hex que represente la marca (usá #7C3AED si no está claro el color)",
    "- fontStyle: 'modern' para tech/IA, 'editorial' para contenido/educación, 'bold' para negocios/ventas, 'rounded' para lifestyle/comunidad",
  ].join("\n");

  const response = await client.chat.completions.create({
    model: env.OPENAI_TEXT_MODEL,
    response_format: { type: "json_object" },
    messages: [
      { role: "user", content: systemPrompt + "\n\n" + userPrompt },
    ],
  });

  const content = response.choices[0]?.message.content ?? "{}";
  console.log("[generator] raw content:", content.slice(0, 400));
  const raw = extractJsonObject(content);

  // Unwrap nested wrapper objects, but only if root doesn't already have slides
  let unwrapped: unknown = raw;
  if (!raw.slides) {
    const nested = raw.carousel ?? raw.data ?? raw.result;
    if (nested && typeof nested === "object") unwrapped = nested;
  }

  const result = CarouselStructureSchema.parse(unwrapped);
  if (!result.topic) result.topic = topic;
  return result;
}
