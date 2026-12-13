import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AnalyzeContentButton } from "./analyze-content-button";
import { AIAnalysisCard } from "./ai-analysis-card";
import { ReelTranscriptionCard } from "./reel-transcription-card";
import {
  TranscribeContentButton,
  clearTranscriptionError,
  getTranscriptionErrorMessage,
  readTranscriptionError,
  writeTranscriptionError,
} from "./transcribe-content-button";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

function createStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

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

  it("prepara las etiquetas compactas para envolver sin desbordar la tarjeta", () => {
    const analyze = renderToStaticMarkup(
      <AnalyzeContentButton contentId="content-1" status="failed" compact />,
    );
    const transcribe = renderToStaticMarkup(
      <TranscribeContentButton contentId="content-1" status="failed" eligible compact />,
    );

    for (const html of [analyze, transcribe]) {
      expect(html).toContain("min-w-0");
      expect(html).toContain("flex-1");
      expect(html).toContain("whitespace-normal");
      expect(html).toContain("leading-tight");
    }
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

describe("transcription status badges", () => {
  it("muestra Transcripto junto a Analizado en la tarjeta de IA", () => {
    const html = renderToStaticMarkup(
      <AIAnalysisCard
        insight={null}
        status="ready"
        updatedAt={null}
        transcriptionStatus="ready"
      />,
    );

    expect(html).toContain("Analizado");
    expect(html).toContain("Transcripto");
    expect(html).toContain("text-blue-700");
  });

  it("la tarjeta de transcripcion lista usa la etiqueta Transcripto y el cuerpo real", () => {
    const html = renderToStaticMarkup(
      <ReelTranscriptionCard
        eligible
        status="ready"
        model="model/transcription"
        updatedAt={null}
        transcript="Transcripcion real guardada."
        error={null}
      />,
    );

    expect(html).toContain("Transcripto");
    expect(html).toContain("Transcripcion real guardada.");
    expect(html).not.toContain("Sin transcripcion");
  });
});

describe("transcription POST errors", () => {
  it("acepta el mensaje publico de la API y descarta contenido no seguro", () => {
    expect(
      getTranscriptionErrorMessage(
        { error: "La transcripción ya está en proceso. Espera unos minutos." },
        409,
      ),
    ).toBe("La transcripción ya está en proceso. Espera unos minutos.");

    expect(
      getTranscriptionErrorMessage({ error: "<script>alert(1)</script>" }, 500),
    ).toBe("No se pudo transcribir el contenido. Intenta nuevamente.");

    expect(
      getTranscriptionErrorMessage({ error: "x".repeat(300) }, 500),
    ).toBe("No se pudo transcribir el contenido. Intenta nuevamente.");
  });

  it("usa un mensaje seguro cuando la respuesta no trae uno", () => {
    expect(getTranscriptionErrorMessage(null, 429)).toContain("Demasiadas solicitudes");
    expect(
      getTranscriptionErrorMessage({ transcription: { outcome: "not_applicable" } }, 409),
    ).toBe("Este contenido no se puede transcribir.");
    expect(getTranscriptionErrorMessage(null, 502)).toBe(
      "No se pudo transcribir el contenido. Intenta nuevamente.",
    );
  });

  it("persiste solo errores seguros por contenido y los limpia al completar", () => {
    const storage = createStorage();

    writeTranscriptionError("content-1", "Error seguro visible", storage);
    expect(readTranscriptionError("content-1", storage)).toBe("Error seguro visible");

    writeTranscriptionError("content-1", "<script>alert(1)</script>", storage);
    expect(readTranscriptionError("content-1", storage)).toBe("Error seguro visible");

    clearTranscriptionError("content-1", storage);
    expect(readTranscriptionError("content-1", storage)).toBeNull();
  });
});
