import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseCompetitionReport,
  resolveCompetitionOpenRouterApiKey,
} from "@/lib/competition/analysis";
import {
  getCompetitionMissingEnvKeys,
  getSuperAssistantMissingEnvKeys,
  hasOpenRouterCompetitionAnalysisConfig,
} from "@/lib/env";

afterEach(() => {
  vi.unstubAllEnvs();
});

function stubCompetitionKeys({
  dedicated,
  analysis,
  general,
}: {
  dedicated?: string;
  analysis?: string;
  general?: string;
}) {
  vi.stubEnv("OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA", dedicated);
  vi.stubEnv("OPENROUTER_API_KEY_ANALYSIS", analysis);
  vi.stubEnv("OPENROUTER_API_KEY", general);
}

describe("competition OpenRouter credentials", () => {
  it("prefers the dedicated competition key", () => {
    expect(
      resolveCompetitionOpenRouterApiKey({
        OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA: "dedicated",
        OPENROUTER_API_KEY_ANALYSIS: "analysis",
        OPENROUTER_API_KEY: "general",
      }),
    ).toBe("dedicated");
  });

  it("uses the general key when no dedicated competition key is configured", () => {
    expect(
      resolveCompetitionOpenRouterApiKey({
        OPENROUTER_API_KEY_ANALYSIS: "analysis",
        OPENROUTER_API_KEY: "general",
      }),
    ).toBe("general");
  });

  it("rejects an analysis-only key for competition resolution and readiness", () => {
    stubCompetitionKeys({ analysis: "analysis" });

    expect(() =>
      resolveCompetitionOpenRouterApiKey({
        OPENROUTER_API_KEY_ANALYSIS: "analysis",
      }),
    ).toThrow("OpenRouter no está configurado para análisis de competencia.");
    expect(hasOpenRouterCompetitionAnalysisConfig()).toBe(false);
    expect(getCompetitionMissingEnvKeys()).toContain("OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA");
    expect(getSuperAssistantMissingEnvKeys()).toContain(
      "OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA",
    );
  });

  it("accepts the general key for competition readiness", () => {
    stubCompetitionKeys({ general: "general" });

    expect(hasOpenRouterCompetitionAnalysisConfig()).toBe(true);
    expect(getCompetitionMissingEnvKeys()).not.toContain("OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA");
    expect(getSuperAssistantMissingEnvKeys()).not.toContain(
      "OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA",
    );
  });
});

describe("competition analysis parsing", () => {
  it("accepts arrays of plain strings", () => {
    const report = parseCompetitionReport(
      JSON.stringify({
        summary: "Resumen simple",
        winningFormats: ["Reels cortos"],
        winningTopics: ["IA aplicada"],
        recurringHooks: ["3 errores comunes"],
        observations: ["Publica seguido"],
        caveats: ["Métricas visibles parciales"],
      }),
    );

    expect(report.summary).toBe("Resumen simple");
    expect(report.winningFormats).toEqual(["Reels cortos"]);
  });

  it("normalizes arrays of objects returned by the model", () => {
    const report = parseCompetitionReport(
      JSON.stringify({
        summary: "Resumen con objetos",
        winningFormats: [{ label: "Reels", reason: "Más views visibles" }],
        winningTopics: [{ name: "IA aplicada" }, { topic: "Automatización", why: "Alta repetición" }],
        recurringHooks: [{ hook: "3 errores", explanation: "Promesa concreta" }],
        observations: [{ text: "Sube contenido educativo" }],
        caveats: [{ description: "No todos los posts exponen views" }],
      }),
    );

    expect(report.winningFormats).toEqual(["Reels: Más views visibles"]);
    expect(report.winningTopics).toEqual(["IA aplicada", "Automatización: Alta repetición"]);
    expect(report.recurringHooks).toEqual(["3 errores: Promesa concreta"]);
    expect(report.observations).toEqual(["Sube contenido educativo"]);
    expect(report.caveats).toEqual(["No todos los posts exponen views"]);
  });
});
