import { describe, expect, it } from "vitest";
import {
  CONTENT_ASSISTANT_MODEL_OPTIONS,
  getContentAssistantModelOption,
  isContentAssistantModelKey,
} from "@/lib/agents/model-options";

describe("content assistant model options", () => {
  it("expone solo empresas para la UI del selector", () => {
    expect(CONTENT_ASSISTANT_MODEL_OPTIONS.map((option) => option.company)).toEqual([
      "xAI",
      "OpenAI",
      "Anthropic",
    ]);
    expect(CONTENT_ASSISTANT_MODEL_OPTIONS.map((option) => Object.keys(option).sort())).toEqual([
      ["company", "id", "provider"],
      ["company", "id", "provider"],
      ["company", "id", "provider"],
    ]);
    expect(CONTENT_ASSISTANT_MODEL_OPTIONS.map((option) => option.provider)).toEqual([
      "xai",
      "openai",
      "anthropic",
    ]);
  });

  it("valida keys internas de modelos", () => {
    expect(isContentAssistantModelKey("xai")).toBe(true);
    expect(isContentAssistantModelKey("openai")).toBe(true);
    expect(isContentAssistantModelKey("anthropic")).toBe(true);
    expect(isContentAssistantModelKey("gemini")).toBe(false);
  });

  it("mantiene OpenAI como fallback seguro", () => {
    expect(getContentAssistantModelOption("openai").provider).toBe("openai");
  });
});
