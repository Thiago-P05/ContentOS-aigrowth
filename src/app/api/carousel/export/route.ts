import { NextResponse } from "next/server";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RequestSchema = z.object({
  html: z.string().min(100),
  slideCount: z.number().int().min(1).max(15),
});

// Scale factor: CSS px 420×525 → physical px 1080×1350 (Instagram 4:5)
const DEVICE_SCALE = 1080 / 420;

type PlaywrightChromium = {
  launch: (opts?: { headless?: boolean }) => Promise<{
    newContext: (opts?: { deviceScaleFactor?: number }) => Promise<{
      newPage: () => Promise<{
        setViewportSize: (size: { width: number; height: number }) => Promise<void>;
        setContent: (html: string, opts?: { waitUntil?: string }) => Promise<void>;
        evaluate: <T>(fn: (arg: T) => void, arg: T) => Promise<void>;
        waitForTimeout: (ms: number) => Promise<void>;
        screenshot: (opts?: { clip?: { x: number; y: number; width: number; height: number }; type?: string }) => Promise<Buffer>;
      }>;
    }>;
    close: () => Promise<void>;
  }>;
};

export async function POST(request: Request) {
  let chromium: PlaywrightChromium | null = null;

  try {
    const pw = await import("playwright") as { chromium: PlaywrightChromium };
    chromium = pw.chromium;
  } catch {
    return NextResponse.json(
      {
        error:
          "Playwright no está instalado. Ejecutá: npm install --save-dev playwright && npx playwright install chromium",
      },
      { status: 503 },
    );
  }

  try {
    const body = (await request.json()) as unknown;
    const { html, slideCount } = RequestSchema.parse(body);

    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ deviceScaleFactor: DEVICE_SCALE });
    const page = await context.newPage();
    await page.setViewportSize({ width: 420, height: 525 });

    await page.setContent(html, { waitUntil: "networkidle" });

    const slides: string[] = [];

    try {
      for (let i = 0; i < slideCount; i++) {
        await page.evaluate((index: number) => {
          if (typeof (window as Window & { goToSlide?: (n: number) => void }).goToSlide === "function") {
            (window as Window & { goToSlide?: (n: number) => void }).goToSlide!(index);
          }
        }, i);

        await page.waitForTimeout(80);

        const screenshot = await page.screenshot({
          clip: { x: 0, y: 0, width: 420, height: 525 },
          type: "png",
        });

        slides.push(screenshot.toString("base64"));
      }
    } finally {
      await browser.close();
    }

    return NextResponse.json({ slides });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Datos inválidos: " + error.issues.map((i) => i.message).join(", ") },
        { status: 400 },
      );
    }
    console.error("[carousel/export]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "No se pudo exportar el carrusel." },
      { status: 500 },
    );
  }
}
