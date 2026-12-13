import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AnalyzeContentButton } from "./analyze-content-button";
import { TranscribeContentButton } from "./transcribe-content-button";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

describe("content manual action buttons", () => {
  it("distingue los reintentos de analisis y transcripcion en compact", () => {
    const analyze = renderToStaticMarkup(
      <AnalyzeContentButton contentId="content-1" status="failed" compact />,
    );
    const transcribe = renderToStaticMarkup(
      <TranscribeContentButton contentId="content-1" status="failed" eligible compact />,
    );

    expect(analyze).toContain("Reintentar análisis");
    expect(analyze).not.toContain("Reintentar transcripción");
    expect(transcribe).toContain("Reintentar transcripción");
    expect(transcribe).not.toContain("Reintentar análisis");
  });

  it("transcribir no muestra ni exige la accion de analisis", () => {
    const html = renderToStaticMarkup(
      <TranscribeContentButton contentId="content-1" status="pending" eligible compact />,
    );

    expect(html).toContain("Transcribir");
    expect(html).not.toContain("Analizar");
  });

  it("oculta transcribir cuando no es elegible o la transcripcion ya esta lista", () => {
    expect(
      renderToStaticMarkup(
        <TranscribeContentButton contentId="content-1" status="pending" eligible={false} />,
      ),
    ).toBe("");
    expect(
      renderToStaticMarkup(
        <TranscribeContentButton contentId="content-1" status="ready" eligible />,
      ),
    ).toBe("");
  });
});
